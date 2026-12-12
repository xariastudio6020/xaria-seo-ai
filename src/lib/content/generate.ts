/**
 * AI ile SEO makalesi üretimi.
 * - Çıktı JSON olarak istenir ve zod ile doğrulanır.
 * - İç link önerileri sadece sitede gerçekten taranmış adreslerden seçilir (AI'ın uydurduğu linkler atılır).
 * - Fiyat, telefon, adres gibi bilinmeyen bilgiler uydurulmaz; [YER TUTUCU] olarak bırakılır.
 */
import { z } from 'zod';
import { complete, extractJson, AiError, type AiResult } from '../ai/provider';

export const LANGUAGE_NAMES: Record<string, string> = {
  de: 'Deutsch (Österreich)', tr: 'Türkçe', en: 'English', fr: 'Français', it: 'Italiano', es: 'Español',
};

export type GenerateInput = {
  siteName: string;
  siteUrl: string;
  topic: string;
  targetKeyword: string;
  language: string;
  tone: 'professional' | 'friendly' | 'premium';
  words: number;
  relatedKeywords: string[];
  internalPages: { url: string; title: string | null }[];
  businessFacts?: string;
};

const schema = z.object({
  title: z.string().min(5).max(200),
  metaTitle: z.string().min(5).max(120),
  metaDescription: z.string().min(20).max(320),
  slug: z.string().min(2).max(120),
  bodyMarkdown: z.string().min(200),
  faq: z.array(z.object({ q: z.string().min(3), a: z.string().min(3) })).max(12).default([]),
  internalLinks: z.array(z.object({ url: z.string(), anchor: z.string(), reason: z.string().optional().default('') })).max(15).default([]),
  relatedKeywords: z.array(z.string()).max(30).default([]),
});

export type GeneratedArticle = z.infer<typeof schema> & { warnings: string[]; wordCount: number };

const TONES = {
  professional: 'professionell, sachlich, vertrauenswürdig',
  friendly: 'freundlich, nahbar, einfach erklärt',
  premium: 'hochwertig, elegant, diskret – passend für eine Premium-Marke',
};

export function buildPrompt(i: GenerateInput) {
  const lang = LANGUAGE_NAMES[i.language] ?? i.language;
  const pages = i.internalPages.slice(0, 40).map((p) => `- ${p.url}${p.title ? ` – ${p.title}` : ''}`).join('\n') || '- (keine)';
  const system = `Du bist ein erfahrener SEO-Texter. Du schreibst natürliche, hilfreiche Texte für Menschen – nicht für Suchmaschinen.
Regeln:
- Schreibe ausschließlich in der Sprache: ${lang}.
- Erfinde KEINE Fakten über das Unternehmen (Preise, Telefonnummern, Adressen, Auszeichnungen, Zahlen, Kundenzahlen). Wenn eine solche Angabe sinnvoll wäre, setze einen Platzhalter in eckigen Klammern, z. B. [PREIS EINFÜGEN].
- Keyword-Stuffing ist verboten. Das Ziel-Keyword kommt natürlich im Titel, in der H1, im ersten Absatz und in 1–2 Zwischenüberschriften vor.
- Antworte NUR mit einem JSON-Objekt, ohne Erklärungen davor oder danach.`;
  const prompt = `Website: ${i.siteName} (${i.siteUrl})
${i.businessFacts ? `Bekannte Fakten über das Unternehmen (nur diese verwenden):\n${i.businessFacts}\n` : ''}Thema: ${i.topic}
Ziel-Keyword: ${i.targetKeyword}
Verwandte Keywords (natürlich einbauen, wo passend): ${i.relatedKeywords.slice(0, 20).join(', ') || '-'}
Tonalität: ${TONES[i.tone]}
Länge des Haupttextes: ca. ${i.words} Wörter

Vorhandene Seiten der Website (für interne Links; NUR diese Adressen verwenden):
${pages}

Liefere dieses JSON:
{
  "title": "H1-Überschrift des Artikels",
  "metaTitle": "max. 60 Zeichen, mit Ziel-Keyword",
  "metaDescription": "120–155 Zeichen, mit Ziel-Keyword und Handlungsaufforderung",
  "slug": "url-freundlich-kleinbuchstaben-mit-bindestrichen",
  "bodyMarkdown": "Artikel in Markdown. KEINE H1 (die kommt aus title). Struktur mit ## (H2) und ### (H3), kurze Absätze, wo sinnvoll Listen. Interne Links als Markdown-Links auf die erlaubten Adressen. Am Ende ein kurzer Abschnitt mit Handlungsaufforderung.",
  "faq": [{"q": "Frage", "a": "Antwort in 2–4 Sätzen"}],
  "internalLinks": [{"url": "eine der erlaubten Adressen", "anchor": "Linktext", "reason": "warum hier verlinken"}],
  "relatedKeywords": ["im Text verwendete verwandte Begriffe"]
}
FAQ: 4–6 Fragen, die Kunden wirklich stellen.`;
  return { system, prompt };
}

export function slugify(s: string) {
  return s.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ş/g, 's')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

export const countWords = (md: string) => md.replace(/[#*_>`\[\]()-]/g, ' ').split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;

/** AI çıktısını doğrular, güvenli hale getirir ve uyarıları hesaplar (saf fonksiyon). */
export function finalizeArticle(raw: unknown, input: GenerateInput): GeneratedArticle {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new AiError('bad_output', parsed.error.issues.map((x) => x.path.join('.')).join(','));
  const a = parsed.data;
  const allowed = new Set(input.internalPages.map((p) => p.url));
  const warnings: string[] = [];

  // Sitede olmayan iç linkleri at; metindeki bu linkleri düz metne çevir
  const internalLinks = a.internalLinks.filter((l) => allowed.has(l.url));
  if (internalLinks.length < a.internalLinks.length) warnings.push('removed_links');
  let body = a.bodyMarkdown.replace(/^#\s+.*\n+/, ''); // yanlışlıkla eklenen H1'i kaldır
  const siteHost = (() => { try { return new URL(input.siteUrl).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  body = body.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (m, text: string, url: string) => {
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { return text; }
    if (host === siteHost && !allowed.has(url)) return text;
    return m;
  });

  const wordCount = countWords(body);
  if (a.metaTitle.length > 60) warnings.push('meta_title_long');
  if (a.metaDescription.length > 160) warnings.push('meta_desc_long');
  if (a.metaDescription.length < 110) warnings.push('meta_desc_short');
  const kw = input.targetKeyword.toLowerCase();
  if (!a.title.toLowerCase().includes(kw.split(' ')[0])) warnings.push('keyword_not_in_title');
  if (/\[[A-ZÄÖÜ ]{4,}\]/.test(body)) warnings.push('placeholders');
  if (wordCount < input.words * 0.6) warnings.push('too_short');

  return { ...a, slug: slugify(a.slug || a.title), bodyMarkdown: body.trim(), internalLinks, warnings, wordCount };
}

export async function generateArticle(input: GenerateInput, opts: Parameters<typeof complete>[1] = {}): Promise<{ article: GeneratedArticle; usage: AiResult }> {
  const { system, prompt } = buildPrompt(input);
  const maxTokens = Math.min(16000, Math.round(input.words * 3.2) + 2500);
  let last: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await complete({ system, prompt, maxTokens, json: true, temperature: 0.7 }, opts);
    try {
      return { article: finalizeArticle(extractJson(res.text), input), usage: res };
    } catch (e) {
      last = e;
      if (!(e instanceof AiError) || e.code !== 'bad_output') throw e;
    }
  }
  throw last;
}

/** Onaylanan içeriği sitenin kendisine eklenebilecek HTML'e çevirir (FAQ yapılandırılmış verisi dahil). */
export function faqJsonLd(faq: { q: string; a: string }[]) {
  if (!faq.length) return '';
  const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
  return `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`;
}
