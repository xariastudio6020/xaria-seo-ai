/**
 * Tasarımı bozmayan HTML düzenleme.
 *
 * Sayfa yeniden üretilmez (DOM serileştirme yok): sadece hedeflenen etiket metin olarak değiştirilir
 * veya </head> öncesine eklenir. Gövde, CSS, JavaScript ve biçimlendirme bayt bayt aynı kalır.
 * Değişebilen tek gövde öğeleri: <img> etiketine eklenen alt="" ve gömülü görselin dosya yolu.
 */

export const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** <head> içeriğinin başlangıç ve bitiş indeksleri (açılış etiketinden sonra, </head> öncesi). */
export function headRange(html: string): { start: number; end: number } | null {
  const open = /<head(\s[^>]*)?>/i.exec(html);
  if (!open) return null;
  const start = open.index + open[0].length;
  const close = html.toLowerCase().indexOf('</head>', start);
  if (close < 0) return null;
  return { start, end: close };
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null;
}

/** Head içinde bir etiketi bulur (ilk eşleşen). */
function findInHead(html: string, re: RegExp, pred?: (tag: string) => boolean) {
  const h = headRange(html);
  if (!h) return null;
  const head = html.slice(h.start, h.end);
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let m: RegExpExecArray | null;
  while ((m = g.exec(head))) {
    if (!pred || pred(m[0])) return { index: h.start + m.index, text: m[0] };
  }
  return null;
}

/** Bir sonraki satırın girintisini koruyarak </head> öncesine ekler. */
export function insertInHead(html: string, snippet: string): string {
  const h = headRange(html);
  if (!h) return html;
  const before = html.slice(0, h.end);
  const indentMatch = /\n([ \t]*)<[^\n]*$/.exec(before.trimEnd());
  const indent = indentMatch ? indentMatch[1] : '';
  const nl = html.includes('\r\n') ? '\r\n' : '\n';
  const trimmed = before.replace(/[ \t]*$/, '');
  const lead = trimmed.endsWith('\n') ? '' : nl;
  const block = snippet.split('\n').map((l) => indent + l).join(nl);
  return trimmed + lead + block + nl + html.slice(h.end);
}

export function getTitle(html: string): string | null {
  const t = findInHead(html, /<title(\s[^>]*)?>([\s\S]*?)<\/title>/i);
  if (!t) return null;
  return t.text.replace(/^<title[^>]*>|<\/title>$/gi, '').replace(/\s+/g, ' ').trim()
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

export function setTitle(html: string, title: string): string {
  const t = findInHead(html, /<title(\s[^>]*)?>([\s\S]*?)<\/title>/i);
  const tag = `<title>${escText(title)}</title>`;
  if (t) return html.slice(0, t.index) + tag + html.slice(t.index + t.text.length);
  // charset'ten hemen sonra, yoksa head sonuna
  const cs = findInHead(html, /<meta\s[^>]*charset[^>]*>/i);
  if (cs) return html.slice(0, cs.index + cs.text.length) + tag + html.slice(cs.index + cs.text.length);
  return insertInHead(html, tag);
}

export function getMeta(html: string, key: 'name' | 'property', value: string): string | null {
  const m = findInHead(html, /<meta\s[^>]*>/i, (tag) => (attr(tag, key) ?? '').toLowerCase() === value.toLowerCase());
  return m ? attr(m.text, 'content') : null;
}

export function upsertMeta(html: string, key: 'name' | 'property', value: string, content: string): string {
  const m = findInHead(html, /<meta\s[^>]*>/i, (tag) => (attr(tag, key) ?? '').toLowerCase() === value.toLowerCase());
  const tag = `<meta ${key}="${escAttr(value)}" content="${escAttr(content)}">`;
  if (m) return html.slice(0, m.index) + tag + html.slice(m.index + m.text.length);
  return insertInHead(html, tag);
}

export function getLinkRel(html: string, rel: string): string | null {
  const m = findInHead(html, /<link\s[^>]*>/i, (tag) => (attr(tag, 'rel') ?? '').toLowerCase().split(/\s+/).includes(rel) && attr(tag, 'hreflang') === null);
  return m ? attr(m.text, 'href') : null;
}

export function upsertCanonical(html: string, href: string): string {
  const m = findInHead(html, /<link\s[^>]*>/i, (tag) => (attr(tag, 'rel') ?? '').toLowerCase().split(/\s+/).includes('canonical'));
  const tag = `<link rel="canonical" href="${escAttr(href)}">`;
  if (m) return html.slice(0, m.index) + tag + html.slice(m.index + m.text.length);
  return insertInHead(html, tag);
}

export function getHreflangs(html: string): { lang: string; href: string }[] {
  const h = headRange(html);
  if (!h) return [];
  const out: { lang: string; href: string }[] = [];
  for (const m of html.slice(h.start, h.end).matchAll(/<link\s[^>]*>/gi)) {
    const lang = attr(m[0], 'hreflang');
    if (lang && (attr(m[0], 'rel') ?? '').toLowerCase() === 'alternate') out.push({ lang: lang.toLowerCase(), href: attr(m[0], 'href') ?? '' });
  }
  return out;
}

/** Mevcut hreflang bağlantılarını kaldırıp verilenleri ekler. */
export function setHreflangs(html: string, list: { lang: string; href: string }[]): string {
  const h = headRange(html);
  if (!h) return html;
  let head = html.slice(h.start, h.end);
  head = head.replace(/[ \t]*<link\s[^>]*hreflang[^>]*>[ \t]*\r?\n?/gi, '');
  let out = html.slice(0, h.start) + head + html.slice(h.end);
  out = insertInHead(out, list.map((x) => `<link rel="alternate" hreflang="${escAttr(x.lang)}" href="${escAttr(x.href)}">`).join('\n'));
  return out;
}

export function getHtmlLang(html: string): string | null {
  const m = /<html(\s[^>]*)?>/i.exec(html);
  return m ? attr(m[0], 'lang') : null;
}

export function setHtmlLang(html: string, lang: string): string {
  const m = /<html(\s[^>]*)?>/i.exec(html);
  if (!m || attr(m[0], 'lang') !== null) return html;
  const tag = m[0].replace(/^<html/i, (x) => `${x} lang="${escAttr(lang)}"`);
  return html.slice(0, m.index) + tag + html.slice(m.index + m[0].length);
}

export function hasJsonLdType(html: string, type: string): boolean {
  return new RegExp(`"@type"\\s*:\\s*"${type}"`).test(html);
}

export type ImgTag = { index: number; text: string; src: string; alt: string | null };

export function listImgs(html: string): ImgTag[] {
  return [...html.matchAll(/<img\s[^>]*>/gi)].map((m) => ({ index: m.index!, text: m[0], src: attr(m[0], 'src') ?? '', alt: attr(m[0], 'alt') }));
}

/** alt özniteliği olmayan <img> etiketlerine alt ekler. altFor(src) null dönerse dokunulmaz. */
export function addMissingAlts(html: string, altFor: (img: ImgTag, i: number) => string | null): { html: string; added: number } {
  let added = 0;
  let i = -1;
  const out = html.replace(/<img\s[^>]*>/gi, (tag, offset: number) => {
    i++;
    if (attr(tag, 'alt') !== null) return tag;
    const alt = altFor({ index: offset, text: tag, src: attr(tag, 'src') ?? '', alt: null }, i);
    if (alt === null) return tag;
    added++;
    return tag.replace(/\s*(\/?)>$/, ` alt="${escAttr(alt)}"$1>`);
  });
  return { html: out, added };
}

/** <head> dışındaki kısım (gövde) – testlerde tasarımın değişmediğini doğrulamak için. */
export function outsideHead(html: string): string {
  const h = headRange(html);
  return h ? html.slice(0, h.start) + html.slice(h.end) : html;
}
