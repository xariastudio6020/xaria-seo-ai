/**
 * Google Search Console – OAuth 2.0 (PKCE) ve Search Console API.
 * Sadece OKUMA izni istenir (webmasters.readonly). Token'lar veritabanında şifreli tutulur.
 * Bütün çağrılar sunucu tarafında; client secret ve token'lar tarayıcıya gönderilmez.
 */
import { createHash, randomBytes } from 'node:crypto';
import { fetch as ufetch } from 'undici';

export const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

type Env = Record<string, string | undefined>;
export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) =>
  Promise<{ status: number; ok: boolean; json: () => Promise<unknown>; text: () => Promise<string> }>;

export class GoogleError extends Error {
  constructor(public code: 'not_configured' | 'revoked' | 'no_permission' | 'quota' | 'provider_error', message?: string) { super(message ?? code); }
}

export function googleConfigured(env: Env = process.env) {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
}

/** Test için adresler değiştirilebilir (sadece sunucu ortam değişkeni). */
function urls(env: Env) {
  const accounts = (env.GOOGLE_ACCOUNTS_BASE ?? 'https://accounts.google.com').replace(/\/$/, '');
  const oauth = (env.GOOGLE_OAUTH_BASE ?? 'https://oauth2.googleapis.com').replace(/\/$/, '');
  const api = (env.GOOGLE_API_BASE ?? 'https://www.googleapis.com').replace(/\/$/, '');
  return { auth: `${accounts}/o/oauth2/v2/auth`, token: `${oauth}/token`, revoke: `${oauth}/revoke`, api: `${api}/webmasters/v3` };
}

export function redirectUri(env: Env = process.env) {
  return `${(env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '')}/api/google/callback`;
}

export function pkcePair() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function authUrl(state: string, challenge: string, env: Env = process.env) {
  const u = new URL(urls(env).auth);
  u.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID ?? '',
    redirect_uri: redirectUri(env),
    response_type: 'code',
    scope: GSC_SCOPE,
    access_type: 'offline',
    // refresh token'ın her bağlantıda gelmesi için
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  return u.toString();
}

type Opts = { env?: Env; fetch?: FetchLike };

async function call(url: string, init: Parameters<FetchLike>[1], o: Opts) {
  const f = o.fetch ?? (ufetch as unknown as FetchLike);
  let res;
  try {
    res = await f(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    throw new GoogleError('provider_error', e instanceof Error ? e.message : 'network');
  }
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* boş */ }
  if (!res.ok) {
    const err = json.error as string | { status?: string; message?: string } | undefined;
    const tag = typeof err === 'string' ? err : err?.status ?? '';
    const msg = typeof err === 'string' ? String(json.error_description ?? err) : err?.message ?? `HTTP ${res.status}`;
    if (tag === 'invalid_grant' || res.status === 401) throw new GoogleError('revoked', msg);
    if (res.status === 403 && /quota|rate/i.test(msg)) throw new GoogleError('quota', msg);
    if (res.status === 403) throw new GoogleError('no_permission', msg);
    if (res.status === 429) throw new GoogleError('quota', msg);
    throw new GoogleError('provider_error', `${res.status}: ${msg}`.slice(0, 300));
  }
  return json;
}

function form(body: Record<string, string>) {
  return { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() };
}

export async function exchangeCode(code: string, verifier: string, o: Opts = {}) {
  const env = o.env ?? process.env;
  const j = await call(urls(env).token, form({
    code, code_verifier: verifier, client_id: env.GOOGLE_CLIENT_ID ?? '', client_secret: env.GOOGLE_CLIENT_SECRET ?? '',
    redirect_uri: redirectUri(env), grant_type: 'authorization_code',
  }), o);
  const scope = String(j.scope ?? '');
  if (!scope.split(' ').includes(GSC_SCOPE)) throw new GoogleError('no_permission', 'scope_missing');
  if (typeof j.refresh_token !== 'string') throw new GoogleError('provider_error', 'no_refresh_token');
  return { refreshToken: j.refresh_token, accessToken: String(j.access_token ?? '') };
}

export async function accessToken(refreshToken: string, o: Opts = {}) {
  const env = o.env ?? process.env;
  const j = await call(urls(env).token, form({
    refresh_token: refreshToken, client_id: env.GOOGLE_CLIENT_ID ?? '', client_secret: env.GOOGLE_CLIENT_SECRET ?? '', grant_type: 'refresh_token',
  }), o);
  if (typeof j.access_token !== 'string') throw new GoogleError('provider_error', 'no_access_token');
  return j.access_token;
}

export async function revokeToken(token: string, o: Opts = {}) {
  const env = o.env ?? process.env;
  try { await call(urls(env).revoke, form({ token }), o); } catch { /* zaten geçersizse sorun değil */ }
}

export type Property = { siteUrl: string; permissionLevel: string };

export async function listProperties(token: string, o: Opts = {}): Promise<Property[]> {
  const env = o.env ?? process.env;
  const j = await call(`${urls(env).api}/sites`, { headers: { authorization: `Bearer ${token}` } }, o);
  const list = Array.isArray(j.siteEntry) ? j.siteEntry : [];
  return list
    .filter((e: { siteUrl?: unknown; permissionLevel?: unknown }) => typeof e.siteUrl === 'string' && e.permissionLevel !== 'siteUnverifiedUser')
    .map((e: { siteUrl: string; permissionLevel: string }) => ({ siteUrl: e.siteUrl, permissionLevel: e.permissionLevel }));
}

const bare = (h: string) => h.toLowerCase().replace(/^www\./, '');

/**
 * Siteye uyan Search Console mülkünü seçer. Öncelik: aynı adres (URL öneki) → alan adı mülkü → www'lu/www'suz aynı host.
 * Uyan yoksa null (kullanıcı listeden seçer). Başka bir sitenin mülkü asla otomatik seçilmez.
 */
export function matchProperty(props: Property[], siteUrl: string): string | null {
  const u = new URL(siteUrl);
  const prefix = `${u.protocol}//${u.host}/`;
  const exact = props.find((p) => p.siteUrl.toLowerCase() === prefix.toLowerCase());
  if (exact) return exact.siteUrl;
  const host = bare(u.hostname);
  const domain = props.find((p) => p.siteUrl.startsWith('sc-domain:') && (host === p.siteUrl.slice(10).toLowerCase() || host.endsWith(`.${p.siteUrl.slice(10).toLowerCase()}`)));
  if (domain) return domain.siteUrl;
  const same = props.find((p) => { try { const x = new URL(p.siteUrl); return bare(x.hostname) === host && x.pathname === '/'; } catch { return false; } });
  return same?.siteUrl ?? null;
}

export function propertyMatchesSite(property: string, siteUrl: string) {
  return matchProperty([{ siteUrl: property, permissionLevel: 'siteOwner' }], siteUrl) === property;
}

export type GscRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };

export async function searchAnalytics(token: string, property: string, body: {
  startDate: string; endDate: string; dimensions: ('query' | 'page' | 'date')[]; rowLimit?: number; type?: 'web';
}, o: Opts = {}): Promise<GscRow[]> {
  const env = o.env ?? process.env;
  const j = await call(`${urls(env).api}/sites/${encodeURIComponent(property)}/searchAnalytics/query`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'web', dataState: 'final', ...body }),
  }, o);
  return parseRows(j);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseRows(j: any): GscRow[] {
  const rows = Array.isArray(j?.rows) ? j.rows : [];
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return rows
    .filter((r: { keys?: unknown }) => Array.isArray(r.keys) && typeof r.keys[0] === 'string')
    .map((r: { keys: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }) => ({
      key: r.keys[0], clicks: Math.round(n(r.clicks)), impressions: Math.round(n(r.impressions)), ctr: n(r.ctr), position: n(r.position),
    }));
}

export type Sitemap = { path: string; lastSubmitted: string | null; lastDownloaded: string | null; isPending: boolean; errors: number; warnings: number; submitted: number | null };

export async function listSitemaps(token: string, property: string, o: Opts = {}): Promise<Sitemap[]> {
  const env = o.env ?? process.env;
  const j = await call(`${urls(env).api}/sites/${encodeURIComponent(property)}/sitemaps`, { headers: { authorization: `Bearer ${token}` } }, o);
  const list = Array.isArray(j.sitemap) ? j.sitemap : [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return list.map((m: any) => ({
    path: String(m.path ?? ''), lastSubmitted: m.lastSubmitted ?? null, lastDownloaded: m.lastDownloaded ?? null, isPending: Boolean(m.isPending),
    errors: Number(m.errors ?? 0), warnings: Number(m.warnings ?? 0),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    submitted: Array.isArray(m.contents) ? m.contents.reduce((a: number, c: any) => a + Number(c.submitted ?? 0), 0) : null,
  }));
}

/** YYYY-MM-DD, UTC */
export function day(offsetDays: number, from = new Date()) {
  const d = new Date(from); d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}
