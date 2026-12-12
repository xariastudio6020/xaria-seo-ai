/**
 * Düzeltme paketi: site dosyalarını alır, tasarıma dokunmadan SEO düzeltmelerini uygular,
 * sadece değişen/yeni dosyaları ve ayrıntılı bir değişiklik raporu döndürür.
 */
import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import {
  addMissingAlts, getHreflangs, getHtmlLang, getLinkRel, getMeta, getTitle, hasJsonLdType, insertInHead, listImgs,
  setHreflangs, setHtmlLang, setTitle, upsertCanonical, upsertMeta,
} from './html';
import { compressImage, decodeInlineImage, IMG_LIMIT_BYTES } from './images';
import type { SiteFiles } from './zip';

export type FixOptions = {
  baseUrl: string;
  defaultLang: string;
  siteName: string;
  meta: boolean;
  canonical: boolean;
  social: boolean;
  tech: boolean;
  sitemap: boolean;
  images: boolean;
  alt: boolean;
  business?: { name: string; phone?: string; email?: string; street?: string; postalCode?: string; city?: string; country?: string } | null;
};

export type PageInfo = { path: string; url: string; lang: string; title: string | null; description: string | null; h1: string | null; excerpt: string };
export type MetaSuggestion = { title?: string; description?: string };
export type AltRequest = { key: string; path: string; src: string; context: string; lang: string };

export type AiHelpers = {
  meta?: (pages: (PageInfo & { needTitle: boolean; needDescription: boolean })[]) => Promise<Map<string, MetaSuggestion>>;
  alts?: (imgs: AltRequest[]) => Promise<Map<string, string>>;
};

export type Change = { file: string; kind: string; before?: string | null; after?: string | null; note?: string; source?: 'ai' | 'rule' };
export type FixResult = { files: SiteFiles; changes: Change[]; warnings: Change[]; stats: { pages: number; changedFiles: number; bytesSaved: number } };

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { ignoreBOM: true });
const strictDec = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export const TITLE_MAX = 60;
export const DESC_MAX = 155;

const isHtml = (p: string) => /\.html?$/i.test(p);
const extOf = (p: string) => (p.split('.').pop() ?? '').toLowerCase();
const LANG_DIRS = /^(de|en|tr|fr|it|es|nl|pl|ru|ar)$/;

export function pageUrl(base: string, path: string) {
  const b = base.replace(/\/+$/, '');
  if (path === 'index.html' || path === 'index.htm') return `${b}/`;
  if (/\/index\.html?$/i.test(path)) return `${b}/${path.replace(/index\.html?$/i, '')}`;
  return `${b}/${path}`;
}

/**
 * Metni en fazla `max` karaktere kısaltır. Önce cümle/noktalama sınırını dener (". ", "? ", ": ", " – ", ", "),
 * bulamazsa kelime sınırında keser. Sonuna "…" eklemez, yarım bağlaçla bitirmez.
 */
export function cutAtWord(s: string, max: number) {
  if (s.length <= max) return s;
  const head = s.slice(0, max + 1);
  const bounds: { at: number; keep: number; dash?: boolean }[] = [];
  for (const m of head.matchAll(/([.!?])\s|(:)\s|\s([–—])\s|(,)\s/g)) {
    const keepPunct = Boolean(m[1]);
    bounds.push({ at: m.index!, keep: keepPunct ? 1 : 0, dash: Boolean(m[3]) });
  }
  // Tire (–) sonrası bölüm sığmıyorsa tireden kesmek, ifadeyi yarıda bırakmaktan iyidir
  // Tam cümle (. ! ?) ve tire sınırı daha geriden de kabul edilir; virgül/iki nokta sadece sona yakınsa
  const good = bounds.filter((b) => b.at + b.keep <= max && b.at >= max * (b.dash || b.keep ? 0.5 : 0.7));
  if (good.length) { const b = good[good.length - 1]; return s.slice(0, b.at + b.keep).trim(); }
  const i = head.lastIndexOf(' ');
  let out = (i > max * 0.6 ? head.slice(0, i) : s.slice(0, max)).replace(/[\s,;:–|-]+$/, '');
  out = out.replace(/\s+(und|oder|mit|für|der|die|das|den|dem|ein|eine|and|or|with|for|the|a|ve|ile|için|bir)$/i, '');
  return out;
}

/**
 * Kural tabanlı başlık kısaltma ("A | B | C" biçimi):
 * - Son bölüm marka adını içeriyorsa marka korunur, aradaki bölümler sondan başa doğru atılır.
 * - Marka sonda değilse sondaki bölümler atılır.
 * - Hâlâ uzunsa ilk bölüm kelime sınırında kısaltılır.
 */
export function shortenTitle(t: string, max = TITLE_MAX, siteName = '') {
  if (t.length <= max) return t;
  const parts = t.split(/\s+\|\s+/); // sadece " | " ayraçtır; başlığın içindeki tirelere dokunulmaz
  const brand = siteName.trim().toLowerCase();
  const brandLast = brand.length > 2 && parts.length > 1 && parts[parts.length - 1].toLowerCase().includes(brand);
  const join = () => parts.join(' | ');
  if (brandLast) while (parts.length > 2 && join().length > max) parts.splice(parts.length - 2, 1);
  while (parts.length > 1 && join().length > max) parts.pop();
  return join().length <= max ? join() : cutAtWord(parts[0], max);
}

function isPage(html: string) {
  return /<html[\s>]/i.test(html) && /<head[\s>]/i.test(html);
}

function readInfo(path: string, html: string, url: string, defaultLang: string): PageInfo & { noindex: boolean } {
  const $ = cheerio.load(html);
  const robots = ($('meta').filter((_, el) => ($(el).attr('name') ?? '').toLowerCase() === 'robots').attr('content') ?? '').toLowerCase();
  const $b = $('body').clone();
  $b.find('script,style,noscript,svg,nav,header,footer').remove();
  // <br> ve iç etiketler boşluğa çevrilir: "Kompromisslos.<br>Premium" → "Kompromisslos. Premium"
  const textOf = (inner: string) => cheerio.load(inner.replace(/<[^>]+>/g, ' '), null, false).text().replace(/\s+/g, ' ').trim();
  const paragraphs = $b.find('p').map((_, el) => textOf($(el).html() ?? '')).get().filter((t) => t.length >= 60);
  const dir = path.split('/')[0];
  return {
    path, url,
    lang: getHtmlLang(html) ?? (path.includes('/') && LANG_DIRS.test(dir) ? dir : defaultLang),
    title: getTitle(html),
    description: getMeta(html, 'name', 'description'),
    h1: $('h1').first().text().replace(/\s+/g, ' ').trim() || null,
    // AI'a bağlam: H2'ler ve gerçek paragraflar (menü/gövde metni değil). Kurallar bunu açıklama olarak YAZMAZ.
    excerpt: [$b.find('h2').map((_, el) => textOf($(el).html() ?? '')).get().slice(0, 6).join(' · '), ...paragraphs.slice(0, 2)].filter(Boolean).join(' | ').slice(0, 600),
    noindex: robots.includes('noindex'),
  };
}

export async function fixSite(input: SiteFiles, o: FixOptions, ai: AiHelpers = {}): Promise<FixResult> {
  const base = o.baseUrl.replace(/\/+$/, '');
  const changes: Change[] = [];
  const warnings: Change[] = [];
  const out: SiteFiles = new Map();
  let bytesSaved = 0;

  // --- Sayfaları oku
  const html = new Map<string, string>();
  const infos = new Map<string, ReturnType<typeof readInfo>>();
  for (const [p, d] of input) {
    if (!isHtml(p) || /(^|\/)google[0-9a-f]+\.html$/i.test(p)) continue;
    let text: string;
    try { text = strictDec.decode(d); } catch { warnings.push({ file: p, kind: 'encoding' }); continue; } // UTF-8 değilse dokunma
    if (!isPage(text)) continue; // footer.html gibi parçalar
    const info = readInfo(p, text, pageUrl(base, p), o.defaultLang);
    if (!info.title && !info.h1) { warnings.push({ file: p, kind: 'not_a_page' }); continue; } // ör. footer.html taslağı
    html.set(p, text);
    infos.set(p, info);
  }
  // İç link grafiği: hangi sayfaya başka bir sayfadan link veriliyor?
  const linked = new Set<string>();
  for (const [p, h] of html) {
    for (const m of h.matchAll(/<a\s[^>]*href\s*=\s*["']([^"'#?]+)/gi)) {
      try {
        const u = new URL(m[1], pageUrl(base, p));
        if (u.origin !== new URL(base).origin) continue;
        let path = decodeURIComponent(u.pathname).replace(/^\//, '');
        if (path === '' || path.endsWith('/')) path += 'index.html';
        if (path !== p) linked.add(path);
      } catch { /* geçersiz link */ }
    }
  }
  // Dil sürümleri (en/x.html ↔ x.html) ve mevcut hreflang hedefleri de linklenmiş sayılır
  for (const [p, h] of html) {
    const [first, ...rest] = p.split('/');
    if (rest.length && LANG_DIRS.test(first) && html.has(rest.join('/'))) linked.add(p);
    for (const x of getHreflangs(h)) {
      try { const u = new URL(x.href, pageUrl(base, p)); let q = u.pathname.replace(/^\//, ''); if (q === '' || q.endsWith('/')) q += 'index.html'; linked.add(q); } catch { /* yok */ }
    }
  }
  const oldSitemapUrls = new Set(input.get('sitemap.xml') ? [...dec.decode(input.get('sitemap.xml')!).matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1]) : []);
  const fileSet = new Set(input.keys());
  const urlToPath = new Map([...infos.values()].map((i) => [i.url, i.path]));
  const set = (p: string, next: string) => html.set(p, next);

  // --- 1) Teknik: lang + viewport
  if (o.tech) {
    for (const [p, h] of html) {
      const info = infos.get(p)!;
      if (!getHtmlLang(h)) { set(p, setHtmlLang(html.get(p)!, info.lang)); changes.push({ file: p, kind: 'lang', after: info.lang, source: 'rule' }); }
      if (!getMeta(html.get(p)!, 'name', 'viewport')) {
        set(p, upsertMeta(html.get(p)!, 'name', 'viewport', 'width=device-width, initial-scale=1'));
        changes.push({ file: p, kind: 'viewport', after: 'width=device-width, initial-scale=1', source: 'rule' });
      }
    }
  }

  // --- 2) Başlık ve açıklama
  if (o.meta) {
    const titleCount = new Map<string, number>();
    for (const i of infos.values()) if (i.title && !i.noindex) titleCount.set(i.title, (titleCount.get(i.title) ?? 0) + 1);
    const descCount = new Map<string, number>();
    for (const i of infos.values()) if (i.description && !i.noindex) descCount.set(i.description, (descCount.get(i.description) ?? 0) + 1);
    const needs = [...infos.values()].map((i) => ({
      ...i,
      needTitle: !i.title || i.title.length > TITLE_MAX || i.title.length < 15 || (titleCount.get(i.title) ?? 0) > 1,
      needDescription: !i.description || i.description.length > 160 || i.description.length < 70 || (descCount.get(i.description) ?? 0) > 1,
    })).filter((x) => x.needTitle || x.needDescription);

    let suggestions = new Map<string, MetaSuggestion>();
    if (ai.meta && needs.length) {
      try { suggestions = await ai.meta(needs); } catch { warnings.push({ file: '*', kind: 'ai_failed', note: 'meta' }); }
    }
    for (const n of needs) {
      const s = suggestions.get(n.path) ?? {};
      if (n.needTitle) {
        let t: string | null = null; let src: 'ai' | 'rule' = 'rule';
        if (s.title && s.title.trim().length >= 15 && s.title.trim().length <= TITLE_MAX) { t = s.title.trim(); src = 'ai'; }
        else if (!n.title && n.h1) t = shortenTitle(`${n.h1} | ${o.siteName}`, TITLE_MAX, o.siteName);
        else if (n.title && n.title.length > TITLE_MAX) t = shortenTitle(n.title, TITLE_MAX, o.siteName);
        else if (n.title && n.title.length < 15 && `${n.title} | ${o.siteName}`.length <= TITLE_MAX) t = `${n.title} | ${o.siteName}`;
        if (t && t !== n.title) { set(n.path, setTitle(html.get(n.path)!, t)); changes.push({ file: n.path, kind: 'title', before: n.title, after: t, source: src }); }
        else if (!t && (titleCount.get(n.title ?? '') ?? 0) > 1) warnings.push({ file: n.path, kind: 'title_duplicate', before: n.title });
      }
      if (n.needDescription) {
        let d: string | null = null; let src: 'ai' | 'rule' = 'rule';
        if (s.description && s.description.trim().length >= 70 && s.description.trim().length <= 160) { d = s.description.trim(); src = 'ai'; }
        // AI yoksa açıklama sayfa metninden uydurulmaz (menü, gizli mesaj vb. girebilir); sadece uzun olan kısaltılır
        else if (n.description && n.description.length > 160) d = cutAtWord(n.description, DESC_MAX);
        if (d && d !== n.description) { set(n.path, upsertMeta(html.get(n.path)!, 'name', 'description', d)); changes.push({ file: n.path, kind: 'description', before: n.description, after: d, source: src }); }
        else if (!d) warnings.push({ file: n.path, kind: 'description_manual', before: n.description });
      }
    }
  }

  // --- 3) Canonical, hreflang, og:url
  if (o.canonical) {
    // Dil klasörleri: en/flotte.html ↔ flotte.html
    const mirrors = new Map<string, { lang: string; path: string }[]>();
    for (const p of html.keys()) {
      const [first, ...rest] = p.split('/');
      const rootPath = rest.length && LANG_DIRS.test(first) ? rest.join('/') : p;
      if (!html.has(rootPath)) continue;
      const lang = rest.length && LANG_DIRS.test(first) ? first : (infos.get(rootPath)!.lang.slice(0, 2) || o.defaultLang);
      mirrors.set(rootPath, [...(mirrors.get(rootPath) ?? []), { lang, path: p }]);
    }
    for (const [p, h] of html) {
      const info = infos.get(p)!;
      if (info.noindex) continue;
      const current = getLinkRel(h, 'canonical');
      let ok = false;
      if (current) {
        try {
          const u = new URL(current, info.url);
          ok = u.origin === new URL(base).origin && (urlToPath.has(u.toString()) || fileSet.has(u.pathname.replace(/^\//, '')));
        } catch { ok = false; }
      }
      if (!ok) { set(p, upsertCanonical(h, info.url)); changes.push({ file: p, kind: 'canonical', before: current, after: info.url, source: 'rule' }); }
      const ogUrl = getMeta(html.get(p)!, 'property', 'og:url');
      const canon = ok ? new URL(current!, info.url).toString() : info.url;
      if (ogUrl !== null && ogUrl !== canon) { set(p, upsertMeta(html.get(p)!, 'property', 'og:url', canon)); changes.push({ file: p, kind: 'og:url', before: ogUrl, after: canon, source: 'rule' }); }
    }
    for (const [rootPath, list] of mirrors) {
      if (list.length < 2) continue;
      const langs = new Set(list.map((x) => x.lang));
      if (langs.size !== list.length) continue; // aynı dil iki kez: belirsiz, dokunma
      const want = [...list.map((x) => ({ lang: x.lang, href: infos.get(x.path)!.url })), { lang: 'x-default', href: infos.get(rootPath)!.url }];
      for (const x of list) {
        const cur = getHreflangs(html.get(x.path)!);
        const same = cur.length === want.length && want.every((w) => cur.some((c) => c.lang === w.lang && c.href === w.href));
        if (!same) { set(x.path, setHreflangs(html.get(x.path)!, want)); changes.push({ file: x.path, kind: 'hreflang', before: cur.map((c) => c.lang).join(', ') || null, after: want.map((w) => w.lang).join(', '), source: 'rule' }); }
      }
    }
  }

  // --- 4) Sosyal medya etiketleri
  if (o.social) {
    const homeHtml = html.get('index.html');
    let defaultImage: string | null = homeHtml ? getMeta(homeHtml, 'property', 'og:image') : null;
    if (!defaultImage && homeHtml) {
      const img = listImgs(homeHtml).find((i) => i.src && !i.src.startsWith('data:'));
      // <img> yoksa CSS arka plan görseli (ör. hero) kullanılır
      const css = /url\(\s*['"]?([^'")\s]+\.(?:jpe?g|png|webp))['"]?\s*\)/i.exec(homeHtml)?.[1];
      const src = img?.src ?? css;
      if (src && !src.startsWith('data:')) { try { defaultImage = new URL(src, `${base}/`).toString(); } catch { /* yok */ } }
    }
    for (const [p, h] of html) {
      const info = infos.get(p)!;
      const add: [string, string][] = [];
      const title = getTitle(h); const desc = getMeta(h, 'name', 'description');
      if (!getMeta(h, 'property', 'og:title') && title) add.push(['og:title', title]);
      if (!getMeta(h, 'property', 'og:description') && desc) add.push(['og:description', desc]);
      if (!getMeta(h, 'property', 'og:type')) add.push(['og:type', p === 'index.html' ? 'website' : 'article']);
      if (!getMeta(h, 'property', 'og:url')) add.push(['og:url', getLinkRel(h, 'canonical') ?? info.url]);
      if (!getMeta(h, 'property', 'og:image')) {
        const img = listImgs(h).find((i) => i.src && !i.src.startsWith('data:'));
        let src: string | null = null;
        if (img) { try { src = new URL(img.src, info.url).toString(); } catch { /* geçersiz */ } }
        src ??= defaultImage;
        if (src) add.push(['og:image', src]);
      }
      if (add.length) {
        let next = h;
        for (const [k, v] of add) next = upsertMeta(next, 'property', k, v);
        set(p, next);
        changes.push({ file: p, kind: 'open_graph', after: add.map(([k]) => k).join(', '), source: 'rule' });
      }
    }
  }

  // --- 5) LocalBusiness (sadece verilen bilgilerle)
  const home = html.has('index.html') ? 'index.html' : null;
  if (o.business?.name && home && !hasJsonLdType(html.get(home)!, 'LocalBusiness')) {
    const b = o.business;
    const ld: Record<string, unknown> = { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: b.name, url: `${base}/` };
    if (b.phone) ld.telephone = b.phone;
    if (b.email) ld.email = b.email;
    if (b.street || b.city) ld.address = { '@type': 'PostalAddress', streetAddress: b.street, postalCode: b.postalCode, addressLocality: b.city, addressCountry: b.country };
    const og = getMeta(html.get(home)!, 'property', 'og:image');
    if (og) ld.image = og;
    set(home, insertInHead(html.get(home)!, `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`));
    changes.push({ file: home, kind: 'local_business', after: b.name, source: 'rule' });
  }

  // --- 6) Görseller: gömülü base64 → dosya, büyük görselleri küçült
  if (o.images) {
    const written = new Map<string, string>();
    for (const [p, h] of html) {
      const depth = p.split('/').length - 1;
      const prefix = '../'.repeat(depth);
      const re = /data:image\/(jpeg|jpg|png|webp|gif);base64,([^"')]+)/g;
      const matches = [...h.matchAll(re)];
      if (!matches.length) continue;
      let next = h; let n = 0; let saved = 0;
      for (const m of matches) {
        if (m[2].length < 2000) continue; // küçük ikonlar kalsın
        const img = await decodeInlineImage(m[1], m[2]);
        if (!img) { warnings.push({ file: p, kind: 'inline_image_broken', note: `${Math.round(m[2].length / 1365)} KB` }); continue; }
        const hash = createHash('sha1').update(img.data).digest('hex').slice(0, 12);
        const name = written.get(hash) ?? `img/seo-${hash}.${img.ext}`;
        if (!written.has(hash)) { written.set(hash, name); out.set(name, img.data); }
        next = next.replace(m[0], prefix + name);
        n++; saved += m[0].length;
      }
      if (n) { set(p, next); bytesSaved += saved - n * 30; changes.push({ file: p, kind: 'inline_images', after: `${n}`, note: `${Math.round(saved / 1024)} KB`, source: 'rule' }); }
    }
    for (const [p, d] of input) {
      if (!['jpg', 'jpeg', 'png', 'webp'].includes(extOf(p)) || d.byteLength <= IMG_LIMIT_BYTES) continue;
      const small = await compressImage(d, extOf(p));
      if (small) { out.set(p, small); bytesSaved += d.byteLength - small.byteLength; changes.push({ file: p, kind: 'image_compressed', before: `${Math.round(d.byteLength / 1024)} KB`, after: `${Math.round(small.byteLength / 1024)} KB`, source: 'rule' }); }
    }
  }

  // --- 7) ALT metinleri (sadece AI ile; uydurma dosya adı alt'ı yazılmaz)
  if (o.alt) {
    const reqs: AltRequest[] = [];
    for (const [p, h] of html) {
      const $ = cheerio.load(h);
      const ctx = [getTitle(h), $('h1').first().text(), $('h2').first().text()].filter(Boolean).join(' · ').slice(0, 200);
      listImgs(h).forEach((img, i) => { if (img.alt === null && img.src && !img.src.startsWith('data:')) reqs.push({ key: `${p}#${i}`, path: p, src: img.src, context: ctx, lang: infos.get(p)!.lang }); });
    }
    if (reqs.length && ai.alts) {
      let alts = new Map<string, string>();
      try { alts = await ai.alts(reqs.slice(0, 120)); } catch { warnings.push({ file: '*', kind: 'ai_failed', note: 'alt' }); }
      for (const p of html.keys()) {
        const r = addMissingAlts(html.get(p)!, (_img, i) => { const a = alts.get(`${p}#${i}`); return a && a.length <= 125 ? a : null; });
        if (r.added) { set(p, r.html); changes.push({ file: p, kind: 'alt', after: `${r.added}`, source: 'ai' }); }
      }
    } else if (reqs.length) {
      warnings.push({ file: '*', kind: 'alt_manual', note: `${reqs.length}` });
    }
  }

  // --- 8) Boş linkler: sadece raporla
  for (const [p, h] of html) {
    const n = (h.match(/<a\s[^>]*href\s*=\s*["']#["']/gi) ?? []).length;
    if (n) warnings.push({ file: p, kind: 'placeholder_links', note: `${n}` });
  }

  // --- 9) Sitemap ve robots.txt
  if (o.sitemap) {
    const today = new Date().toISOString().slice(0, 10);
    const orphans = [...infos.values()].filter((i) => !i.noindex && i.path !== 'index.html' && !linked.has(i.path) && !oldSitemapUrls.has(i.url));
    for (const i of orphans) warnings.push({ file: i.path, kind: 'orphan_page' });
    const urls = [...infos.values()].filter((i) => !i.noindex && !/(^|\/)(404|500)\.html?$/i.test(i.path) && !orphans.includes(i))
      .sort((a, b) => Number(b.path === 'index.html') - Number(a.path === 'index.html') || a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path));
    const xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls.map((i) => `  <url><loc>${i.url.replace(/&/g, '&amp;')}</loc><lastmod>${today}</lastmod></url>`), '</urlset>', ''].join('\n');
    const before = input.get('sitemap.xml');
    const oldUrls = before ? [...dec.decode(before).matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1]) : [];
    const sameSet = oldUrls.length === urls.length && urls.every((u) => oldUrls.includes(u.url));
    if (!sameSet) {
      out.set('sitemap.xml', enc.encode(xml));
      const removed = oldUrls.filter((u) => !urls.some((x) => x.url === u)).length;
      changes.push({ file: 'sitemap.xml', kind: before ? 'sitemap_updated' : 'sitemap_created', before: before ? `${oldUrls.length}` : null, after: `${urls.length}`, note: removed ? `-${removed}` : undefined, source: 'rule' });
    }
    const robotsLine = `Sitemap: ${base}/sitemap.xml`;
    const r = input.get('robots.txt');
    if (!r) {
      out.set('robots.txt', enc.encode(`User-agent: *\nAllow: /\n\n${robotsLine}\n`));
      changes.push({ file: 'robots.txt', kind: 'robots_created', after: robotsLine, source: 'rule' });
    } else {
      const text = dec.decode(r);
      const lines = text.split(/\r?\n/);
      const smLines = lines.filter((l) => /^\s*sitemap\s*:/i.test(l));
      if (!(smLines.length === 1 && smLines[0].trim() === robotsLine)) {
        const kept = lines.filter((l) => !/^\s*sitemap\s*:/i.test(l));
        while (kept.length && kept[kept.length - 1].trim() === '') kept.pop();
        out.set('robots.txt', enc.encode(`${kept.join('\n')}\n\n${robotsLine}\n`));
        changes.push({ file: 'robots.txt', kind: 'robots_sitemap', before: smLines.map((l) => l.trim()).join(' ') || null, after: robotsLine, source: 'rule' });
      }
      if (/user-agent:\s*\*[\s\S]*?^\s*disallow:\s*\/\s*$/im.test(text)) warnings.push({ file: 'robots.txt', kind: 'robots_blocks_all' });
    }
  }

  // --- Değişen HTML'leri çıktıya yaz
  for (const [p, h] of html) {
    const orig = strictDec.decode(input.get(p)!);
    if (h !== orig) out.set(p, enc.encode(h));
  }
  return { files: out, changes, warnings, stats: { pages: infos.size, changedFiles: out.size, bytesSaved } };
}
