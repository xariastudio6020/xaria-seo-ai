/**
 * Bilinen SEO hatalarına sahip küçük bir deneme sitesi (bellekte, yerel HTTP sunucusu).
 * Tarayıcı ve kurallar bu sitede beklenen hataları bulmalı.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export type FixtureSite = { origin: string; close: () => Promise<void>; set: (path: string, body: string, type?: string, status?: number) => void };

const page = (o: { title?: string; desc?: string; h1?: string[]; body?: string; head?: string; lang?: boolean; viewport?: boolean; canonical?: string }) => `<!DOCTYPE html>
<html${o.lang === false ? '' : ' lang="de"'}><head><meta charset="utf-8">
${o.viewport === false ? '' : '<meta name="viewport" content="width=device-width, initial-scale=1">'}
${o.title !== undefined ? `<title>${o.title}</title>` : ''}
${o.desc ? `<meta name="description" content="${o.desc}">` : ''}
${o.canonical ? `<link rel="canonical" href="${o.canonical}">` : ''}
${o.head ?? ''}
</head><body>${(o.h1 ?? []).map((h) => `<h1>${h}</h1>`).join('')}${o.body ?? ''}</body></html>`;

const words = (n: number) => Array.from({ length: n }, (_, i) => `Wort${i}`).join(' ');

export async function startFixtureSite(): Promise<FixtureSite> {
  const routes = new Map<string, { body: string | Buffer; type: string; status: number }>();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const r = routes.get(url.pathname);
    if (url.pathname === '/old.html') { res.writeHead(301, { location: '/leistungen.html' }); res.end(); return; }
    if (!r) { res.writeHead(404, { 'content-type': 'text/html' }); res.end('<h1>404</h1>'); return; }
    res.writeHead(r.status, { 'content-type': r.type, 'content-length': Buffer.byteLength(r.body) });
    res.end(req.method === 'HEAD' ? undefined : r.body);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const set: FixtureSite['set'] = (path, body, type = 'text/html; charset=utf-8', status = 200) => routes.set(path, { body, type, status });

  const desc = 'Chauffeur Service in Innsbruck mit Flughafentransfer, Festpreis und Meet & Greet – jetzt online buchen und entspannt ankommen.';
  set('/', page({
    title: 'Chauffeur Service Innsbruck | Beispiel Limousine', desc, h1: ['Chauffeur auf höchstem Niveau'], canonical: `${origin}/`,
    head: '<meta property="og:title" content="x"><meta property="og:image" content="x.jpg">',
    body: `<p>${words(400)}</p>
      <img src="/big.jpg" alt="Mercedes S-Klasse">
      <img src="/small.jpg">
      <a href="/leistungen.html">Leistungen</a> <a href="/kontakt.html">Kontakt</a> <a href="/nope.html">Kaputt</a>
      <a href="/geheim.html">Geheim</a> <a href="/old.html">Alt</a> <a href="/noindex.html">Intern</a> <a href="/projekt.html?id=a">Projekt</a> <a href="/datenschutz.html">Datenschutz</a> <a href="#">AGB</a>
      <a href="mailto:a@b.at">Mail</a> <a href="tel:+43123">Tel</a>`,
  }));
  set('/leistungen.html', page({ title: 'Leistungen', desc, h1: ['Leistungen', 'Noch eine H1'], body: `<p>${words(120)}</p><a href="/">Start</a>` }));
  set('/kontakt.html', page({ desc: 'Kurz', h1: [], lang: false, viewport: false, body: `<p>${words(300)}</p><div style="background:url('data:image/jpeg;base64,${'A'.repeat(200_000)}')"></div>` }));
  set('/noindex.html', page({ title: 'Intern – nicht indexieren bitte danke', desc: 'Interne Seite, nicht für Google gedacht, aber trotzdem mit einer passenden Beschreibung versehen.', h1: ['Intern'], head: '<meta name="robots" content="noindex,follow">', body: `<p>${words(300)}</p>` }));
  // noindex + JS ile dolan detay sayfası: H1/açıklama/içerik yok ama Google'a girmediği için hata sayılmamalı
  set('/projekt.html', page({ title: 'Projekt', head: '<meta name="robots" content="noindex, follow">', body: '<div id="app"></div>' }));
  // Yasal sayfa: doğası gereği kısa, "içerik az" sayılmamalı
  set('/datenschutz.html', page({ title: 'Datenschutzerklärung – Beispiel Limousine', desc: 'Datenschutzerklärung der Beispiel Limousine: welche Daten diese Website verarbeitet und welche Rechte Sie haben.', h1: ['Datenschutz'], canonical: `${origin}/datenschutz.html`, head: '<meta property="og:title" content="x"><meta property="og:image" content="x.jpg">', body: `<p>${words(80)}</p>` }));
  set('/geheim.html', page({ title: 'Geheim', h1: ['x'] }));
  set('/robots.txt', `User-agent: *\nDisallow: /geheim.html\nSitemap: https://andere-domain.example/sitemap.xml\n`, 'text/plain');
  set('/sitemap.xml', `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    <url><loc>${origin}/</loc></url><url><loc>${origin}/leistungen.html</loc></url><url><loc>${origin}/fehlt.html</loc></url><url><loc>${origin}/noindex.html</loc></url>
  </urlset>`, 'application/xml');
  set('/big.jpg', Buffer.alloc(2_500_000, 1) as unknown as string, 'image/jpeg');
  set('/small.jpg', Buffer.alloc(20_000, 1) as unknown as string, 'image/jpeg');

  return { origin, set, close: () => new Promise<void>((ok) => server.close(() => ok())) };
}
