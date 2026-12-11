import { describe, expect, it } from 'vitest';
import { decryptJson, encryptJson } from '../src/lib/crypto';

const KEY = 'test-key-0123456789-0123456789-abcdef';

describe('crypto', () => {
  it('şifreler ve geri çözer', () => {
    const data = { accessToken: 'ya29.secret', refresh: 'r1', n: 5 };
    const enc = encryptJson(data, KEY);
    expect(enc).not.toContain('ya29');
    expect(decryptJson(enc, KEY)).toEqual(data);
  });
  it('her seferinde farklı çıktı üretir (rastgele IV)', () => {
    expect(encryptJson('x', KEY)).not.toBe(encryptJson('x', KEY));
  });
  it('yanlış anahtar veya değiştirilmiş veri reddedilir', () => {
    const enc = encryptJson({ a: 1 }, KEY);
    expect(() => decryptJson(enc, KEY + 'x')).toThrow();
    const parts = enc.split('.');
    parts[3] = Buffer.from('tampered').toString('base64');
    expect(() => decryptJson(parts.join('.'), KEY)).toThrow();
  });
  it('kısa anahtarı kabul etmez', () => {
    expect(() => encryptJson({}, 'short')).toThrow();
  });
});
