import { describe, expect, it } from 'vitest';
import { aiConfig, complete, extractJson, AiError } from '../src/lib/ai/provider';
import { finalizeArticle, buildPrompt, slugify, generateArticle, type GenerateInput } from '../src/lib/content/generate';
import { markdownToHtml, toHtml, toMarkdown } from '../src/lib/content/export';

type Call = { url: string; headers: Record<string, string>; body: Record<string, unknown> };
function fakeFetch(responses: { status: number; json?: unknown }[], calls: Call[] = []) {
  let i = 0;
  return async (url: string, init: { headers: Record<string, string>; body: string }) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const r = responses[Math.min(i++, responses.length - 1)];
    return { status: r.status, ok: r.status < 300, json: async () => r.json, text: async () => JSON.stringify(r.json ?? {}) };
  };
}

describe('AI sağlayıcı', () => {
  it('anahtar yoksa yapılandırılmamış sayılır ve sahte içerik üretmez', async () => {
    expect(aiConfig({})).toEqual({ configured: false, provider: null, model: null });
    await expect(complete({ system: 's', prompt: 'p' }, { env: {} })).rejects.toMatchObject({ code: 'not_configured' });
  });
  it('OpenAI için model zorunlu; tercih edilen sağlayıcı seçilir', () => {
    expect(aiConfig({ OPENAI_API_KEY: 'x' }).configured).toBe(false);
    expect(aiConfig({ AI_PROVIDER: 'openai', OPENAI_API_KEY: 'x', OPENAI_MODEL: 'm1', ANTHROPIC_API_KEY: 'a' })).toMatchObject({ provider: 'openai', model: 'm1' });
    expect(aiConfig({ ANTHROPIC_API_KEY: 'a' })).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5' });
  });
  it('Claude isteği doğru başlıklarla gider ve cevap okunur', async () => {
    const calls: Call[] = [];
    const r = await complete({ system: 'sys', prompt: 'hallo' }, {
      env: { ANTHROPIC_API_KEY: 'sk-test', ANTHROPIC_MODEL: 'claude-x' },
      fetchImpl: fakeFetch([{ status: 200, json: { content: [{ type: 'text', text: 'Antwort' }], usage: { input_tokens: 11, output_tokens: 22 } } }], calls) as never,
    });
    expect(r).toMatchObject({ text: 'Antwort', provider: 'anthropic', model: 'claude-x', inputTokens: 11, outputTokens: 22 });
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0].headers['x-api-key']).toBe('sk-test');
    expect(calls[0].headers['anthropic-version']).toBe('2023-06-01');
    expect(calls[0].body).toMatchObject({ model: 'claude-x', system: 'sys', messages: [{ role: 'user', content: 'hallo' }] });
  });
  it('OpenAI cevabı okunur, JSON modu istenir', async () => {
    const calls: Call[] = [];
    const r = await complete({ system: 's', prompt: 'p', json: true }, {
      env: { AI_PROVIDER: 'openai', OPENAI_API_KEY: 'k', OPENAI_MODEL: 'gpt-x' },
      fetchImpl: fakeFetch([{ status: 200, json: { choices: [{ message: { content: '{"a":1}' } }], usage: { prompt_tokens: 3, completion_tokens: 4 } } }], calls) as never,
    });
    expect(r).toMatchObject({ text: '{"a":1}', provider: 'openai', inputTokens: 3, outputTokens: 4 });
    expect(calls[0].headers.authorization).toBe('Bearer k');
    expect(calls[0].body.response_format).toEqual({ type: 'json_object' });
  });
  it('429’da tekrar dener; 401’de hemen durur', async () => {
    const calls: Call[] = [];
    const r = await complete({ system: 's', prompt: 'p' }, {
      env: { ANTHROPIC_API_KEY: 'k' },
      fetchImpl: fakeFetch([{ status: 429 }, { status: 200, json: { content: [{ type: 'text', text: 'ok' }], usage: {} } }], calls) as never,
    });
    expect(r.text).toBe('ok');
    expect(calls).toHaveLength(2);
    await expect(complete({ system: 's', prompt: 'p' }, { env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl: fakeFetch([{ status: 401 }]) as never }))
      .rejects.toMatchObject({ code: 'auth' });
  }, 15000);
  it('JSON çıkarma', () => {
    expect(extractJson('Hier:\n```json\n{"x":2}\n```')).toEqual({ x: 2 });
    expect(extractJson('vorher {"y":[1,2]} nachher')).toEqual({ y: [1, 2] });
    expect(() => extractJson('kein json')).toThrow(AiError);
  });
});

const input: GenerateInput = {
  siteName: 'Diamond Limousine', siteUrl: 'https://www.diamondlimousine.at/', topic: 'Flughafentransfer', targetKeyword: 'flughafentransfer innsbruck',
  language: 'de', tone: 'premium', words: 300, relatedKeywords: ['chauffeur innsbruck'],
  internalPages: [{ url: 'https://www.diamondlimousine.at/preis.html', title: 'Preise' }, { url: 'https://www.diamondlimousine.at/buchung.html', title: 'Buchung' }],
};
const words = (n: number) => Array.from({ length: n }, (_, i) => `wort${i}`).join(' ');
const raw = {
  title: 'Flughafentransfer Innsbruck mit Chauffeur',
  metaTitle: 'Flughafentransfer Innsbruck | Diamond Limousine',
  metaDescription: 'Flughafentransfer Innsbruck mit Chauffeur: pünktlich, diskret und zum Festpreis. Jetzt online buchen und entspannt ankommen.',
  slug: 'Flughafentransfer Innsbruck!',
  bodyMarkdown: `# Doppelte H1\n\n## Warum ein Chauffeur\n\n${words(320)} Siehe [Preise](https://www.diamondlimousine.at/preis.html), [Erfunden](https://www.diamondlimousine.at/gibt-es-nicht.html) und [Wikipedia](https://de.wikipedia.org/wiki/Innsbruck). Preis: [PREIS EINFÜGEN].`,
  faq: [{ q: 'Wie früh buchen?', a: 'Am besten 24 Stunden vorher.' }],
  internalLinks: [{ url: 'https://www.diamondlimousine.at/preis.html', anchor: 'Preise' }, { url: 'https://www.diamondlimousine.at/fake.html', anchor: 'Fake' }],
  relatedKeywords: ['chauffeur innsbruck'],
};

describe('makale doğrulama', () => {
  it('sitede olmayan iç linkleri atar, dış linkleri bırakır, H1’i temizler', () => {
    const a = finalizeArticle(raw, input);
    expect(a.internalLinks.map((l) => l.url)).toEqual(['https://www.diamondlimousine.at/preis.html']);
    expect(a.bodyMarkdown).toContain('[Preise](https://www.diamondlimousine.at/preis.html)');
    expect(a.bodyMarkdown).not.toContain('gibt-es-nicht');
    expect(a.bodyMarkdown).toContain('Erfunden');
    expect(a.bodyMarkdown).toContain('[Wikipedia](https://de.wikipedia.org/wiki/Innsbruck)');
    expect(a.bodyMarkdown.startsWith('# ')).toBe(false);
    expect(a.slug).toBe('flughafentransfer-innsbruck');
    expect(a.warnings).toEqual(expect.arrayContaining(['removed_links', 'placeholders']));
    expect(a.warnings).not.toContain('too_short');
  });
  it('eksik alanlı çıktıyı reddeder', () => {
    expect(() => finalizeArticle({ title: 'x' }, input)).toThrow(AiError);
  });
  it('prompt: dil, izinli sayfalar ve uydurma yasağı', () => {
    const { system, prompt } = buildPrompt(input);
    expect(system).toContain('Deutsch');
    expect(system).toMatch(/Erfinde KEINE Fakten/);
    expect(prompt).toContain('https://www.diamondlimousine.at/preis.html');
    expect(prompt).toContain('flughafentransfer innsbruck');
  });
  it('bozuk ilk cevaptan sonra bir kez tekrar dener', async () => {
    const good = { content: [{ type: 'text', text: JSON.stringify(raw) }], usage: { input_tokens: 1, output_tokens: 2 } };
    const calls: Call[] = [];
    const r = await generateArticle(input, { env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl: fakeFetch([{ status: 200, json: { content: [{ type: 'text', text: 'Entschuldigung, kein JSON' }], usage: {} } }, { status: 200, json: good }], calls) as never });
    expect(calls).toHaveLength(2);
    expect(r.article.title).toBe(raw.title);
  });
  it('slugify Türkçe ve Almanca karakterler', () => {
    expect(slugify('Größe & Çiçek Şehir – Über')).toBe('groesse-cicek-sehir-ueber');
  });
});

describe('dışa aktarma güvenliği', () => {
  it('HTML kaçışlanır, javascript: linki oluşmaz', () => {
    const h = markdownToHtml('## Titel <script>alert(1)</script>\n\nText [x](javascript:alert(1)) und [ok](https://a.at/) **fett**\n\n- a\n- b');
    expect(h).toContain('<h2>Titel &lt;script&gt;alert(1)&lt;/script&gt;</h2>');
    expect(h).not.toContain('href="javascript');
    expect(h).toContain('<a href="https://a.at/">ok</a>');
    expect(h).toContain('<strong>fett</strong>');
    expect(h).toContain('<ul>\n<li>a</li>\n<li>b</li>\n</ul>');
  });
  it('FAQ JSON-LD içinde </script> kaçışlanır', () => {
    const html = toHtml({ title: 'T', metaTitle: 'M', metaDescription: 'D', slug: 's', language: 'de', bodyMarkdown: 'x', faq: [{ q: 'Q</script><b>', a: 'A' }] });
    expect(html).toContain('"@type":"FAQPage"');
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(toMarkdown({ title: 'T', metaTitle: 'M', metaDescription: 'D', slug: 's', language: 'de', bodyMarkdown: 'x', faq: [] })).toContain('# T');
  });
});
