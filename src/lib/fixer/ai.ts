/** Düzeltme paketi için AI yardımcıları: sayfa başlığı/açıklaması ve görsel ALT metinleri (toplu istek). */
import { z } from 'zod';
import { complete, extractJson } from '../ai/provider';
import { LANGUAGE_NAMES } from '../content/generate';
import type { AiHelpers, AltRequest, MetaSuggestion, PageInfo } from './fix';

type Usage = (tokens: number, meta: Record<string, unknown>) => Promise<unknown> | void;

const metaSchema = z.object({ pages: z.array(z.object({ path: z.string(), title: z.string().optional(), description: z.string().optional() })) });
const altSchema = z.object({ images: z.array(z.object({ key: z.string(), alt: z.string() })) });

export function aiFixHelpers(siteName: string, onUsage?: Usage, opts: Parameters<typeof complete>[1] = {}): AiHelpers {
  return {
    meta: async (pages: (PageInfo & { needTitle: boolean; needDescription: boolean })[]) => {
      const result = new Map<string, MetaSuggestion>();
      for (let i = 0; i < pages.length; i += 25) {
        const batch = pages.slice(i, i + 25);
        const res = await complete({
          system: 'Du bist SEO-Experte. Antworte nur mit JSON. Erfinde keine Fakten (keine Preise, Zahlen, Auszeichnungen), die nicht im Seiteninhalt stehen.',
          prompt: `Website: ${siteName}
Schreibe für jede Seite – in der Sprache der Seite (lang) – einen neuen title (30–60 Zeichen, Haupt-Keyword vorne, Marke am Ende wenn Platz) und/oder eine meta description (120–155 Zeichen, mit Nutzen und Handlungsaufforderung), aber NUR wenn needTitle bzw. needDescription true ist. Jede Seite braucht einen eigenen, unterschiedlichen Titel.
Seiten:
${JSON.stringify(batch.map((p) => ({ path: p.path, lang: LANGUAGE_NAMES[p.lang.slice(0, 2)] ?? p.lang, needTitle: p.needTitle, needDescription: p.needDescription, currentTitle: p.title, currentDescription: p.description, h1: p.h1, text: p.excerpt.slice(0, 400) })))}
JSON: {"pages":[{"path":"...","title":"...","description":"..."}]}`,
          maxTokens: 4000, json: true, temperature: 0.4,
        }, opts);
        await onUsage?.(res.inputTokens + res.outputTokens, { purpose: 'fix_meta', model: res.model });
        const parsed = metaSchema.safeParse(extractJson(res.text));
        if (parsed.success) for (const p of parsed.data.pages) result.set(p.path, { title: p.title, description: p.description });
      }
      return result;
    },
    alts: async (imgs: AltRequest[]) => {
      const result = new Map<string, string>();
      for (let i = 0; i < imgs.length; i += 40) {
        const batch = imgs.slice(i, i + 40);
        const res = await complete({
          system: 'Du schreibst ALT-Texte für Bilder. Antworte nur mit JSON. Du siehst die Bilder nicht: leite den ALT-Text nur aus Dateiname und Seitenkontext ab und bleibe allgemein, wenn unklar. Keine erfundenen Details.',
          prompt: `Website: ${siteName}
Für jedes Bild einen kurzen, beschreibenden ALT-Text (max. 100 Zeichen) in der Sprache der Seite. Für reine Deko (z. B. Icons, Linien, Hintergrund) leeren String "" zurückgeben.
Bilder:
${JSON.stringify(batch.map((b) => ({ key: b.key, file: b.src.split('/').pop()?.slice(0, 80), lang: b.lang, page: b.context })))}
JSON: {"images":[{"key":"...","alt":"..."}]}`,
          maxTokens: 3000, json: true, temperature: 0.3,
        }, opts);
        await onUsage?.(res.inputTokens + res.outputTokens, { purpose: 'fix_alt', model: res.model });
        const parsed = altSchema.safeParse(extractJson(res.text));
        if (parsed.success) for (const a of parsed.data.images) result.set(a.key, a.alt.trim());
      }
      return result;
    },
  };
}
