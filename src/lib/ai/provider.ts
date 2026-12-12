/**
 * Sağlayıcıdan bağımsız AI katmanı (Claude / OpenAI).
 * - Anahtarlar sadece sunucuda (ortam değişkeni) okunur.
 * - Anahtar yoksa "not_configured" döner; uygulama sahte içerik üretmez.
 * - Geçici hatalarda (429/5xx) iki kez tekrar dener.
 */
import { fetch as ufetch } from 'undici';

export type AiProviderName = 'anthropic' | 'openai';

export type AiConfig =
  | { configured: true; provider: AiProviderName; model: string }
  | { configured: false; provider: null; model: null };

/** images: herkese açık resim adresleri (ör. ALT metni önerisi için modelin resmi görmesi) */
export type AiRequest = { system: string; prompt: string; maxTokens?: number; temperature?: number; json?: boolean; images?: string[] };
export type AiResult = { text: string; provider: AiProviderName; model: string; inputTokens: number; outputTokens: number };

export class AiError extends Error {
  constructor(public code: 'not_configured' | 'auth' | 'rate_limit' | 'provider_error' | 'timeout' | 'bad_output', message?: string) {
    super(message ?? code);
  }
}

type Env = Record<string, string | undefined>;

export function aiConfig(env: Env = process.env): AiConfig {
  const wanted = (env.AI_PROVIDER ?? 'anthropic').toLowerCase();
  const anthropic = env.ANTHROPIC_API_KEY?.trim() ? { provider: 'anthropic' as const, model: env.ANTHROPIC_MODEL?.trim() || 'claude-sonnet-5-5' } : null;
  const openai = env.OPENAI_API_KEY?.trim() && env.OPENAI_MODEL?.trim() ? { provider: 'openai' as const, model: env.OPENAI_MODEL.trim() } : null;
  const pick = wanted === 'openai' ? openai ?? anthropic : anthropic ?? openai;
  return pick ? { configured: true, ...pick } : { configured: false, provider: null, model: null };
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; json: () => Promise<unknown>; text: () => Promise<string> }>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function complete(req: AiRequest, opts: { env?: Env; fetchImpl?: FetchLike; timeoutMs?: number } = {}): Promise<AiResult> {
  const env = opts.env ?? process.env;
  const cfg = aiConfig(env);
  if (!cfg.configured) throw new AiError('not_configured');
  const doFetch: FetchLike = opts.fetchImpl ?? ((url, init) => ufetch(url, init) as never);
  const maxTokens = req.maxTokens ?? 4000;

  let url: string;
  let headers: Record<string, string>;
  let body: unknown;
  if (cfg.provider === 'anthropic') {
    url = `${(env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com').replace(/\/$/, '')}/v1/messages`;
    headers = { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY!.trim(), 'anthropic-version': '2023-06-01' };
    const content = req.images?.length
      ? [...req.images.map((u) => ({ type: 'image', source: { type: 'url', url: u } })), { type: 'text', text: req.prompt }]
      : req.prompt;
    body = { model: cfg.model, max_tokens: maxTokens, temperature: req.temperature ?? 0.7, system: req.system, messages: [{ role: 'user', content }] };
  } else {
    url = `${(env.OPENAI_BASE_URL ?? 'https://api.openai.com').replace(/\/$/, '')}/v1/chat/completions`;
    headers = { 'content-type': 'application/json', authorization: `Bearer ${env.OPENAI_API_KEY!.trim()}` };
    body = {
      model: cfg.model, max_completion_tokens: maxTokens, temperature: req.temperature ?? 0.7,
      messages: [{ role: 'system', content: req.system }, {
        role: 'user',
        content: req.images?.length ? [{ type: 'text', text: req.prompt }, ...req.images.map((u) => ({ type: 'image_url', image_url: { url: u } }))] : req.prompt,
      }],
      ...(req.json ? { response_format: { type: 'json_object' } } : {}),
    };
  }

  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await doFetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(opts.timeoutMs ?? 180_000) });
    } catch (e) {
      if (attempt < 2) { await sleep(1500 * (attempt + 1)); continue; }
      throw new AiError((e as Error).name === 'TimeoutError' ? 'timeout' : 'provider_error', String(e));
    }
    if (res.status === 401 || res.status === 403) throw new AiError('auth');
    if ((res.status === 429 || res.status >= 500) && attempt < 2) { await sleep(2000 * (attempt + 1)); continue; }
    if (res.status === 429) throw new AiError('rate_limit');
    if (!res.ok) throw new AiError('provider_error', `HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const j = (await res.json()) as any;
    if (cfg.provider === 'anthropic') {
      const text = (j.content ?? []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('');
      return { text, provider: 'anthropic', model: cfg.model, inputTokens: j.usage?.input_tokens ?? 0, outputTokens: j.usage?.output_tokens ?? 0 };
    }
    return { text: j.choices?.[0]?.message?.content ?? '', provider: 'openai', model: cfg.model, inputTokens: j.usage?.prompt_tokens ?? 0, outputTokens: j.usage?.completion_tokens ?? 0 };
  }
}

/** Model cevabındaki ilk JSON nesnesini çıkarır (```json bloklarını da kabul eder). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fenced ? fenced[1] : text;
  const start = src.indexOf('{');
  const end = src.lastIndexOf('}');
  if (start < 0 || end <= start) throw new AiError('bad_output', 'JSON bulunamadı');
  try { return JSON.parse(src.slice(start, end + 1)); } catch { throw new AiError('bad_output', 'JSON okunamadı'); }
}
