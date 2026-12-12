import { describe, expect, it } from 'vitest';
import { parseDfs, researchKeyword, groupKeywords, isLongTail, DfsError } from '../src/lib/keywords/dataforseo';

const overview = { status_code: 20000, cost: 0.01, tasks: [{ status_code: 20000, cost: 0.01, result: [{ items: [
  { keyword: 'chauffeur innsbruck', keyword_info: { search_volume: 390, cpc: 2.1, competition: 0.4 }, keyword_properties: { keyword_difficulty: 18 }, search_intent_info: { main_intent: 'commercial' } },
] }] }] };
const related = { status_code: 20000, cost: 0.02, tasks: [{ status_code: 20000, result: [{ items: [
  { keyword_data: { keyword: 'limousinenservice innsbruck', keyword_info: { search_volume: 140 }, keyword_properties: { keyword_difficulty: 9 }, search_intent_info: { main_intent: 'transactional' } } },
  { keyword_data: { keyword: 'chauffeur innsbruck', keyword_info: { search_volume: 390 } } },
] }] }] };
const suggestions = { status_code: 20000, cost: 0.01, tasks: [{ status_code: 20000, result: [{ items: [
  { keyword: 'chauffeur innsbruck flughafen', keyword_info: { search_volume: 50 }, keyword_properties: { keyword_difficulty: null } },
  { keyword: 'chauffeur innsbruck preise', keyword_info: { search_volume: null } },
] }] }] };

describe('DataForSEO', () => {
  it('iki farklı cevap biçimini okur; olmayan değer null kalır', () => {
    const a = parseDfs(overview, 'seed').items[0];
    expect(a).toEqual({ keyword: 'chauffeur innsbruck', searchVolume: 390, difficulty: 18, intent: 'commercial', cpc: 2.1, competition: 0.4, source: 'seed' });
    const b = parseDfs(related, 'related').items[0];
    expect(b).toMatchObject({ keyword: 'limousinenservice innsbruck', searchVolume: 140, difficulty: 9, intent: 'transactional', cpc: null });
    const c = parseDfs(suggestions, 'suggestion').items[1];
    expect(c).toMatchObject({ searchVolume: null, difficulty: null, intent: null });
  });
  it('hata kodlarını ayırt eder', () => {
    expect(() => parseDfs({ tasks: [{ status_code: 40200, status_message: 'Payment Required.' }] }, 'seed')).toThrow(expect.objectContaining({ code: 'no_credit' }));
    expect(() => parseDfs({ tasks: [{ status_code: 40501 }] }, 'seed')).toThrow(DfsError);
  });
  it('üç isteği yapar, birleştirir, tekrarları atar, hacme göre sıralar', async () => {
    const calls: { url: string; auth: string; body: unknown[] }[] = [];
    const fetchImpl = async (url: string, init: { headers: Record<string, string>; body: string }) => {
      calls.push({ url, auth: init.headers.authorization, body: JSON.parse(init.body) });
      const j = url.includes('keyword_overview') ? overview : url.includes('related') ? related : suggestions;
      return { status: 200, ok: true, json: async () => j };
    };
    const r = await researchKeyword('Chauffeur Innsbruck', 'Austria', 'de', { env: { DATAFORSEO_LOGIN: 'u', DATAFORSEO_PASSWORD: 'p' }, fetchImpl: fetchImpl as never });
    expect(calls).toHaveLength(3);
    expect(calls[0].auth).toBe(`Basic ${Buffer.from('u:p').toString('base64')}`);
    expect(calls.every((c) => (c.body[0] as { location_name: string }).location_name === 'Austria')).toBe(true);
    expect(r.items.map((i) => i.keyword)).toEqual(['chauffeur innsbruck', 'limousinenservice innsbruck', 'chauffeur innsbruck flughafen', 'chauffeur innsbruck preise']);
    expect(r.items[0].difficulty).toBe(18); // seed verisi korunur
    expect(r.cost).toBeCloseTo(0.04);
  });
  it('kimlik bilgisi yoksa istek yapmaz', async () => {
    await expect(researchKeyword('x', 'Austria', 'de', { env: {} })).rejects.toMatchObject({ code: 'not_configured' });
  });
  it('gruplama ve uzun kuyruk', () => {
    const g = groupKeywords([
      { keyword: 'chauffeur innsbruck', searchVolume: 390 },
      { keyword: 'chauffeur innsbruck preise', searchVolume: 20 },
      { keyword: 'flughafentransfer wien', searchVolume: 900 },
      { keyword: 'flughafentransfer wien innsbruck', searchVolume: 40 },
    ]);
    const by = Object.fromEntries(g.map((x) => [x.keyword, x.group]));
    expect(by['chauffeur innsbruck preise']).toBe('chauffeur innsbruck');
    expect(by['flughafentransfer wien innsbruck']).toBe('flughafentransfer wien');
    // Ana kelime verilince ortak yer adı (innsbruck) tek başına gruplamaz
    const s = Object.fromEntries(groupKeywords([
      { keyword: 'flughafen innsbruck parken', searchVolume: 1300 },
      { keyword: 'flughafen innsbruck taxi', searchVolume: 880 },
      { keyword: 'flughafentransfer innsbruck', searchVolume: 320 },
      { keyword: 'flughafentransfer innsbruck preise', searchVolume: 40 },
      { keyword: 'flughafentransfer preise innsbruck günstig', searchVolume: 10 },
    ], 'flughafentransfer innsbruck').map((x) => [x.keyword, x.group]));
    expect(s['flughafen innsbruck taxi']).toBe('flughafen innsbruck taxi');
    expect(s['flughafentransfer innsbruck']).toBe('flughafentransfer innsbruck');
    expect(s['flughafentransfer preise innsbruck günstig']).toBe('flughafentransfer innsbruck preise');
    expect(isLongTail('chauffeur innsbruck preise')).toBe(true);
    expect(isLongTail('chauffeur innsbruck')).toBe(false);
  });
});
