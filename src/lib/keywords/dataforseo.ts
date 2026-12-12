/**
 * DataForSEO Labs – gerçek arama hacmi, zorluk, arama amacı, ilgili ve uzun kuyruklu kelimeler.
 * Kimlik bilgileri yoksa "not_configured"; hiçbir sayı tahmin edilmez.
 */
import { fetch as ufetch } from 'undici';

export type Intent = 'informational' | 'navigational' | 'commercial' | 'transactional';
export type KeywordData = {
  keyword: string;
  searchVolume: number | null;
  difficulty: number | null;
  intent: Intent | null;
  cpc: number | null;
  competition: number | null;
  source: 'seed' | 'related' | 'suggestion';
};

export class DfsError extends Error {
  constructor(public code: 'not_configured' | 'auth' | 'no_credit' | 'provider_error', message?: string) { super(message ?? code); }
}

type Env = Record<string, string | undefined>;
type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; json: () => Promise<unknown> }>;

export const LOCATIONS = [
  { code: 'AT', name: 'Austria' }, { code: 'DE', name: 'Germany' }, { code: 'CH', name: 'Switzerland' },
  { code: 'TR', name: 'Turkey' }, { code: 'GB', name: 'United Kingdom' }, { code: 'US', name: 'United States' },
] as const;
export const LANGUAGES = ['de', 'tr', 'en'] as const;

export function dfsConfigured(env: Env = process.env) {
  return Boolean(env.DATAFORSEO_LOGIN?.trim() && env.DATAFORSEO_PASSWORD?.trim());
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toData(item: any, source: KeywordData['source']): KeywordData | null {
  const d = item?.keyword_data ?? item; // related_keywords: keyword_data içinde
  if (!d?.keyword) return null;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const intent = d.search_intent_info?.main_intent;
  return {
    keyword: String(d.keyword).toLowerCase(),
    searchVolume: n(d.keyword_info?.search_volume),
    difficulty: n(d.keyword_properties?.keyword_difficulty),
    intent: ['informational', 'navigational', 'commercial', 'transactional'].includes(intent) ? intent : null,
    cpc: n(d.keyword_info?.cpc),
    competition: n(d.keyword_info?.competition),
    source,
  };
}

/** DataForSEO yanıtından kelime listesini çıkarır (test edilebilir saf fonksiyon). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseDfs(json: any, source: KeywordData['source']): { items: KeywordData[]; cost: number } {
  const task = json?.tasks?.[0];
  if (!task || task.status_code !== 20000) {
    const code = task?.status_code ?? json?.status_code;
    if (code === 40200 || code === 40210) throw new DfsError('no_credit', task?.status_message);
    if (code === 40100 || code === 40101 || code === 40104) throw new DfsError('auth', task?.status_message);
    throw new DfsError('provider_error', `${code}: ${task?.status_message ?? json?.status_message ?? 'unknown'}`);
  }
  const items: KeywordData[] = [];
  for (const r of task.result ?? []) {
    if (r?.seed_keyword_data) { const s = toData(r.seed_keyword_data, 'seed'); if (s) items.push(s); }
    for (const it of r?.items ?? []) { const k = toData(it, source); if (k) items.push(k); }
  }
  return { items, cost: Number(json?.cost ?? task?.cost ?? 0) };
}

export async function researchKeyword(seed: string, location: string, language: string, opts: { env?: Env; fetchImpl?: FetchLike } = {}) {
  const env = opts.env ?? process.env;
  if (!dfsConfigured(env)) throw new DfsError('not_configured');
  const doFetch: FetchLike = opts.fetchImpl ?? ((u, i) => ufetch(u, i) as never);
  const base = (env.DATAFORSEO_BASE_URL ?? 'https://api.dataforseo.com').replace(/\/$/, '');
  const auth = Buffer.from(`${env.DATAFORSEO_LOGIN!.trim()}:${env.DATAFORSEO_PASSWORD!.trim()}`).toString('base64');
  const call = async (path: string, task: Record<string, unknown>, source: KeywordData['source']) => {
    const res = await doFetch(`${base}/v3/dataforseo_labs/google/${path}/live`, {
      method: 'POST',
      headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
      body: JSON.stringify([{ ...task, location_name: location, language_code: language }]),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.status === 401) throw new DfsError('auth');
    if (res.status === 402) throw new DfsError('no_credit');
    if (!res.ok) throw new DfsError('provider_error', `HTTP ${res.status}`);
    return parseDfs(await res.json(), source);
  };
  const seedLc = seed.trim().toLowerCase();
  const [overview, related, suggestions] = await Promise.all([
    call('keyword_overview', { keywords: [seedLc] }, 'seed'),
    call('related_keywords', { keyword: seedLc, depth: 2, limit: 100 }, 'related'),
    call('keyword_suggestions', { keyword: seedLc, limit: 100 }, 'suggestion'),
  ]);
  const byKw = new Map<string, KeywordData>();
  for (const k of [...overview.items, ...related.items, ...suggestions.items]) {
    const prev = byKw.get(k.keyword);
    if (!prev || (prev.searchVolume === null && k.searchVolume !== null)) byKw.set(k.keyword, prev ? { ...k, source: prev.source } : k);
  }
  const items = [...byKw.values()].sort((a, b) => (b.searchVolume ?? -1) - (a.searchVolume ?? -1));
  return { items, cost: overview.cost + related.cost + suggestions.cost };
}

const STOP = new Set(['in', 'im', 'und', 'der', 'die', 'das', 'für', 'mit', 'von', 'zum', 'zur', 'the', 'for', 'and', 'of', 'to', 'a', 'an', 've', 'ile', 'için', 'bir', 'en', 'de', 'da']);
const tokens = (k: string) => k.toLowerCase().split(/[\s\-–/]+/).filter((t) => t && !STOP.has(t));

/**
 * Otomatik gruplama. Ana kelimenin (seed) kelimeleri çıkarılır; geriye kalan "ayırt edici" kelimelerin
 * yarısından fazlasını paylaşan kelimeler aynı gruba girer (ör. "… preise" ile "… preise wien").
 * Sadece ana kelimeden oluşan varyantlar ana kelimenin grubuna girer. Deterministik ve açıklanabilir.
 */
export function groupKeywords<T extends { keyword: string; searchVolume: number | null }>(items: T[], seed = ''): (T & { group: string })[] {
  const seedToks = new Set(tokens(seed));
  const distinct = (k: string) => tokens(k).filter((t) => !seedToks.has(t));
  const sorted = [...items].sort((a, b) => (b.searchVolume ?? -1) - (a.searchVolume ?? -1) || a.keyword.length - b.keyword.length);
  const heads: { name: string; toks: Set<string> }[] = [];
  const out: (T & { group: string })[] = [];
  const seedName = seed.trim().toLowerCase();
  for (const it of sorted) {
    const t = distinct(it.keyword);
    if (seedName && t.length === 0) { out.push({ ...it, group: seedName }); continue; }
    let best: { name: string; score: number } | null = null;
    for (const h of heads) {
      const shared = t.filter((x) => h.toks.has(x)).length;
      const score = shared / Math.max(1, Math.min(t.length, h.toks.size));
      if (score > 0.5 && (!best || score > best.score)) best = { name: h.name, score };
    }
    if (!best) { heads.push({ name: it.keyword, toks: new Set(t) }); out.push({ ...it, group: it.keyword }); }
    else out.push({ ...it, group: best.name });
  }
  return out;
}

export const isLongTail = (k: string) => k.trim().split(/\s+/).length >= 3;
