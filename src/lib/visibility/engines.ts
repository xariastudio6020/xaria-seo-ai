/**
 * AI görünürlük: bir soruyu (prompt) yapılandırılmış AI servislerine sorar ve cevapta markanın
 * geçip geçmediğini ölçer. Sadece anahtarı girilmiş servisler kullanılır; olmayan servis için sonuç üretilmez.
 * Not: API cevapları uygulamalardaki (ChatGPT, Gemini…) cevaplardan farklı olabilir; görünürlük garantisi verilmez.
 */
import { fetch as ufetch } from 'undici';

type Env = Record<string, string | undefined>;
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; json: () => Promise<unknown>; text: () => Promise<string> }>;

export type EngineId = 'claude' | 'chatgpt' | 'gemini' | 'perplexity';
export type Engine = { id: EngineId; label: string; model: string; web: boolean };

export function engines(env: Env = process.env): Engine[] {
  const out: Engine[] = [];
  const webClaude = env.VISIBILITY_WEB_SEARCH === 'true';
  if (env.ANTHROPIC_API_KEY?.trim()) out.push({ id: 'claude', label: 'Claude', model: env.VISIBILITY_ANTHROPIC_MODEL?.trim() || env.ANTHROPIC_MODEL?.trim() || 'claude-sonnet-5-5', web: webClaude });
  if (env.OPENAI_API_KEY?.trim() && env.OPENAI_MODEL?.trim()) out.push({ id: 'chatgpt', label: 'ChatGPT (API)', model: env.OPENAI_MODEL.trim(), web: false });
  if (env.GEMINI_API_KEY?.trim() && env.GEMINI_MODEL?.trim()) out.push({ id: 'gemini', label: 'Gemini', model: env.GEMINI_MODEL.trim(), web: env.VISIBILITY_WEB_SEARCH === 'true' });
  if (env.PERPLEXITY_API_KEY?.trim()) out.push({ id: 'perplexity', label: 'Perplexity', model: env.PERPLEXITY_MODEL?.trim() || 'sonar', web: true });
  return out;
}

export class EngineError extends Error {
  constructor(public code: 'auth' | 'rate_limit' | 'provider_error', message?: string) { super(message ?? code); }
}

export type Answer = { text: string; sources: string[]; tokens: number };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function post(f: FetchLike, url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  let res;
  try {
    res = await f(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
  } catch (e) { throw new EngineError('provider_error', String(e)); }
  if (res.status === 401 || res.status === 403) throw new EngineError('auth');
  if (res.status === 429) throw new EngineError('rate_limit');
  if (!res.ok) throw new EngineError('provider_error', `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

export async function ask(engine: Engine, prompt: string, o: { env?: Env; fetchImpl?: FetchLike } = {}): Promise<Answer> {
  const env = o.env ?? process.env;
  const f: FetchLike = o.fetchImpl ?? ((u, i) => ufetch(u, i) as never);
  if (engine.id === 'claude') {
    const j = await post(f, `${(env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com').replace(/\/$/, '')}/v1/messages`,
      { 'x-api-key': env.ANTHROPIC_API_KEY!.trim(), 'anthropic-version': '2023-06-01' },
      { model: engine.model, max_tokens: 1500, messages: [{ role: 'user', content: prompt }], ...(engine.web ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }] } : {}) });
    const blocks = Array.isArray(j.content) ? j.content : [];
    const text = blocks.filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('');
    const sources = blocks.flatMap((b: { type: string; content?: { url?: string }[]; citations?: { url?: string }[] }) =>
      b.type === 'web_search_tool_result' && Array.isArray(b.content) ? b.content.map((c) => c.url) : Array.isArray(b.citations) ? b.citations.map((c) => c.url) : []).filter(Boolean);
    return { text, sources: [...new Set(sources as string[])], tokens: (j.usage?.input_tokens ?? 0) + (j.usage?.output_tokens ?? 0) };
  }
  if (engine.id === 'chatgpt') {
    const j = await post(f, `${(env.OPENAI_BASE_URL ?? 'https://api.openai.com').replace(/\/$/, '')}/v1/chat/completions`,
      { authorization: `Bearer ${env.OPENAI_API_KEY!.trim()}` }, { model: engine.model, messages: [{ role: 'user', content: prompt }], max_completion_tokens: 1500 });
    return { text: String(j.choices?.[0]?.message?.content ?? ''), sources: [], tokens: (j.usage?.prompt_tokens ?? 0) + (j.usage?.completion_tokens ?? 0) };
  }
  if (engine.id === 'gemini') {
    const base = (env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
    const j = await post(f, `${base}/v1beta/models/${encodeURIComponent(engine.model)}:generateContent`, { 'x-goog-api-key': env.GEMINI_API_KEY!.trim() },
      { contents: [{ role: 'user', parts: [{ text: prompt }] }], ...(engine.web ? { tools: [{ google_search: {} }] } : {}) });
    const cand = j.candidates?.[0];
    const text = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
    const sources = (cand?.groundingMetadata?.groundingChunks ?? []).map((c: { web?: { uri?: string } }) => c.web?.uri).filter(Boolean);
    return { text, sources, tokens: j.usageMetadata?.totalTokenCount ?? 0 };
  }
  const j = await post(f, `${(env.PERPLEXITY_BASE_URL ?? 'https://api.perplexity.ai').replace(/\/$/, '')}/chat/completions`,
    { authorization: `Bearer ${env.PERPLEXITY_API_KEY!.trim()}` }, { model: engine.model, messages: [{ role: 'user', content: prompt }] });
  const sources = Array.isArray(j.citations) ? j.citations : Array.isArray(j.search_results) ? j.search_results.map((r: { url?: string }) => r.url).filter(Boolean) : [];
  return { text: String(j.choices?.[0]?.message?.content ?? ''), sources, tokens: (j.usage?.prompt_tokens ?? 0) + (j.usage?.completion_tokens ?? 0) };
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Bir terimin metindeki ilk geçtiği yer (kelime sınırına dikkat ederek). -1 = yok */
export function firstIndex(text: string, term: string) {
  const t = norm(term).trim();
  if (t.length < 2) return -1;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${esc(t)}(?=$|[^\\p{L}\\p{N}])`, 'u');
  const m = re.exec(norm(text));
  return m ? m.index + m[1].length : -1;
}

/**
 * Cevabı analiz eder: marka geçiyor mu, kaçıncı sırada anılıyor (marka + rakipler arasında ilk geçiş sırası),
 * hangi rakipler geçiyor, kaynaklarda sitenin alan adı var mı.
 */
export function analyzeAnswer(a: Answer, brandTerms: string[], competitorTerms: string[], domain: string) {
  const brandIdx = Math.min(...brandTerms.map((b) => firstIndex(a.text, b)).filter((i) => i >= 0), Infinity);
  const mentioned = Number.isFinite(brandIdx);
  const comp = competitorTerms.map((c) => ({ term: c, idx: firstIndex(a.text, c) })).filter((c) => c.idx >= 0);
  const position = mentioned ? 1 + comp.filter((c) => c.idx < brandIdx).length : null;
  const bare = domain.toLowerCase().replace(/^www\./, '');
  const cited = a.sources.some((u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, '') === bare; } catch { return false; } });
  return { mentioned, position, competitorMentions: comp.sort((x, y) => x.idx - y.idx).map((c) => c.term), cited };
}
