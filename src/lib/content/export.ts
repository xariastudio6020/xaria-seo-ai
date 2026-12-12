/** İçeriği HTML veya Markdown dosyası olarak dışa aktarır. Metin kaçışlanır; AI çıktısındaki ham HTML çalıştırılmaz. */
import { faqJsonLd } from './generate';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(md: string) {
  let s = esc(md);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g, (_m, text: string, url: string) => `<a href="${url}">${text}</a>`);
  return s;
}

/** Basit ve güvenli Markdown → HTML (başlık, paragraf, liste, kalın, italik, link). */
export function markdownToHtml(md: string): string {
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (h) { flush(); close(); const lvl = Math.max(2, h[1].length); out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); }
    else if (ul || ol) {
      flush();
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) { close(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline((ul ?? ol)![1])}</li>`);
    } else if (!line.trim()) { flush(); close(); }
    else { close(); para.push(line.trim()); }
  }
  flush(); close();
  return out.join('\n');
}

export type ExportContent = {
  title: string; metaTitle: string | null; metaDescription: string | null; slug: string | null; language: string;
  bodyMarkdown: string; faq: { q: string; a: string }[];
};

export function toHtml(c: ExportContent) {
  const faqHtml = c.faq.length
    ? `\n<section class="faq">\n<h2>FAQ</h2>\n${c.faq.map((f) => `<h3>${esc(f.q)}</h3>\n<p>${esc(f.a)}</p>`).join('\n')}\n</section>\n${faqJsonLd(c.faq)}`
    : '';
  return `<!-- XARIA SEO AI – ${esc(c.slug ?? '')} -->
<!-- <head> içine:
<title>${esc(c.metaTitle ?? c.title)}</title>
<meta name="description" content="${esc(c.metaDescription ?? '')}">
-->
<article lang="${esc(c.language)}">
<h1>${esc(c.title)}</h1>
${markdownToHtml(c.bodyMarkdown)}${faqHtml}
</article>
`;
}

export function toMarkdown(c: ExportContent) {
  const front = `---\ntitle: ${JSON.stringify(c.metaTitle ?? c.title)}\ndescription: ${JSON.stringify(c.metaDescription ?? '')}\nslug: ${c.slug ?? ''}\nlang: ${c.language}\n---\n\n`;
  const faq = c.faq.length ? `\n\n## FAQ\n\n${c.faq.map((f) => `### ${f.q}\n\n${f.a}`).join('\n\n')}\n` : '';
  return `${front}# ${c.title}\n\n${c.bodyMarkdown}${faq}`;
}
