import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import dns from 'node:dns';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { checkFetchUrl, createFetcher, BlockedUrlError } from '../src/lib/crawler/safe-fetch';
import { parseRobots, isAllowed } from '../src/lib/crawler/robots';
import { parseSitemap } from '../src/lib/crawler/sitemap';
import { parsePage } from '../src/lib/crawler/parse';
import { crawlSite } from '../src/lib/crawler/crawl';
import { analyze } from '../src/lib/analyzer/rules';
import { computeScore } from '../src/lib/analyzer/score';
import { startFixtureSite, type FixtureSite } from './helpers/fixture-site';

describe('checkFetchUrl (SSRF)', () => {
  it.each([
    ['ftp://x.at/', 'protocol'], ['file:///etc/passwd', 'protocol'], ['http://u:p@x.at/', 'credentials'],
    ['http://x.at:8080/', 'port'], ['http://127.0.0.1/', 'private_ip'], ['http://169.254.169.254/latest', 'private_ip'],
    ['http://[::1]/', 'private_ip'], ['http://10.1.2.3/', 'private_ip'], ['http://localhost/', 'local_host'], ['http://metadata.google.internal/', 'local_host'],
  ])('%s engellenir', (u, reason) => {
    expect(() => checkFetchUrl(u)).toThrow(BlockedUrlError);
    try { checkFetchUrl(u); } catch (e) { expect((e as BlockedUrlError).reason).toBe(reason); }
  });
  it('genel adres geçer', () => { expect(checkFetchUrl('https://www.diamondlimousine.at/x').hostname).toBe('www.diamondlimousine.at'); });
});

describe('safe fetch', () => {
  let server: http.Server; let origin: string;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/to-file') { res.writeHead(302, { location: 'file:///etc/passwd' }); return res.end(); }
      if (req.url === '/to-meta') { res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' }); return res.end(); }
      if (req.url === '/loop') { res.writeHead(302, { location: '/loop' }); return res.end(); }
      if (req.url === '/big') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('x'.repeat(500_000)); }
      if (req.url === '/slow') { setTimeout(() => { res.writeHead(200); res.end('ok'); }, 3000); return; }
      res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>ok</title>');
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

  it('varsayılan ayarda yerel sunucuya bağlanmaz', async () => {
    const f = createFetcher();
    const r = await f(`${origin}/`);
    expect(r.status).toBeNull();
    expect(r.error).toMatch(/^blocked:/);
    await f.close();
  });

  it('DNS özel IP döndürürse bağlantı kurulmaz (DNS rebinding)', async () => {
    const spy = vi.spyOn(dns, 'lookup').mockImplementation(((_h: string, _o: unknown, cb: (e: null, a: dns.LookupAddress[]) => void) => cb(null, [{ address: '127.0.0.1', family: 4 }])) as never);
    const f = createFetcher();
    const r = await f('http://kotu-site.example/');
    expect(r.status).toBeNull();
    expect(r.error).toBe('blocked:private_dns');
    spy.mockRestore();
    await f.close();
  });

  it('yönlendirmede de kontrol yapılır', async () => {
    const f = createFetcher({ allowPrivate: true });
    expect((await f(`${origin}/to-file`)).error).toBe('blocked:protocol');
    expect((await f(`${origin}/loop`)).error).toBe('too_many_redirects');
    await f.close();
    const strict = createFetcher();
    expect((await strict('http://169.254.169.254/')).error).toBe('blocked:private_ip');
    await strict.close();
  });

  it('boyut ve süre sınırı uygulanır', async () => {
    const f = createFetcher({ allowPrivate: true, timeoutMs: 1000 });
    const big = await f(`${origin}/big`, { maxBytes: 100_000 });
    expect(big.truncated).toBe(true);
    expect(big.body!.length).toBeLessThanOrEqual(100_000);
    expect((await f(`${origin}/slow`)).error).toBe('timeout');
    await f.close();
  });
});

describe('robots & sitemap & parse', () => {
  it('robots kurallarını okur', () => {
    const r = parseRobots('User-agent: *\nDisallow: /admin\nAllow: /admin/public\nDisallow: /*.pdf$\nCrawl-delay: 2\nSitemap: https://x.at/sitemap.xml');
    expect(isAllowed(r, '/')).toBe(true);
    expect(isAllowed(r, '/admin/x')).toBe(false);
    expect(isAllowed(r, '/admin/public/a')).toBe(true);
    expect(isAllowed(r, '/a/b.pdf')).toBe(false);
    expect(r.crawlDelay).toBe(2);
    expect(r.sitemaps).toEqual(['https://x.at/sitemap.xml']);
    expect(parseRobots('User-agent: *\nDisallow: /').blocksAll).toBe(true);
    expect(parseRobots('User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nAllow: /').blocksAll).toBe(false);
  });
  it('sitemap ve sitemap index okur', () => {
    expect(parseSitemap('<urlset><url><loc> https://a.at/ </loc></url></urlset>')).toEqual({ kind: 'urlset', urls: ['https://a.at/'] });
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://a.at/s1.xml</loc></sitemap></sitemapindex>')).toEqual({ kind: 'index', sitemaps: ['https://a.at/s1.xml'] });
    expect(parseSitemap('<html>404</html>').kind).toBe('invalid');
  });
  it('sayfa bilgilerini çıkarır', () => {
    const p = parsePage(`<html lang="de"><head><title> Hallo  Welt </title><META NAME="Description" content="Text"><link rel="canonical" href="/a">
      <script type="application/ld+json">{"@type":"LocalBusiness"}</script><style>.h{background:url('/hero.jpg')}</style></head>
      <body><h1>A</h1><h2>B</h2><img src="x.jpg"><img src="y.jpg" alt=""><a href="/b#top">b</a><a href="https://ext.at">e</a><a href="#">x</a><script>var a="nicht zählen"</script>eins zwei drei</body></html>`, 'https://site.at/dir/page');
    expect(p.title).toBe('Hallo Welt');
    expect(p.metaDescription).toBe('Text');
    expect(p.canonical).toBe('https://site.at/a');
    expect(p.structuredData).toEqual(['LocalBusiness']);
    expect(p.images.map((i) => i.alt)).toEqual([null, '']);
    expect(p.cssImages).toEqual(['https://site.at/hero.jpg']);
    expect(p.links).toEqual([{ href: 'https://site.at/b', internal: true, nofollow: false }, { href: 'https://ext.at/', internal: false, nofollow: false }]);
    expect(p.placeholderLinks).toBe(1);
    expect(p.wordCount).toBe(8);
  });
});

describe('uçtan uca tarama (deneme sitesi)', () => {
  let site: FixtureSite;
  let codes: Map<string, { pageUrl: string | null; data: unknown; severity: string }[]>;
  let score: number;
  let crawl: Awaited<ReturnType<typeof crawlSite>>;

  beforeAll(async () => {
    site = await startFixtureSite();
    const f = createFetcher({ allowPrivate: true, timeoutMs: 5000 });
    crawl = await crawlSite(`${site.origin}/`, f, { maxPages: 20 });
    await f.close();
    const findings = analyze(crawl, { status: 'not_configured' });
    score = computeScore(findings);
    codes = new Map();
    for (const x of findings) codes.set(x.code, [...(codes.get(x.code) ?? []), x]);
  }, 30000);
  afterAll(() => site.close());

  const at = (code: string) => (codes.get(code) ?? []).map((x) => x.pageUrl?.replace(site.origin, '') ?? null);

  it('sayfaları tarar, robots ile yasaklananı atlar', () => {
    const urls = crawl.pages.map((p) => p.url.replace(site.origin, ''));
    expect(urls).toContain('/');
    expect(urls).toContain('/leistungen.html');
    expect(urls).not.toContain('/geheim.html');
    expect(crawl.disallowedByRobots.map((u) => u.replace(site.origin, ''))).toEqual(['/geheim.html']);
  });

  it('beklenen hataları bulur', () => {
    expect(at('https_missing')).toEqual([null]);
    expect(at('sitemap_other_host')).toEqual([null]);
    expect(at('broken_internal')).toEqual(['/']);
    expect(at('placeholder_link')).toEqual(['/']);
    expect(at('img_alt_missing')).toEqual(['/']);
    expect(at('img_large')).toEqual(['/']);
    expect(at('title_missing')).toEqual(['/kontakt.html']);
    expect(at('title_short')).toEqual(['/leistungen.html']);
    expect(at('h1_multiple')).toEqual(['/leistungen.html']);
    expect(at('h1_missing')).toEqual(['/kontakt.html']);
    expect(at('desc_short')).toEqual(['/kontakt.html']);
    expect(at('desc_duplicate').sort()).toEqual(['/', '/leistungen.html']);
    expect(at('viewport_missing')).toEqual(['/kontakt.html']);
    expect(at('lang_missing')).toEqual(['/kontakt.html']);
    expect(at('inline_images')).toEqual(['/kontakt.html']);
    expect(at('thin_content')).toEqual(['/leistungen.html']);
    expect(at('noindex').sort()).toEqual(['/noindex.html', '/projekt.html?id=a']);
    expect(at('structured_data_missing')).toEqual(['/']);
    expect(at('http_error')).toContain('/nope.html');
  });

  it('sitemap’teki hatalı adresleri bulur', () => {
    const sb = codes.get('sitemap_bad_urls')?.[0]?.data as { urls: string[] };
    expect(sb.urls.map((u) => u.replace(site.origin, ''))).toEqual(['/fehlt.html']);
  });

  it('doğru sayfalarda yanlış alarm vermez', () => {
    expect(at('title_missing')).not.toContain('/');
    expect(at('canonical_problem')).toEqual([]);
    expect(at('broken_external')).toEqual([]);
    expect(at('robots_missing')).toEqual([]);
    expect(at('perf_low')).toEqual([]); // ölçüm yoksa hız hatası uydurulmaz
    // noindex sayfada sayfa içi kontroller yapılmaz; yasal sayfa "içerik az" sayılmaz
    for (const c of ['h1_missing', 'desc_missing', 'thin_content', 'og_missing', 'canonical_missing', 'title_short']) {
      expect(at(c)).not.toContain('/projekt.html?id=a');
    }
    expect(at('thin_content')).not.toContain('/datenschutz.html');
  });

  it('puan 0–100 arası ve hatalar puanı düşürür', () => {
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(70);
  });
});
