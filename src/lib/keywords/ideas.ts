/**
 * Veri sağlayıcı bağlı değilken AI'dan anahtar kelime FİKİRLERİ.
 * Sadece kelime listesi döner – hacim, zorluk gibi sayılar asla üretilmez (UI'da "AI önerisi" etiketi).
 */
import { z } from 'zod';
import { complete, extractJson, AiError } from '../ai/provider';
import { LANGUAGE_NAMES } from '../content/generate';

const schema = z.object({
  keywords: z.array(z.object({
    keyword: z.string().min(2).max(80),
    intent: z.enum(['informational', 'navigational', 'commercial', 'transactional']).optional(),
  })).min(1).max(60),
});

export async function keywordIdeas(seed: string, language: string, location: string, siteName: string, opts: Parameters<typeof complete>[1] = {}) {
  const res = await complete({
    system: 'Du bist SEO-Berater. Antworte nur mit JSON. Erfinde keine Zahlen (kein Suchvolumen, keine Schwierigkeit).',
    prompt: `Website: ${siteName}. Markt: ${location}. Sprache: ${LANGUAGE_NAMES[language] ?? language}.
Seed-Keyword: "${seed}".
Nenne 30 Keyword-Ideen, die echte Nutzer in Google suchen würden: Varianten, verwandte Begriffe, Long-Tail-Fragen, lokale Varianten.
JSON: {"keywords":[{"keyword":"...","intent":"informational|navigational|commercial|transactional"}]}`,
    maxTokens: 2500,
    json: true,
    temperature: 0.5,
  }, opts);
  const parsed = schema.safeParse(extractJson(res.text));
  if (!parsed.success) throw new AiError('bad_output');
  const seen = new Set<string>();
  const items = parsed.data.keywords
    .map((k) => ({ keyword: k.keyword.trim().toLowerCase(), intent: k.intent ?? null }))
    .filter((k) => k.keyword && !seen.has(k.keyword) && seen.add(k.keyword));
  return { items, usage: res };
}
