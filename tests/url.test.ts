import { describe, expect, it } from 'vitest';
import { isPrivateAddress, normalizeSiteUrl } from '../src/lib/url';

describe('normalizeSiteUrl', () => {
  it('alan adını https ile normalleştirir', () => {
    expect(normalizeSiteUrl('diamondlimousine.at')).toEqual({ ok: true, url: 'https://diamondlimousine.at/', hostname: 'diamondlimousine.at', domain: 'diamondlimousine.at' });
    const r = normalizeSiteUrl('  HTTPS://WWW.Example.COM/some/path?x=1 ');
    expect(r).toMatchObject({ ok: true, url: 'https://www.example.com/', domain: 'example.com' });
    expect(normalizeSiteUrl('http://example.at')).toMatchObject({ ok: true, url: 'http://example.at/' });
  });

  it.each([
    ['', 'empty'],
    ['ftp://example.com', 'protocol'],
    ['file:///etc/passwd', 'protocol'],
    ['javascript:alert(1)', 'invalid'],
    ['https://user:pass@example.com', 'credentials'],
    ['https://example.com:8080', 'port'],
    ['http://127.0.0.1', 'ip_literal'],
    ['http://169.254.169.254/latest/meta-data', 'ip_literal'],
    ['http://[::1]/', 'ip_literal'],
    ['http://2130706433', 'ip_literal'],
    ['http://0x7f000001', 'ip_literal'],
    ['http://localhost', 'local_host'],
    ['http://intranet.corp', 'local_host'],
    ['http://printer.local', 'local_host'],
    ['http://metadata.google.internal', 'local_host'],
    ['http://example', 'no_tld'],
  ])('%s reddedilir (%s)', (input, error) => {
    const r = normalizeSiteUrl(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(error);
  });
});

describe('isPrivateAddress', () => {
  it.each(['10.0.0.1', '127.0.0.1', '172.16.5.4', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', 'not-an-ip'])(
    '%s özel kabul edilir', (ip) => expect(isPrivateAddress(ip)).toBe(true));
  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '93.184.216.34', '2a00:1450:4001:82a::2004'])(
    '%s genel kabul edilir', (ip) => expect(isPrivateAddress(ip)).toBe(false));
});
