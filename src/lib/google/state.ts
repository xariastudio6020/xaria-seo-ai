/**
 * OAuth "state" çerezi: HMAC ile imzalı, 10 dakika geçerli, tek kullanımlık.
 * İçinde PKCE doğrulayıcısı, kullanıcı, firma ve site bulunur; geri dönüşte hepsi tekrar kontrol edilir.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const STATE_COOKIE = 'xs_gstate';
export type OAuthState = { n: string; v: string; uid: string; org: string; site: string; exp: number };

const sign = (data: string, secret: string) => createHmac('sha256', secret).update(data).digest('base64url');

export function newState(p: Omit<OAuthState, 'n' | 'exp'>, secret: string, now = Date.now()) {
  const st: OAuthState = { ...p, n: randomBytes(16).toString('base64url'), exp: now + 10 * 60_000 };
  const data = Buffer.from(JSON.stringify(st)).toString('base64url');
  return { state: st, cookie: `${data}.${sign(data, secret)}` };
}

export function readState(cookie: string | undefined, stateParam: string | null, secret: string, now = Date.now()): OAuthState | null {
  if (!cookie || !stateParam) return null;
  const [data, sig] = cookie.split('.');
  if (!data || !sig) return null;
  const want = Buffer.from(sign(data, secret)); const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let st: OAuthState;
  try { st = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')); } catch { return null; }
  if (st.exp < now) return null;
  const a = Buffer.from(st.n); const b = Buffer.from(stateParam);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return st;
}
