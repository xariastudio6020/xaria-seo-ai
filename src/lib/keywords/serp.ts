/**
 * DataForSEO – Google sıralama kontrolü (SERP) ve bir alan adının sıralandığı kelimeler (Labs ranked_keywords).
 * Sadece sağlayıcıdan dönen gerçek sonuçlar kaydedilir. Bulunamayan kelime "ilk 100'de yok" (null) olarak işaretlenir,
 * tahmini bir sıra yazılmaz.
 */
import { fetch as ufetch } from 'undici';
import { DfsError, dfsConfigured } from './dataforseo';

type Env = Record<string, string | undefined>;
type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; json: () => Promise<unknown> }>;
type Opts = { env?: Env; fetchImpl?: FetchLike };

const bare = (h: string) => h.toLowerCase().replace(/^www\./, '');

export function hostMatches(itemDomain: string | null | undefined, siteHost: string) {
  if (!itemDomain) return false;
  return bare(itemDomain) === bare(siteHost);
}

async function post(path: string, task: Record<string, unknown>, o: Opts) {
  const env = o.env ?? process.env;
  if (!dfsConfigured(env)) throw new DfsError('not_configured');
  const doFetch: FetchLike = o.fetchImpl ?? ((u, i) => ufetch(u, i) as never);
  const base = (env.DATAFORSEO_BASE_URL ?? 'https://api.dataforseo.com').replace(/\/$/, '');
  const auth = Buffer.from(`${env.DATAFORSEO_LOGIN!.trim()}:${env.DATAFORSEO_PASSWORD!.trim()}`).toString('base64');
  const res = await doFetch(`${base}/v3/${path}`, {
    method: 'POST', headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
    body: JSON.stringify([task]), signal: AbortSignal.timeout(90_000),
  });
  if (res.status === 401) throw new DfsError('auth');
  if (res.status === 402) throw new DfsError('no_credit');
  if (!res.ok) throw new DfsError('provider_error', `HTTP ${res.status}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json: any = await res.json();
  const t = json?.tasks?.[0];
  if (!t || t.status_code !== 20000) {
    const code = t?.status_code ?? json?.status_code;
    if (code === 40200 || code === 40210) throw new DfsError('no_credit', t?.status_message);
    if (code === 40100 || code === 40101 || code === 40104) throw new DfsError('auth', t?.status_message);
    throw new DfsError('provider_error', `${code}: ${t?.status_message ?? 'unknown'}`);
  }
  return { result: t.result?.[0] ?? null, cost: Number(t.cost ?? json.cost ?? 0) };
}

export type SerpRank = { position: number | null; url: string | null; cost: number; checkedDepth: number };

/** Saf fonksiyon: SERP sonucundan sitenin ilk organik sırasını bulur. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function findRank(result: any, siteHost: string): { position: number | null; url: string | null } {
  const items = Array.isArray(result?.items) ? result.items : [];
  for (const it of items) {
    if (it?.type !== 'organic') continue;
    if (hostMatches(it.domain, siteHost)) return { position: Number(it.rank_group) || null, url: typeof it.url === 'string' ? it.url : null };
  }
  return { position: null, url: null };
}

export async function checkRank(keyword: string, siteHost: string, location: string, language: string, o: Opts = {}): Promise<SerpRank> {
  const depth = 100;
  const { result, cost } = await post('serp/google/organic/live/regular', {
    keyword, location_name: location, language_code: language, depth,
  }, o);
  return { ...findRank(result, siteHost), cost, checkedDepth: depth };
}

export type RankedKeyword = { keyword: string; position: number; url: string | null; searchVolume: number | null };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseRanked(result: any): { items: RankedKeyword[]; total: number } {
  const out: RankedKeyword[] = [];
  for (const it of Array.isArray(result?.items) ? result.items : []) {
    const k = it?.keyword_data?.keyword;
    const serp = it?.ranked_serp_element?.serp_item;
    const pos = Number(serp?.rank_group);
    if (typeof k !== 'string' || !Number.isFinite(pos) || pos <= 0) continue;
    const vol = it?.keyword_data?.keyword_info?.search_volume;
    out.push({ keyword: k.toLowerCase(), position: pos, url: typeof serp?.url === 'string' ? serp.url : null, searchVolume: typeof vol === 'number' ? vol : null });
  }
  return { items: out, total: Number(result?.total_count ?? out.length) };
}

/** Bir alan adının Google'da ilk 100'de sıralandığı kelimeler (arama hacmine göre en fazla `limit` tane). */
export async function rankedKeywords(domain: string, location: string, language: string, limit = 300, o: Opts = {}) {
  const { result, cost } = await post('dataforseo_labs/google/ranked_keywords/live', {
    target: bare(domain), location_name: location, language_code: language, limit,
    item_types: ['organic'], order_by: ['keyword_data.keyword_info.search_volume,desc'],
  }, o);
  return { ...parseRanked(result), cost };
}

export type Gap = {
  shared: { keyword: string; searchVolume: number | null; own: number; them: number }[];
  missing: { keyword: string; searchVolume: number | null; them: number; url: string | null }[];
  onlyOwn: number;
};

/** Saf fonksiyon: kelime karşılaştırması. missing = rakip sıralanıyor, sen ilk 100'de değilsin. */
export function keywordGap(own: RankedKeyword[], them: RankedKeyword[]): Gap {
  const ownMap = new Map(own.map((k) => [k.keyword, k]));
  const shared: Gap['shared'] = [];
  const missing: Gap['missing'] = [];
  for (const k of them) {
    const o = ownMap.get(k.keyword);
    if (o) shared.push({ keyword: k.keyword, searchVolume: k.searchVolume ?? o.searchVolume, own: o.position, them: k.position });
    else missing.push({ keyword: k.keyword, searchVolume: k.searchVolume, them: k.position, url: k.url });
  }
  const themSet = new Set(them.map((k) => k.keyword));
  const sortVol = <T extends { searchVolume: number | null }>(a: T, b: T) => (b.searchVolume ?? -1) - (a.searchVolume ?? -1);
  return { shared: shared.sort(sortVol), missing: missing.sort(sortVol), onlyOwn: own.filter((k) => !themSet.has(k.keyword)).length };
}
