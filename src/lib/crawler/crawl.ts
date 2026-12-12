/**
 * Bir web sitesini tarar ve ham sonuçları döndürür (veritabanına yazmaz).
 * Analiz kuralları src/lib/analyzer/rules.ts içindedir.
 */
import { createHash } from 'node:crypto';
import { parsePage, sameSite, normalizeLink, type ParsedPage } from './parse';
import { parseRobots, isAllowed, type Robots } from './robots';
import { parseSitemap } from './sitemap';
import type { Fetcher, FetchResult } from './safe-fetch';

export type CrawledPage = {
  url: string;
  finalUrl: string;
  status: number | null;
  error: string | null;
  redirects: { url: string; status: number }[];
  ttfbMs: number | null;
  timeMs: number;
  bytes: number;
  contentType: string | null;
  xRobotsTag: string | null;
  inSitemap: boolean;
  parsed: ParsedPage | null;
  /** Aynı içerik daha önce başka bir adreste görüldüyse o adres (ör. / ve /index.html) */
  duplicateOf: string | null;
};

export type LinkCheck = { status: number | null; error: string | null; finalUrl: string };

export type CrawlResult = {
  startUrl: string;
  origin: string;
  host: string;
  home: CrawledPage | null;
  https: 'ok' | 'no_redirect' | 'no_https';
  hostVariant: { url: string; finalUrl: string; status: number | null; duplicate: boolean } | null;
  robots: { url: string; found: boolean; status: number | null; parsed: Robots | null };
  sitemap: { url: string | null; found: boolean; valid: boolean; urls: string[]; inRobots: boolean; otherHost: boolean };
  pages: CrawledPage[];
  disallowedByRobots: string[];
  linkChecks: Record<string, LinkCheck>;
  images: Record<string, { status: number | null; bytes: number | null }>;
  maxPages: number;
  pageLimitReached: boolean;
  durationMs: number;
};

export type CrawlOptions = {
  maxPages?: number;
  concurrency?: number;
  maxExternalChecks?: number;
  maxImageChecks?: number;
  onProgress?: (pagesDone: number) => void | Promise<void>;
};

/** Cloudflare gibi altyapıların kendi adresleri – site içeriği değil */
const IGNORE_PATH = /^\/cdn-cgi\//;

const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|zip|rar|7z|mp4|mov|webm|mp3|wav|docx?|xlsx?|pptx?|css|js|json|xml|txt|woff2?|ttf)(\?|$)/i;

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const item = items[i++]; await fn(item); }
  }));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function toPage(r: FetchResult, inSitemap: boolean, parsed: ParsedPage | null, duplicateOf: string | null = null): CrawledPage {
  return {
    duplicateOf,
    url: r.url, finalUrl: r.finalUrl, status: r.status, error: r.error, redirects: r.redirects,
    ttfbMs: r.ttfbMs, timeMs: r.timeMs, bytes: r.bytes,
    contentType: r.headers['content-type'] ?? null, xRobotsTag: r.headers['x-robots-tag'] ?? null,
    inSitemap, parsed,
  };
}

export async function crawlSite(startUrl: string, fetcher: Fetcher, opts: CrawlOptions = {}): Promise<CrawlResult> {
  const t0 = Date.now();
  const maxPages = opts.maxPages ?? 50;
  const maxExternal = opts.maxExternalChecks ?? 40;
  const maxImages = opts.maxImageChecks ?? 60;

  // 1) Ana sayfa
  const homeRes = await fetcher(startUrl);
  // İlk istek DNS + bağlantı + TLS kurulumunu da içerir; sunucu cevap süresi açık bağlantıyla bir kez daha ölçülür
  // (yoksa ana sayfa her taramada haksız yere "yavaş" görünür). Düşük olan değer kullanılır.
  if (homeRes.status === 200 && homeRes.ttfbMs !== null) {
    const warm = await fetcher(homeRes.finalUrl, { method: 'GET', maxBytes: 50_000 });
    if (warm.status === 200 && warm.ttfbMs !== null && warm.ttfbMs < homeRes.ttfbMs) homeRes.ttfbMs = warm.ttfbMs;
  }
  const finalHome = new URL(homeRes.finalUrl);
  const origin = finalHome.origin;
  const host = finalHome.hostname;
  const isHtml = (r: FetchResult) => (r.headers['content-type'] ?? '').includes('html');
  const homeParsed = homeRes.status === 200 && homeRes.body && isHtml(homeRes) ? parsePage(homeRes.body, homeRes.finalUrl) : null;

  const base: Omit<CrawlResult, 'durationMs'> = {
    startUrl, origin, host, home: toPage(homeRes, false, homeParsed), https: 'ok', hostVariant: null,
    robots: { url: `${origin}/robots.txt`, found: false, status: null, parsed: null },
    sitemap: { url: null, found: false, valid: false, urls: [], inRobots: false, otherHost: false },
    pages: [], disallowedByRobots: [], linkChecks: {}, images: {}, maxPages, pageLimitReached: false,
  };
  if (homeRes.status === null || homeRes.status >= 400) return { ...base, durationMs: Date.now() - t0 };

  // 2) HTTPS ve www/www'siz varyant
  if (finalHome.protocol === 'http:') {
    const https = await fetcher(`https://${host}/`, { method: 'GET', maxBytes: 200_000 });
    base.https = https.status && https.status < 400 ? 'no_redirect' : 'no_https';
  } else {
    const http = await fetcher(`http://${host}/`, { method: 'GET', maxBytes: 200_000 });
    base.https = http.status !== null && new URL(http.finalUrl).protocol === 'https:' ? 'ok' : http.status === null ? 'ok' : 'no_redirect';
  }
  const altHost = host.startsWith('www.') ? host.slice(4) : `www.${host}`;
  const alt = await fetcher(`${finalHome.protocol}//${altHost}/`, { method: 'GET', maxBytes: 200_000 });
  if (alt.status !== null) {
    const altFinal = new URL(alt.finalUrl).hostname;
    base.hostVariant = { url: alt.url, finalUrl: alt.finalUrl, status: alt.status, duplicate: alt.status === 200 && altFinal === altHost };
  }

  // 3) robots.txt
  const rob = await fetcher(base.robots.url, { accept: 'text/plain,*/*', maxBytes: 500_000 });
  base.robots.status = rob.status;
  if (rob.status === 200 && rob.body && !(rob.headers['content-type'] ?? '').includes('html')) {
    base.robots.found = true;
    base.robots.parsed = parseRobots(rob.body);
  }
  const robots = base.robots.parsed;
  const delayMs = robots?.crawlDelay ? Math.min(robots.crawlDelay, 2) * 1000 : 0;
  const concurrency = delayMs ? 1 : opts.concurrency ?? 3;

  // 4) Sitemap
  const robotsSitemaps = robots?.sitemaps ?? [];
  base.sitemap.inRobots = robotsSitemaps.length > 0;
  // robots.txt'deki sitemap'ler (başka alan adında olsa bile kaydedilir) + her zaman sitenin kendi /sitemap.xml'i
  const candidates = [...new Set([...robotsSitemaps.slice(0, 3), `${origin}/sitemap.xml`])];
  for (const sm of candidates) {
    const smUrl = normalizeLink(sm, origin);
    if (!smUrl) continue;
    if (!sameSite(new URL(smUrl).hostname, host)) { base.sitemap.otherHost = true; continue; }
    const r = await fetcher(smUrl, { accept: 'application/xml,text/xml,*/*', maxBytes: 5_000_000 });
    if (r.status !== 200 || !r.body) continue;
    base.sitemap.found = true;
    base.sitemap.url = smUrl;
    const parsed = parseSitemap(r.body);
    if (parsed.kind === 'invalid') continue;
    base.sitemap.valid = true;
    if (parsed.kind === 'urlset') base.sitemap.urls.push(...parsed.urls);
    else {
      for (const child of parsed.sitemaps.slice(0, 5)) {
        const c = await fetcher(child, { accept: 'application/xml,text/xml,*/*', maxBytes: 5_000_000 });
        if (c.status === 200 && c.body) {
          const p = parseSitemap(c.body);
          if (p.kind === 'urlset') base.sitemap.urls.push(...p.urls);
        }
      }
    }
    base.sitemap.url = smUrl;
    break;
  }
  base.sitemap.urls = [...new Set(base.sitemap.urls)].slice(0, 1000);
  const sitemapSet = new Set(base.sitemap.urls);

  // 5) Sayfaları tara (BFS): ana sayfa + bağlantılar + sitemap adresleri
  const seen = new Set<string>();
  const queue: string[] = [];
  const allowed = (u: string) => {
    if (!robots) return true;
    const x = new URL(u);
    return isAllowed(robots, x.pathname + x.search);
  };
  const enqueue = (u: string) => {
    if (seen.has(u) || SKIP_EXT.test(u) || IGNORE_PATH.test(new URL(u).pathname)) return;
    if (!sameSite(new URL(u).hostname, host)) return;
    seen.add(u);
    if (!allowed(u)) { base.disallowedByRobots.push(u); return; }
    queue.push(u);
  };

  const hashes = new Map<string, string>();
  const hashOf = (body: string | null) => (body ? createHash('sha1').update(body).digest('hex') : null);
  const h0 = hashOf(homeRes.body);
  if (h0) hashes.set(h0, homeRes.finalUrl);
  seen.add(homeRes.finalUrl);
  seen.add(startUrl);
  base.pages.push(toPage(homeRes, sitemapSet.has(homeRes.finalUrl) || sitemapSet.has(startUrl), homeParsed));
  for (const l of homeParsed?.links ?? []) if (l.internal) enqueue(l.href);
  for (const u of base.sitemap.urls) { try { enqueue(new URL(u).toString()); } catch { /* geçersiz adres */ } }

  let done = 1;
  while (queue.length && base.pages.length < maxPages) {
    const batch = queue.splice(0, Math.min(concurrency, maxPages - base.pages.length));
    await pool(batch, concurrency, async (u) => {
      if (delayMs) await sleep(delayMs);
      const r = await fetcher(u);
      const h = r.status === 200 ? hashOf(r.body) : null;
      const dup = h && hashes.get(h) !== r.finalUrl ? hashes.get(h) ?? null : null;
      if (h && !dup) hashes.set(h, r.finalUrl);
      const parsed = r.status === 200 && r.body && isHtml(r) ? parsePage(r.body, r.finalUrl) : null;
      base.pages.push(toPage(r, sitemapSet.has(u), parsed, dup));
      if (r.finalUrl !== u) seen.add(r.finalUrl);
      for (const l of parsed?.links ?? []) if (l.internal) enqueue(l.href);
    });
    done = base.pages.length;
    await opts.onProgress?.(done);
  }
  base.pageLimitReached = queue.length > 0;

  // 6) Bağlantı kontrolü: taranmamış iç adresler + dış bağlantılar
  const crawled = new Map<string, CrawledPage>();
  for (const p of base.pages) { crawled.set(p.url, p); crawled.set(p.finalUrl, p); }
  const internalTargets = new Set<string>();
  const externalTargets = new Set<string>();
  for (const p of base.pages) {
    for (const l of p.parsed?.links ?? []) {
      if (crawled.has(l.href) || IGNORE_PATH.test(new URL(l.href).pathname)) continue;
      (l.internal ? internalTargets : externalTargets).add(l.href);
    }
  }
  const checkLink = async (u: string) => {
    let r = await fetcher(u, { method: 'HEAD' });
    if (r.status === 405 || r.status === 403 || r.status === 501 || r.status === null) r = await fetcher(u, { method: 'GET', maxBytes: 64_000 });
    base.linkChecks[u] = { status: r.status, error: r.error, finalUrl: r.finalUrl };
  };
  await pool([...internalTargets].slice(0, 150), concurrency, checkLink);
  await pool([...externalTargets].slice(0, maxExternal), 4, checkLink);

  // 7) Görsel boyutları
  const imgs = new Set<string>();
  for (const p of base.pages) {
    for (const i of p.parsed?.images ?? []) if (!i.inline) imgs.add(i.src);
    for (const c of p.parsed?.cssImages ?? []) imgs.add(c); // CSS arka planları (ör. büyük hero görselleri)
  }
  await pool([...imgs].slice(0, maxImages), 4, async (u) => {
    const r = await fetcher(u, { method: 'HEAD', accept: 'image/*' });
    const len = Number(r.headers['content-length'] ?? '');
    base.images[u] = { status: r.status, bytes: Number.isFinite(len) && len > 0 ? len : null };
  });

  return { ...base, durationMs: Date.now() - t0 };
}
