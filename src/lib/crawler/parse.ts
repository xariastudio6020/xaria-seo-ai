/** Bir HTML sayfasından SEO açısından önemli bilgileri çıkarır. */
import * as cheerio from 'cheerio';

export type ParsedPage = {
  lang: string | null;
  title: string | null;
  metaDescription: string | null;
  metaRobots: string | null;
  canonical: string | null;
  viewport: boolean;
  hreflang: { lang: string; href: string }[];
  h1: string[];
  h2: string[];
  h3Count: number;
  wordCount: number;
  images: { src: string; alt: string | null; inline: boolean }[];
  /** CSS içindeki arka plan görselleri (alt metin olamaz ama boyutu önemli) */
  cssImages: string[];
  inlineImageBytes: number;
  inlineImageCount: number;
  links: { href: string; internal: boolean; nofollow: boolean }[];
  placeholderLinks: number;
  structuredData: string[];
  og: { title: boolean; description: boolean; image: boolean };
};

const clean = (s: string | undefined | null) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim();
  return v.length ? v : null;
};

export function sameSite(a: string, b: string) {
  const strip = (h: string) => h.toLowerCase().replace(/^www\./, '');
  return strip(a) === strip(b);
}

export function normalizeLink(href: string, base: string): string | null {
  try {
    const u = new URL(href, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

export function parsePage(html: string, pageUrl: string): ParsedPage {
  const $ = cheerio.load(html);
  const host = new URL(pageUrl).hostname;
  const baseHref = $('base[href]').attr('href');
  const base = baseHref ? normalizeLink(baseHref, pageUrl) ?? pageUrl : pageUrl;

  const meta = (name: string) => clean($('meta').filter((_, el) => ($(el).attr('name') ?? '').toLowerCase() === name).first().attr('content'));
  const prop = (p: string) => Boolean(clean($('meta').filter((_, el) => ($(el).attr('property') ?? '').toLowerCase() === p).first().attr('content')));

  const canonicalRaw = $('link').filter((_, el) => ($(el).attr('rel') ?? '').toLowerCase().split(/\s+/).includes('canonical')).first().attr('href');
  const hreflang = $('link[hreflang]').map((_, el) => ({ lang: String($(el).attr('hreflang')).toLowerCase(), href: normalizeLink(String($(el).attr('href') ?? ''), base) ?? '' })).get().filter((x) => x.href);

  const structuredData: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const j = JSON.parse($(el).text());
      const items = Array.isArray(j) ? j : j['@graph'] ? j['@graph'] : [j];
      for (const it of items) {
        const t = it?.['@type'];
        if (t) structuredData.push(...(Array.isArray(t) ? t : [t]).map(String));
      }
    } catch {
      structuredData.push('INVALID');
    }
  });

  const images = $('img').map((_, el) => {
    const src = $(el).attr('src') ?? $(el).attr('data-src') ?? '';
    const inline = src.startsWith('data:');
    const resolved = inline ? 'data:' : normalizeLink(src, base) ?? '';
    const altAttr = $(el).attr('alt');
    return { src: resolved, alt: altAttr === undefined ? null : altAttr, inline };
  }).get().filter((i) => i.src);

  // Gömülü (base64) görseller: <img> ve CSS içindekiler dahil
  let inlineImageBytes = 0;
  let inlineImageCount = 0;
  for (const m of html.matchAll(/data:image\/(?!svg)[a-z+]+;base64,([A-Za-z0-9+/=\s]{200,})/g)) {
    inlineImageCount++;
    inlineImageBytes += Math.round(m[1].replace(/\s/g, '').length * 0.75);
  }

  const cssImages = new Set<string>();
  for (const m of html.matchAll(/url\(\s*['"]?([^'")\s]+\.(?:jpe?g|png|webp|gif|avif))(?:\?[^'")]*)?['"]?\s*\)/gi)) {
    const u = normalizeLink(m[1], base);
    if (u) cssImages.add(u);
  }

  const links: ParsedPage['links'] = [];
  let placeholderLinks = 0;
  $('a[href]').each((_, el) => {
    const raw = ($(el).attr('href') ?? '').trim();
    if (raw === '#' || raw === '') { placeholderLinks++; return; }
    if (/^(mailto:|tel:|javascript:|#|sms:|whatsapp:)/i.test(raw)) return;
    const href = normalizeLink(raw, base);
    if (!href) return;
    const nofollow = ($(el).attr('rel') ?? '').toLowerCase().includes('nofollow');
    links.push({ href, internal: sameSite(new URL(href).hostname, host), nofollow });
  });

  const $body = $('body').clone();
  $body.find('script,style,noscript,template,svg').remove();
  // Etiketleri boşlukla değiştir: yan yana başlık/link metinleri birleşip tek kelime sayılmasın
  const stripped = ($body.html() ?? '').replace(/<[^>]+>/g, ' ');
  const text = cheerio.load(stripped, null, false).text().replace(/\s+/g, ' ').trim();
  const wordCount = text ? text.split(' ').filter((w) => /\p{L}/u.test(w)).length : 0;

  return {
    lang: clean($('html').attr('lang')),
    title: clean($('title').first().text()),
    metaDescription: meta('description'),
    metaRobots: meta('robots'),
    canonical: canonicalRaw ? normalizeLink(canonicalRaw, base) : null,
    viewport: Boolean(meta('viewport')),
    hreflang,
    h1: $('h1').map((_, el) => clean($(el).text()) ?? '').get(),
    h2: $('h2').map((_, el) => clean($(el).text()) ?? '').get(),
    h3Count: $('h3').length,
    wordCount,
    images,
    cssImages: [...cssImages],
    inlineImageBytes,
    inlineImageCount,
    links,
    placeholderLinks,
    structuredData,
    og: { title: prop('og:title'), description: prop('og:description'), image: prop('og:image') },
  };
}
