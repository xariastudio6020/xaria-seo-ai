/**
 * SSRF korumalı HTTP istemcisi.
 *
 * - Sadece http/https, sadece 80/443 portları, adreste kullanıcı adı/şifre yok.
 * - Alan adı DNS'te çözülür; adreslerden biri bile özel/iç ağ ise bağlantı kurulmaz.
 *   Kontrol bağlantı anında yapılır (DNS rebinding'e karşı: kontrol edilen IP'ye bağlanılır).
 * - Yönlendirmeler elle takip edilir ve her adımda aynı kontrol tekrarlanır (en fazla 5).
 * - Süre ve indirme boyutu sınırlıdır.
 */
import dns from 'node:dns';
import { isIP } from 'node:net';
import { Agent, fetch as ufetch, type Dispatcher } from 'undici';
import { isPrivateAddress } from '../url';

export const USER_AGENT = 'Mozilla/5.0 (compatible; XariaSEOBot/1.0; +https://seo.xariastudio.com/bot)';

export class BlockedUrlError extends Error {
  constructor(public reason: string) { super(`blocked:${reason}`); }
}

export type FetchResult = {
  url: string;
  finalUrl: string;
  status: number | null;
  redirects: { url: string; status: number }[];
  headers: Record<string, string>;
  body: string | null;
  bytes: number;
  truncated: boolean;
  timeMs: number;
  ttfbMs: number | null;
  error: string | null;
};

export type Fetcher = (url: string, opts?: { method?: 'GET' | 'HEAD'; maxBytes?: number; accept?: string; readBody?: boolean }) => Promise<FetchResult>;

export type FetcherOptions = {
  /** Sadece testler için: yerel test sunucusuna izin ver. */
  allowPrivate?: boolean;
  timeoutMs?: number;
  maxRedirects?: number;
};

export function checkFetchUrl(raw: string, allowPrivate = false): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new BlockedUrlError('invalid'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new BlockedUrlError('protocol');
  if (u.username || u.password) throw new BlockedUrlError('credentials');
  if (!allowPrivate) {
    if (u.port && u.port !== '80' && u.port !== '443') throw new BlockedUrlError('port');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && isPrivateAddress(host)) throw new BlockedUrlError('private_ip');
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
      throw new BlockedUrlError('local_host');
    }
  }
  return u;
}

type LookupCb = (err: NodeJS.ErrnoException | null, address?: string | dns.LookupAddress[], family?: number) => void;

function makeLookup(allowPrivate: boolean) {
  return (hostname: string, options: dns.LookupOptions, cb: LookupCb) => {
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addrs) => {
      if (err) return cb(err);
      const list = addrs as dns.LookupAddress[];
      if (!list.length) return cb(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
      if (!allowPrivate && list.some((a) => isPrivateAddress(a.address))) {
        return cb(Object.assign(new BlockedUrlError('private_dns'), { code: 'EBLOCKED' }));
      }
      if (options && options.all) return cb(null, list);
      return cb(null, list[0].address, list[0].family);
    });
  };
}

export function createFetcher(options: FetcherOptions = {}): Fetcher & { close: () => Promise<void> } {
  const allowPrivate = options.allowPrivate ?? false;
  const timeoutMs = options.timeoutMs ?? 15000;
  const maxRedirects = options.maxRedirects ?? 5;
  const agent: Dispatcher = new Agent({
    connect: { lookup: makeLookup(allowPrivate) as never, timeout: 10000 },
    headersTimeout: timeoutMs,
    bodyTimeout: timeoutMs,
    connections: 8,
  });

  const fetcher = (async (url, opts = {}) => {
    const method = opts.method ?? 'GET';
    const maxBytes = opts.maxBytes ?? 3_000_000;
    const readBody = opts.readBody ?? method === 'GET';
    const started = Date.now();
    const redirects: FetchResult['redirects'] = [];
    let current = url;
    const base: Omit<FetchResult, 'finalUrl' | 'status' | 'headers' | 'body' | 'bytes' | 'truncated' | 'ttfbMs' | 'error'> = { url, redirects, timeMs: 0 };

    for (let hop = 0; hop <= maxRedirects; hop++) {
      try {
        checkFetchUrl(current, allowPrivate);
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        const t0 = Date.now();
        const res = await ufetch(current, {
          method,
          redirect: 'manual',
          dispatcher: agent,
          signal: ctrl.signal,
          headers: {
            'user-agent': USER_AGENT,
            accept: opts.accept ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5',
            'accept-language': 'de,en;q=0.8,tr;q=0.6',
          },
        });
        const ttfb = Date.now() - t0;
        const headers: Record<string, string> = {};
        res.headers.forEach((v, k) => { headers[k] = v; });

        if (res.status >= 300 && res.status < 400 && headers.location) {
          redirects.push({ url: current, status: res.status });
          try { await res.body?.cancel(); } catch { /* yok say */ }
          clearTimeout(timer);
          current = new URL(headers.location, current).toString();
          continue;
        }

        let body: string | null = null;
        let bytes = 0;
        let truncated = false;
        if (readBody && res.body) {
          const reader = res.body.getReader();
          const chunks: Uint8Array[] = [];
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > maxBytes) { truncated = true; try { await reader.cancel(); } catch { /* yok say */ } break; }
            chunks.push(value);
          }
          body = Buffer.concat(chunks).toString('utf8');
        } else {
          try { await res.body?.cancel(); } catch { /* yok say */ }
          bytes = Number(headers['content-length'] ?? 0) || 0;
        }
        clearTimeout(timer);
        return { ...base, finalUrl: current, status: res.status, headers, body, bytes, truncated, ttfbMs: ttfb, timeMs: Date.now() - started, error: null };
      } catch (e) {
        const err = e as Error & { code?: string; cause?: { code?: string; message?: string } };
        const code = err instanceof BlockedUrlError ? err.message
          : err.cause instanceof BlockedUrlError ? err.cause.message
          : err.name === 'AbortError' ? 'timeout'
          : err.cause?.code ?? err.code ?? 'network_error';
        return { ...base, finalUrl: current, status: null, headers: {}, body: null, bytes: 0, truncated: false, ttfbMs: null, timeMs: Date.now() - started, error: String(code) };
      }
    }
    return { ...base, finalUrl: current, status: null, headers: {}, body: null, bytes: 0, truncated: false, ttfbMs: null, timeMs: Date.now() - started, error: 'too_many_redirects' };
  }) as Fetcher & { close: () => Promise<void> };

  fetcher.close = () => agent.close();
  return fetcher;
}
