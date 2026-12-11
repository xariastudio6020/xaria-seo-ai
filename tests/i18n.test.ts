import { describe, expect, it } from 'vitest';
import { dictionaries } from '../src/i18n/dictionaries';

function keys(o: unknown, p = ''): string[] {
  if (typeof o !== 'object' || o === null) return [p];
  return Object.entries(o).flatMap(([k, v]) => keys(v, p ? `${p}.${k}` : k)).sort();
}

describe('i18n', () => {
  const base = keys(dictionaries.tr);
  it.each(['de', 'en'] as const)('%s bütün anahtarlara sahip', (l) => {
    expect(keys(dictionaries[l])).toEqual(base);
  });
  it('boş metin yok', () => {
    for (const d of Object.values(dictionaries)) {
      for (const k of keys(d)) {
        const v = k.split('.').reduce<unknown>((o, x) => (o as Record<string, unknown>)[x], d);
        expect(String(v).trim().length, k).toBeGreaterThan(0);
      }
    }
  });
});
