/**
 * SSRF korumalı genel HTTP istemcisi (WordPress REST API gibi kullanıcının verdiği adresler için).
 * Tarayıcıdaki safe-fetch ile aynı kurallar: sadece http/https ve 80/443, özel/iç ağ IP'lerine bağlanmaz
 * (kontrol bağlantı anında, DNS rebinding'e karşı), boyut ve süre sınırı. POST yönlendirmeleri takip edilmez.
 */
import dns from 'node:dns';
import { Agent, fetch as ufetch } from 'undici';
import { isPrivateAddress } from '../url';
import { BlockedUrlError, checkFetchUrl, USER_AGENT } from '../crawler/safe-fetch';

export type HttpResponse = { status: number; headers: Record<string, string>; text: string; json: <T = unknown>() => T | null; url: string };
export type HttpOptions = { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; headers?: Record<string, string>; body?: string; timeoutMs?: number; maxBytes?: number; allowPrivate?: boolean };
export type HttpClient = (url: string, o?: HttpOptions) => Promise<HttpResponse>;

type LookupCb = (err: NodeJS.ErrnoException | null, address?: string | dns.LookupAddress[], family?: number) => void;

const agents = new Map<boolean, Agent>();
function agentFor(allowPrivate: boolean) {
  let a = agents.get(allowPrivate);
  if (!a) {
    a = new Agent({
      connect: {
        timeout: 10_000,
        lookup: ((hostname: string, options: dns.LookupOptions, cb: LookupCb) => {
          dns.lookup(hostname, { all: true, verbatim: true }, (err, addrs) => {
            if (err) return cb(err);
            const list = addrs as dns.LookupAddress[];
            if (!list.length) return cb(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
            if (!allowPrivate && list.some((x) => isPrivateAddress(x.address))) return cb(Object.assign(new BlockedUrlError('private_dns'), { code: 'EBLOCKED' }));
            if (options?.all) return cb(null, list);
            return cb(null, list[0].address, list[0].family);
          });
        }) as never,
      },
      connections: 6,
    });
    agents.set(allowPrivate, a);
  }
  return a;
}

export class HttpError extends Error {
  constructor(public code: string) { super(code); }
}

export const safeHttp: HttpClient = async (url, o = {}) => {
  const method = o.method ?? 'GET';
  const allowPrivate = o.allowPrivate ?? false;
  const maxBytes = o.maxBytes ?? 5_000_000;
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    try { checkFetchUrl(current, allowPrivate); } catch (e) { throw new HttpError(e instanceof BlockedUrlError ? `blocked_${e.reason}` : 'invalid_url'); }
    let res;
    try {
      res = await ufetch(current, {
        method, redirect: 'manual', dispatcher: agentFor(allowPrivate), signal: AbortSignal.timeout(o.timeoutMs ?? 30_000),
        headers: { 'user-agent': USER_AGENT, accept: 'application/json', ...(o.headers ?? {}) }, body: o.body,
      });
    } catch (e) {
      const err = e as Error & { cause?: { code?: string } };
      if (err.cause instanceof BlockedUrlError) throw new HttpError(`blocked_${err.cause.reason}`);
      throw new HttpError(err.name === 'TimeoutError' ? 'timeout' : err.cause?.code ?? 'network_error');
    }
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => { headers[k] = v; });
    if (res.status >= 300 && res.status < 400 && headers.location && method === 'GET') {
      await res.body?.cancel().catch(() => {});
      current = new URL(headers.location, current).toString();
      continue;
    }
    const chunks: Uint8Array[] = []; let n = 0;
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.byteLength;
        if (n > maxBytes) { await reader.cancel().catch(() => {}); throw new HttpError('too_large'); }
        chunks.push(value);
      }
    }
    const text = Buffer.concat(chunks).toString('utf8');
    return {
      status: res.status, headers, text, url: current,
      json: <T,>() => { try { return JSON.parse(text.replace(/^﻿/, '')) as T; } catch { return null; } },
    };
  }
  throw new HttpError('too_many_redirects');
};
