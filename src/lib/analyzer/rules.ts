/**
 * SEO kuralları: tarama sonucundan hata listesi üretir.
 * Metinler (başlık + çözüm önerisi) src/i18n/issues.ts içinde, üç dilde.
 * Saf fonksiyon – ayrı test edilir (tests/rules.test.ts).
 */
import type { CrawlResult, CrawledPage } from '../crawler/crawl';
import { sameSite } from '../crawler/parse';
import type { PageSpeedResult } from './pagespeed';

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type Category = 'technical' | 'indexing' | 'content' | 'links' | 'images' | 'performance' | 'mobile';

export const ISSUE_DEFS = {
  homepage_unreachable: { severity: 'critical', category: 'technical' },
  https_missing: { severity: 'critical', category: 'technical' },
  http_no_redirect: { severity: 'high', category: 'technical' },
  host_duplicate: { severity: 'medium', category: 'technical' },
  robots_missing: { severity: 'low', category: 'indexing' },
  robots_blocks_all: { severity: 'critical', category: 'indexing' },
  sitemap_missing: { severity: 'medium', category: 'indexing' },
  sitemap_invalid: { severity: 'medium', category: 'indexing' },
  sitemap_not_in_robots: { severity: 'low', category: 'indexing' },
  sitemap_other_host: { severity: 'high', category: 'indexing' },
  sitemap_bad_urls: { severity: 'high', category: 'indexing' },
  not_in_sitemap: { severity: 'low', category: 'indexing' },
  http_error: { severity: 'high', category: 'technical' },
  duplicate_content: { severity: 'medium', category: 'indexing' },
  noindex: { severity: 'medium', category: 'indexing' },
  canonical_missing: { severity: 'low', category: 'indexing' },
  canonical_problem: { severity: 'high', category: 'indexing' },
  title_missing: { severity: 'high', category: 'content' },
  title_long: { severity: 'low', category: 'content' },
  title_short: { severity: 'low', category: 'content' },
  title_duplicate: { severity: 'medium', category: 'content' },
  desc_missing: { severity: 'medium', category: 'content' },
  desc_long: { severity: 'low', category: 'content' },
  desc_short: { severity: 'low', category: 'content' },
  desc_duplicate: { severity: 'low', category: 'content' },
  h1_missing: { severity: 'high', category: 'content' },
  h1_multiple: { severity: 'low', category: 'content' },
  thin_content: { severity: 'low', category: 'content' },
  lang_missing: { severity: 'low', category: 'content' },
  og_missing: { severity: 'low', category: 'content' },
  structured_data_missing: { severity: 'low', category: 'content' },
  structured_data_invalid: { severity: 'medium', category: 'content' },
  img_alt_missing: { severity: 'medium', category: 'images' },
  img_large: { severity: 'medium', category: 'images' },
  inline_images: { severity: 'medium', category: 'performance' },
  html_large: { severity: 'medium', category: 'performance' },
  slow_response: { severity: 'medium', category: 'performance' },
  perf_low: { severity: 'high', category: 'performance' },
  perf_medium: { severity: 'medium', category: 'performance' },
  viewport_missing: { severity: 'high', category: 'mobile' },
  broken_internal: { severity: 'high', category: 'links' },
  broken_external: { severity: 'low', category: 'links' },
  placeholder_link: { severity: 'low', category: 'links' },
  page_limit: { severity: 'info', category: 'technical' },
} as const satisfies Record<string, { severity: Severity; category: Category }>;

export type IssueCode = keyof typeof ISSUE_DEFS;

export type FindingData = { n?: number; v?: string | number; urls?: string[] };
export type Finding = { code: IssueCode; severity: Severity; category: Category; pageUrl: string | null; data: FindingData };

/** Eşik değerleri – rapor ve testler aynı değerleri kullanır. */
export const LIMITS = {
  titleMax: 60, titleMin: 15, descMax: 160, descMin: 70, thinWords: 250,
  slowTtfbMs: 1500, htmlMaxBytes: 1_000_000, inlineImgMaxBytes: 100_000,
  imgWarnBytes: 500_000, imgCriticalBytes: 2_000_000, perfLow: 50, perfGood: 90,
} as const;

const BROKEN_EXTERNAL_IGNORE = new Set([401, 403, 429, 999]);

function f(code: IssueCode, pageUrl: string | null, data: FindingData = {}, severity?: Severity): Finding {
  const d = ISSUE_DEFS[code];
  return { code, severity: severity ?? d.severity, category: d.category, pageUrl, data };
}

/** Yasal/iletişim sayfaları doğası gereği kısa olur; "içerik az" kontrolüne girmez. */
const SHORT_BY_NATURE = /(^|[\/_-])(impressum|imprint|datenschutz|privacy|privacy-policy|datenschutzerklaerung|agb|terms|legal|mentions-legales|cookies?|kontakt|contact|danke|thank-?you|404)(\.[a-z]+)?$/i;
export function isShortByNature(url: string) {
  try { return SHORT_BY_NATURE.test(new URL(url).pathname.replace(/\/$/, '')); } catch { return false; }
}

export function isNoindex(p: CrawledPage) {
  const meta = (p.parsed?.metaRobots ?? '').toLowerCase();
  const header = (p.xRobotsTag ?? '').toLowerCase();
  return meta.includes('noindex') || header.includes('noindex');
}

export function analyze(r: CrawlResult, psi: PageSpeedResult | null = null): Finding[] {
  const out: Finding[] = [];
  const home = r.home;
  if (!home || home.status === null || home.status >= 400) {
    return [f('homepage_unreachable', r.startUrl, { v: home?.status ?? home?.error ?? 'error' })];
  }

  // --- Site geneli
  if (r.https === 'no_https') out.push(f('https_missing', null));
  if (r.https === 'no_redirect') out.push(f('http_no_redirect', null));
  if (r.hostVariant?.duplicate) out.push(f('host_duplicate', null, { v: new URL(r.hostVariant.url).hostname }));
  if (!r.robots.found) out.push(f('robots_missing', null));
  if (r.robots.parsed?.blocksAll) out.push(f('robots_blocks_all', null));
  if (r.robots.found && !r.robots.parsed?.sitemaps.length) out.push(f('sitemap_not_in_robots', null));
  if (r.sitemap.otherHost) out.push(f('sitemap_other_host', null, { v: r.robots.parsed?.sitemaps[0] ?? r.sitemap.url ?? '' }));
  if (!r.sitemap.found) out.push(f('sitemap_missing', null));
  else if (!r.sitemap.valid) out.push(f('sitemap_invalid', null, { v: r.sitemap.url ?? '' }));

  const byUrl = new Map<string, CrawledPage>();
  // Yönlendirme yapan bir istek, hedef sayfanın kendi kaydının üzerine yazmasın
  for (const p of r.pages) byUrl.set(p.url, p);
  for (const p of r.pages) if (!byUrl.has(p.finalUrl)) byUrl.set(p.finalUrl, p);
  const statusOf = (u: string): { status: number | null; error: string | null } | null => {
    const p = byUrl.get(u);
    if (p) return { status: p.status, error: p.error };
    const c = r.linkChecks[u];
    return c ? { status: c.status, error: c.error } : null;
  };

  if (r.sitemap.valid) {
    const bad = r.sitemap.urls.filter((u) => {
      const p = byUrl.get(u);
      return p && (p.status === null || p.status >= 400 || p.redirects.length > 0);
    });
    if (bad.length) out.push(f('sitemap_bad_urls', null, { n: bad.length, urls: bad.slice(0, 50) }));
  }

  if (psi?.status === 'ok') {
    const perf = psi.mobile.performance;
    if (perf !== null && perf < LIMITS.perfLow) out.push(f('perf_low', home.finalUrl, { v: perf }));
    else if (perf !== null && perf < LIMITS.perfGood) out.push(f('perf_medium', home.finalUrl, { v: perf }));
  }
  if (home.parsed && home.parsed.structuredData.length === 0) out.push(f('structured_data_missing', home.finalUrl));
  if (r.pageLimitReached) out.push(f('page_limit', null, { n: r.maxPages }));

  // --- Sayfa bazında
  const titles = new Map<string, string[]>();
  const descs = new Map<string, string[]>();
  const seenPages = new Set<string>();

  // Önce yönlendirmesiz kayıtlar: aynı sayfa yönlendirmeyle tekrar gelirse atlanır
  const ordered = [...r.pages].sort((a, b) => a.redirects.length - b.redirects.length);
  for (const p of ordered) {
    if (seenPages.has(p.finalUrl)) continue;
    seenPages.add(p.finalUrl);
    const url = p.finalUrl;
    if (p.status === null || p.status >= 400) {
      out.push(f('http_error', p.url, { v: p.status ?? p.error ?? 'error' }, p === home ? 'critical' : 'high'));
      continue;
    }
    const x = p.parsed;
    if (!x) continue; // HTML değil
    if (p.duplicateOf) {
      // Aynı içerik iki adreste: sadece bir kez raporla, hataları ikinci kez sayma.
      // noindex sayfa Google dizinine girmediği için kopya içerik sorunu oluşturmaz.
      if ((!x.canonical || x.canonical === url) && !isNoindex(p)) out.push(f('duplicate_content', url, { v: p.duplicateOf }));
      continue;
    }

    const noindex = isNoindex(p);
    if (noindex) out.push(f('noindex', url, {}, p.inSitemap ? 'medium' : 'info'));
    // noindex sayfa Google dizinine girmez: başlık, açıklama, H1, içerik, OG, canonical, boyut
    // kontrolleri arama sonucunu etkilemez, puandan da düşmez. Kırık linkler yine de kontrol edilir.
    const onPage = !noindex;

    if (onPage) {
      if (!x.title) out.push(f('title_missing', url));
      else {
        if (x.title.length > LIMITS.titleMax) out.push(f('title_long', url, { v: x.title.length }));
        if (x.title.length < LIMITS.titleMin) out.push(f('title_short', url, { v: x.title.length }));
        if (!noindex) titles.set(x.title, [...(titles.get(x.title) ?? []), url]);
      }
      if (!x.metaDescription) out.push(f('desc_missing', url));
      else {
        if (x.metaDescription.length > LIMITS.descMax) out.push(f('desc_long', url, { v: x.metaDescription.length }));
        if (x.metaDescription.length < LIMITS.descMin) out.push(f('desc_short', url, { v: x.metaDescription.length }));
        if (!noindex) descs.set(x.metaDescription, [...(descs.get(x.metaDescription) ?? []), url]);
      }
      if (x.h1.length === 0) out.push(f('h1_missing', url));
      if (x.h1.length > 1) out.push(f('h1_multiple', url, { n: x.h1.length }));
      if (!x.lang) out.push(f('lang_missing', url));
      if (!x.viewport) out.push(f('viewport_missing', url));
      if (x.wordCount < LIMITS.thinWords && !isShortByNature(url)) out.push(f('thin_content', url, { n: x.wordCount }));
      if (!x.og.title || !x.og.image) out.push(f('og_missing', url));
      if (x.structuredData.includes('INVALID')) out.push(f('structured_data_invalid', url));

      if (!x.canonical) out.push(f('canonical_missing', url));
      else if (!sameSite(new URL(x.canonical).hostname, r.host)) out.push(f('canonical_problem', url, { v: x.canonical }));
      else {
        const st = statusOf(x.canonical);
        if (st && (st.status === null || st.status >= 400)) out.push(f('canonical_problem', url, { v: x.canonical }));
      }

      const noAlt = x.images.filter((i) => i.alt === null).length;
      if (noAlt) out.push(f('img_alt_missing', url, { n: noAlt }));
      if (x.inlineImageBytes > LIMITS.inlineImgMaxBytes) out.push(f('inline_images', url, { n: x.inlineImageCount, v: Math.round(x.inlineImageBytes / 1024) }));
      if (p.bytes > LIMITS.htmlMaxBytes && x.inlineImageBytes < p.bytes / 2) out.push(f('html_large', url, { v: Math.round(p.bytes / 1024) }));
      if (p.ttfbMs !== null && p.ttfbMs > LIMITS.slowTtfbMs) out.push(f('slow_response', url, { v: p.ttfbMs }));
    }
    if (x.placeholderLinks) out.push(f('placeholder_link', url, { n: x.placeholderLinks }));

    const brokenInt: string[] = [];
    const brokenExt: string[] = [];
    for (const l of new Map(x.links.map((l) => [l.href, l])).values()) {
      if (/^\/cdn-cgi\//.test(new URL(l.href).pathname)) continue;
      const st = statusOf(l.href);
      if (!st) continue;
      if (l.internal) {
        if (st.status !== null ? st.status >= 400 : st.error !== null && !st.error.startsWith('blocked')) brokenInt.push(l.href);
      } else if (st.status !== null ? st.status >= 400 && !BROKEN_EXTERNAL_IGNORE.has(st.status) : st.error === 'ENOTFOUND') {
        brokenExt.push(l.href);
      }
    }
    if (brokenInt.length) out.push(f('broken_internal', url, { n: brokenInt.length, urls: brokenInt }));
    if (brokenExt.length) out.push(f('broken_external', url, { n: brokenExt.length, urls: brokenExt }));

    if (r.sitemap.valid && !p.inSitemap && !noindex && p.redirects.length === 0) {
      const inSm = r.sitemap.urls.includes(url) || r.sitemap.urls.includes(p.url);
      if (!inSm) out.push(f('not_in_sitemap', url));
    }
  }

  for (const [, urls] of titles) if (urls.length > 1) for (const u of urls) out.push(f('title_duplicate', u, { n: urls.length, urls: urls.filter((x) => x !== u) }));
  for (const [, urls] of descs) if (urls.length > 1) for (const u of urls) out.push(f('desc_duplicate', u, { n: urls.length, urls: urls.filter((x) => x !== u) }));

  // Büyük görseller: görseli kullanan ilk sayfaya yaz
  const firstUse = new Map<string, string>();
  for (const p of r.pages) {
    for (const i of p.parsed?.images ?? []) if (!firstUse.has(i.src)) firstUse.set(i.src, p.finalUrl);
    for (const c of p.parsed?.cssImages ?? []) if (!firstUse.has(c)) firstUse.set(c, p.finalUrl);
  }
  for (const [src, info] of Object.entries(r.images)) {
    if (info.bytes && info.bytes > LIMITS.imgWarnBytes) {
      out.push(f('img_large', firstUse.get(src) ?? null, { v: Math.round(info.bytes / 1024), urls: [src] }, info.bytes > LIMITS.imgCriticalBytes ? 'high' : 'medium'));
    }
  }
  return out;
}
