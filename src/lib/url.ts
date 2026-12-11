/**
 * Web sitesi adresi doğrulama ve SSRF'e karşı temel kontroller.
 * Bu dosya saf fonksiyonlardan oluşur ve ayrı test edilir (tests/url.test.ts).
 *
 * Aşama 2'deki tarayıcı ayrıca her istekte DNS sonucunu `isPrivateAddress` ile kontrol eder
 * ve her yönlendirmede (redirect) bu kontrolü tekrarlar.
 */
import { isIP } from 'node:net';

export type UrlCheck =
  | { ok: true; url: string; hostname: string; domain: string }
  | { ok: false; error: UrlError };

export type UrlError =
  | 'empty'
  | 'invalid'
  | 'protocol'
  | 'credentials'
  | 'port'
  | 'ip_literal'
  | 'local_host'
  | 'no_tld';

const BLOCKED_SUFFIXES = ['.local', '.localhost', '.internal', '.intranet', '.lan', '.home', '.corp', '.test', '.invalid', '.example'];

/** Kullanıcının yazdığı adresi kontrol eder ve `https://alanadi.at/` biçimine getirir. */
export function normalizeSiteUrl(input: string): UrlCheck {
  const raw = (input ?? '').trim();
  if (!raw) return { ok: false, error: 'empty' };
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;

  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return { ok: false, error: 'invalid' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'protocol' };
  if (u.username || u.password) return { ok: false, error: 'credentials' };
  if (u.port && u.port !== '80' && u.port !== '443') return { ok: false, error: 'port' };

  const hostname = u.hostname.toLowerCase().replace(/\.$/, '');
  const bare = hostname.replace(/^\[|\]$/g, '');
  if (isIP(bare) || /^\d+$/.test(bare) || /^0x[0-9a-f]+$/i.test(bare)) return { ok: false, error: 'ip_literal' };
  if (hostname === 'localhost' || BLOCKED_SUFFIXES.some((s) => hostname.endsWith(s))) {
    return { ok: false, error: 'local_host' };
  }
  const labels = hostname.split('.');
  if (labels.length < 2 || labels.some((l) => l.length === 0) || !/^[a-z]{2,}$|^xn--[a-z0-9-]+$/.test(labels.at(-1)!)) {
    return { ok: false, error: 'no_tld' };
  }

  const domain = hostname.replace(/^www\./, '');
  return { ok: true, url: `${u.protocol}//${hostname}/`, hostname, domain };
}

/** IP adresi özel, yerel, link-local, bulut metadata veya ayrılmış bir aralıkta mı? */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return isPrivateV4(ip);
  if (v === 6) return isPrivateV6(ip);
  return true; // IP değilse güvenli tarafta kal
}

function isPrivateV4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local + bulut metadata (169.254.169.254)
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 // multicast + ayrılmış
  );
}

function isPrivateV6(ip: string): boolean {
  const x = ip.toLowerCase();
  if (x === '::' || x === '::1') return true;
  const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateV4(mapped[1]);
  if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(x)) return true; // hex yazılmış IPv4-mapped
  return (
    x.startsWith('fc') || x.startsWith('fd') || // unique local
    /^fe[89ab]/.test(x) || // link-local
    x.startsWith('ff') || // multicast
    x.startsWith('64:ff9b:') || // NAT64
    x.startsWith('2001:db8') // dokümantasyon
  );
}
