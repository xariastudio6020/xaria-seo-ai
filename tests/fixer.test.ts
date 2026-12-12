import { describe, expect, it, beforeAll } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import sharp from 'sharp';
import { readZip, safePath, ZipError } from '../src/lib/fixer/zip';
import { fixSite, shortenTitle, cutAtWord, pageUrl, type FixOptions, type FixResult } from '../src/lib/fixer/fix';
import { outsideHead, setTitle, upsertMeta, insertInHead, getTitle, getMeta } from '../src/lib/fixer/html';
import { buildReport } from '../src/lib/fixer/report';

const dec = new TextDecoder();
const opts: FixOptions = { baseUrl: 'https://www.example.at', defaultLang: 'de', siteName: 'Beispiel', meta: true, canonical: true, social: true, tech: true, sitemap: true, images: true, alt: true };

async function noisyJpeg(w: number, h: number) {
  const raw = Buffer.alloc(w * h * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 7919 + (i >> 5) * 31) % 256;
  return new Uint8Array(await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 100 }).toBuffer());
}

describe('zip güvenliği', () => {
  it('güvensiz yolları tanır', () => {
    expect(safePath('a/b.html')).toBe('a/b.html');
    expect(safePath('../etc/passwd')).toBeNull();
    expect(safePath('a/../../x')).toBeNull();
    expect(safePath('/abs')).toBeNull();
    expect(safePath('C:\\win')).toBeNull();
  });
  it('ortak üst klasörü kaldırır, Mac çöplerini atar', () => {
    const z = zipSync({ 'site/index.html': strToU8('<html>'), 'site/en/a.html': strToU8('x'), '__MACOSX/site/._index.html': strToU8('y') });
    expect([...readZip(z).keys()].sort()).toEqual(['en/a.html', 'index.html']);
  });
  it('zip bombası ve fazla dosya reddedilir', () => {
    const z = zipSync({ 'a.txt': new Uint8Array(2_000_000) });
    expect(() => readZip(z, { maxFiles: 10, maxTotalBytes: 1_000_000, maxZipBytes: 10_000_000 })).toThrow(ZipError);
    const many = zipSync(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${i}.txt`, strToU8('x')])));
    expect(() => readZip(many, { maxFiles: 10, maxTotalBytes: 1e9, maxZipBytes: 1e9 })).toThrow(expect.objectContaining({ code: 'too_many_files' }));
    expect(() => readZip(new Uint8Array([1, 2, 3]))).toThrow(expect.objectContaining({ code: 'bad_zip' }));
  });
});

describe('HTML düzenleme yardımcıları', () => {
  it('sadece hedef etiket değişir, girinti ve CRLF korunur', () => {
    const h = '<!DOCTYPE html>\r\n<html>\r\n<head>\r\n    <meta charset="utf-8">\r\n    <title>Alt</title>\r\n</head>\r\n<body><p>x</p></body>\r\n</html>';
    const a = setTitle(h, 'Neu & besser');
    expect(a).toContain('<title>Neu &amp; besser</title>');
    const b = upsertMeta(a, 'name', 'description', 'Text "mit" Zeichen');
    expect(b).toContain('\r\n    <meta name="description" content="Text &quot;mit&quot; Zeichen">\r\n</head>');
    expect(getMeta(b, 'name', 'description')).toBe('Text &quot;mit&quot; Zeichen'.replace(/&quot;/g, '&quot;'));
    expect(outsideHead(b)).toBe(outsideHead(h));
    expect(getTitle(b)).toBe('Neu & besser');
    expect(insertInHead('<html><body>kein head</body></html>', '<x>')).toBe('<html><body>kein head</body></html>');
  });
  it('başlık kısaltma ve kelime sınırı', () => {
    expect(shortenTitle('Business Travel Innsbruck 2025: So reisen Executives stressfrei | Diamond Limousine Innsbruck')).toBe('Business Travel Innsbruck 2025: So reisen Executives');
    expect(shortenTitle('Wien – Salzburg Transfer: Zug, Flug oder Chauffeur? Der große Vergleich 2025 | Diamond Limousine Innsbruck', 60, 'Diamond Limousine'))
      .toBe('Wien – Salzburg Transfer: Zug, Flug oder Chauffeur?');
    expect(cutAtWord('Tipps für Geschäftsreisende in Tirol: Zeit sparen und stressfrei reisen mit Chauffeur. Für Manager und Executives.', 100))
      .toBe('Tipps für Geschäftsreisende in Tirol: Zeit sparen und stressfrei reisen mit Chauffeur.');
    expect(shortenTitle('Preise | Chauffeur Service Innsbruck | Diamond Limousine')).toBe('Preise | Chauffeur Service Innsbruck | Diamond Limousine');
    expect(shortenTitle('Preise & Festpreise | Chauffeur Service Innsbruck | Diamond Limousine', 60, 'Diamond Limousine')).toBe('Preise & Festpreise | Diamond Limousine');
    expect(shortenTitle('Preise & Festpreise | Chauffeur Service Innsbruck | Diamond Limousine')).toBe('Preise & Festpreise | Chauffeur Service Innsbruck');
    expect(cutAtWord('eins zwei drei vier', 12)).toBe('eins zwei');
    expect(cutAtWord('Wien nach Salzburg: Wir vergleichen alle Reiseoptionen – Zug, Flugzeug und privater Chauffeur. Welche Option ist komfortabelste und günstigste für Geschäftsreisende?', 155))
      .toBe('Wien nach Salzburg: Wir vergleichen alle Reiseoptionen – Zug, Flugzeug und privater Chauffeur.');
    expect(cutAtWord('Fahrten mit Chauffeur und Limousine ab Innsbruck', 30)).toBe('Fahrten mit Chauffeur');
    expect(pageUrl('https://a.at/', 'en/index.html')).toBe('https://a.at/en/');
  });
});

describe('fixSite (deneme sitesi)', () => {
  let res: FixResult;
  const files = new Map<string, Uint8Array>();
  const body = (inner: string) => `<body>\r\n  <h1>Chauffeur Service Innsbruck</h1>\r\n  <p>Ihr Chauffeur in Innsbruck für Flughafentransfer, Business und VIP.<br>Pünktlich, diskret und zum fairen Festpreis.</p>\r\n${inner}\r\n</body>`;
  let bigInline = '';

  beforeAll(async () => {
    const jpg = await noisyJpeg(2600, 1400);
    bigInline = Buffer.from(await noisyJpeg(900, 600)).toString('base64');
    files.set('index.html', strToU8(`<!DOCTYPE html>\r\n<html>\r\n<head>\r\n  <meta charset="UTF-8">\r\n  <title>Diamond-limousin | Executive Chauffeur Innsbruck | Beste Limousinen in Tirol seit Jahren</title>\r\n  <link rel="stylesheet" href="style.css">\r\n</head>\r\n${body('  <img src="hero.jpg">\r\n  <img src="logo.png" alt="">\r\n  <a href="#">AGB</a> <a href="preis.html">Preise</a>')}\r\n</html>`));
    files.set('preis.html', strToU8(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Preise</title><meta name="description" content="Kurz"><link rel="canonical" href="https://www.andere-domain.at/de/preis.html"></head>${body(`<div style="background:url('data:image/jpeg;base64,${bigInline}')"></div><img src="data:image/jpeg;base64,${'A&amp;B'.repeat(800)}">`)}</html>`));
    files.set('en/index.html', strToU8(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Chauffeur Service Innsbruck | Beispiel Limousine</title><meta name="description" content="Your chauffeur in Innsbruck for airport transfers, business and VIP rides – punctual, discreet and at a fixed price."></head>${body('<img src="../hero.jpg" alt="Car">')}</html>`));
    files.set('intern.html', strToU8('<html><head><meta name="robots" content="noindex"><title>Intern</title></head><body><p>x</p></body></html>'));
    files.set('footer.html', strToU8('<footer>Teil</footer>'));
    files.set('footer-design.html', strToU8('<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"></head><body><footer>Nur Footer</footer></body></html>'));
    files.set('landing.html', strToU8('<!DOCTYPE html><html lang="de"><head><title>Versteckte Landingpage Innsbruck</title></head><body><h1>Landing</h1></body></html>'));
    files.set('latin1.html', new Uint8Array([...strToU8('<html><head><title>Gr'), 0xfc, ...strToU8('n</title></head><body></body></html>')]));
    files.set('hero.jpg', jpg);
    files.set('style.css', strToU8('body{color:red}'));
    files.set('robots.txt', strToU8('User-agent: *\nDisallow: /intern.html\nSitemap: https://www.andere-domain.at/sitemap.xml\n'));
    files.set('sitemap.xml', strToU8('<urlset><url><loc>https://www.example.at/de/index.html</loc></url></urlset>'));
    res = await fixSite(files, { ...opts, business: { name: 'Beispiel GmbH', phone: '+43 1', city: 'Innsbruck', country: 'AT' } }, {
      meta: async (pages) => new Map(pages.map((p) => [p.path, p.path === 'preis.html'
        ? { title: 'Preise & Festpreise für Chauffeur Service Innsbruck', description: 'Transparente Festpreise für Ihren Chauffeur in Innsbruck: Flughafentransfer, Stundentarif und Fernfahrten – jetzt Angebot anfordern.' }
        : { title: 'x'.repeat(90) }])), // ungültige KI-Antwort → Regel
      alts: async (imgs) => new Map(imgs.map((i) => [i.key, `Mercedes Limousine in Innsbruck (${i.src})`])),
    });
  }, 60000);

  const out = (p: string) => dec.decode(res.files.get(p)!);
  const kinds = (file: string) => res.changes.filter((c) => c.file === file).map((c) => c.kind).sort();

  it('TASARIM: <head> dışında sadece lang, alt ve gömülü görsel yolu değişir', () => {
    for (const p of ['index.html', 'preis.html', 'en/index.html']) {
      const before = outsideHead(dec.decode(files.get(p)!));
      let after = outsideHead(out(p));
      if (!/<html lang=/.test(before)) after = after.replace(/<html lang="de">/, '<html>');
      after = after.replace(/ alt="[^"]*"/g, (m) => (before.includes(m) ? m : ''));
      const normBefore = before.replace(/data:image\/jpeg;base64,[A-Za-z0-9+/=]{2000,}/g, 'IMG');
      after = after.replace(/(\.\.\/)?img\/seo-[0-9a-f]{12}\.jpg/g, 'IMG');
      expect(after, p).toBe(normBefore);
    }
    expect(out('index.html')).toContain('\r\n'); // satır sonları korunur
    expect(res.files.has('style.css')).toBe(false);
    expect(res.files.has('footer.html')).toBe(false);
  });

  it('başlık: AI geçersizse kural; geçerliyse AI', () => {
    expect(getTitle(out('index.html'))).toBe('Diamond-limousin | Executive Chauffeur Innsbruck');
    expect(res.changes.find((c) => c.file === 'index.html' && c.kind === 'title')?.source).toBe('rule');
    expect(getTitle(out('preis.html'))).toBe('Preise & Festpreise für Chauffeur Service Innsbruck');
    expect(res.changes.find((c) => c.file === 'preis.html' && c.kind === 'title')?.source).toBe('ai');
    // AI açıklama vermediyse sayfa metninden açıklama uydurulmaz, elle bakılacaklara yazılır
    expect(getMeta(out('index.html'), 'name', 'description')).toBeNull();
    expect(res.warnings.some((w) => w.file === 'index.html' && w.kind === 'description_manual')).toBe(true);
  });

  it('canonical: yanlış alan adı düzeltilir, hreflang eşleri eklenir', () => {
    expect(out('preis.html')).toContain('<link rel="canonical" href="https://www.example.at/preis.html">');
    expect(out('index.html')).toContain('<link rel="canonical" href="https://www.example.at/">');
    for (const p of ['index.html', 'en/index.html']) {
      expect(out(p)).toContain('hreflang="de" href="https://www.example.at/"');
      expect(out(p)).toContain('hreflang="en" href="https://www.example.at/en/"');
      expect(out(p)).toContain('hreflang="x-default"');
    }
  });

  it('teknik, sosyal ve firma verisi', () => {
    expect(out('index.html')).toMatch(/^<!DOCTYPE html>\r\n<html lang="de">/);
    expect(getMeta(out('index.html'), 'name', 'viewport')).toBe('width=device-width, initial-scale=1');
    expect(getMeta(out('preis.html'), 'name', 'viewport')).toBe('width=device-width'); // var olana dokunulmaz
    expect(getMeta(out('index.html'), 'property', 'og:image')).toBe('https://www.example.at/hero.jpg');
    expect(getMeta(out('landing.html'), 'property', 'og:image')).toBe('https://www.example.at/hero.jpg'); // görselsiz sayfa: ana sayfanınki
    expect(out('index.html')).toContain('"@type":"LocalBusiness","name":"Beispiel GmbH"');
  });

  it('görseller: büyük görsel küçülür, gömülü görsel dosyaya çıkar, bozuk olan raporlanır', async () => {
    const hero = res.files.get('hero.jpg')!;
    expect(hero.byteLength).toBeLessThan(files.get('hero.jpg')!.byteLength);
    expect((await sharp(hero).metadata()).width).toBe(1920);
    const extracted = [...res.files.keys()].find((k) => k.startsWith('img/seo-'))!;
    expect(out('preis.html')).toContain(`url('${extracted}')`);
    expect(out('preis.html')).not.toContain(bigInline.slice(0, 100));
    expect(res.warnings.some((w) => w.file === 'preis.html' && w.kind === 'inline_image_broken')).toBe(true);
    expect(out('preis.html')).toContain('A&amp;B'); // bozuk görsele dokunulmadı
  });

  it('ALT: sadece eksik olana eklenir; alt="" ve mevcut alt korunur', () => {
    expect(out('index.html')).toContain('<img src="hero.jpg" alt="Mercedes Limousine in Innsbruck (hero.jpg)">');
    expect(out('index.html')).toContain('<img src="logo.png" alt="">');
    expect(out('en/index.html')).toContain('alt="Car"');
  });

  it('sitemap ve robots', () => {
    const sm = out('sitemap.xml');
    expect(sm).toContain('<loc>https://www.example.at/</loc>');
    expect(sm).toContain('<loc>https://www.example.at/en/</loc>');
    expect(sm).toContain('<loc>https://www.example.at/preis.html</loc>');
    expect(sm).not.toContain('intern.html');
    expect(sm).not.toContain('footer.html');
    expect(sm).not.toContain('footer-design.html'); // başlıksız/H1'siz: sayfa değil
    expect(sm).not.toContain('landing.html'); // hiçbir yerden link yok
    expect(res.warnings.some((w) => w.file === 'landing.html' && w.kind === 'orphan_page')).toBe(true);
    expect(res.files.has('footer-design.html')).toBe(false);
    const rb = out('robots.txt');
    expect(rb).toContain('Disallow: /intern.html');
    expect(rb).toContain('Sitemap: https://www.example.at/sitemap.xml');
    expect(rb).not.toContain('andere-domain');
  });

  it('dokunulmayanlar ve uyarılar', () => {
    expect(res.files.has('latin1.html')).toBe(false);
    expect(res.warnings.some((w) => w.file === 'latin1.html' && w.kind === 'encoding')).toBe(true);
    expect(out('intern.html')).not.toContain('rel="canonical"'); // noindex sayfa: canonical eklenmez
    expect(res.warnings.some((w) => w.kind === 'placeholder_links' && w.file === 'index.html')).toBe(true);
    expect(kinds('en/index.html')).toEqual(expect.arrayContaining(['hreflang', 'canonical']));
  });

  it('ikinci çalıştırmada (düzeltilmiş site) neredeyse hiçbir şey değişmez', async () => {
    const merged = new Map(files);
    for (const [k, v] of res.files) merged.set(k, v);
    const again = await fixSite(merged, opts, {});
    const htmlChanges = again.changes.filter((c) => c.file.endsWith('.html'));
    expect(htmlChanges.filter((c) => !['description'].includes(c.kind))).toEqual([]);
    expect(again.files.has('sitemap.xml')).toBe(false);
    expect(again.files.has('robots.txt')).toBe(false);
  }, 60000);

  it('rapor kaçışlanır', () => {
    const html = buildReport({ ...res, changes: [{ file: '<x>.html', kind: 'title', before: '<script>', after: 'ok' }] }, 'tr', { siteName: 'S', baseUrl: 'https://a.at', createdAt: new Date() });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Değişiklik raporu');
  });
});
