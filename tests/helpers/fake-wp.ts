/**
 * Bellekte çalışan sahte WordPress (REST API + sayfaların HTML'i). Uygulama şifresi: "abcd efgh ijkl mnop".
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export type FakeWp = {
  origin: string; close: () => Promise<void>;
  seo: Map<string, { title: string; description: string }>;
  alt: Map<number, string>;
  posts: { id: number; title: string; content: string; status: string; xaria_seo?: unknown }[];
  log: { method: string; path: string; body?: unknown }[];
  connector: boolean;
};

export async function startFakeWp(opts: { connector?: boolean } = {}): Promise<FakeWp> {
  const auth = `Basic ${Buffer.from('editor:abcdefghijklmnop').toString('base64')}`;
  let origin = '';
  const state: FakeWp = {
    origin: '', close: async () => {},
    connector: opts.connector ?? true,
    seo: new Map([
      ['pages:10', { title: '', description: '' }],
      ['pages:11', { title: 'Preise und Tarife für Limousinenservice in Innsbruck, Salzburg und Wien – Diamond', description: 'Kurz.' }],
      ['posts:20', { title: 'Blog', description: 'Ein ausreichend langer Beschreibungstext für den Blogartikel über Flughafentransfers in Tirol und ganz Österreich.' }],
    ]),
    alt: new Map([[30, ''], [31, 'Bereits vorhanden']]),
    posts: [], log: [],
  };
  const pages = [
    { id: 10, type: 'pages', slug: 'about', title: 'Über uns', html: () => `<html lang="de"><head><title>Über uns</title></head><body><h1>Über uns</h1><p>${'Wir fahren seit Jahren Gäste sicher und diskret durch Tirol. '.repeat(3)}</p></body></html>` },
    { id: 11, type: 'pages', slug: 'preise', title: 'Preise', html: () => `<html lang="de"><head><title>${state.seo.get('pages:11')!.title}</title><meta name="description" content="Kurz."></head><body><h1>Preise</h1></body></html>` },
    { id: 20, type: 'posts', slug: 'blog', title: 'Blog', html: () => `<html lang="de"><head><title>Blog</title><meta name="description" content="${state.seo.get('posts:20')!.description}"></head><body><h1>Blog</h1></body></html>` },
  ];
  const item = (p: (typeof pages)[number]) => ({
    id: p.id, link: `${origin}/${p.slug}/`, title: { raw: p.title, rendered: p.title }, status: 'publish', modified: '2026-12-01T10:00:00',
    ...(state.connector ? { xaria_seo: state.seo.get(`${p.type}:${p.id}`) } : {}),
  });

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const u = new URL(req.url ?? '/', origin);
      const json = (code: number, j: unknown, h: Record<string, string> = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(j)); };
      const page = pages.find((p) => u.pathname === `/${p.slug}/`);
      if (page) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(page.html()); return; }
      if (u.pathname === '/wp-json/' || u.pathname === '/wp-json') return json(200, { namespaces: ['oembed/1.0', 'wp/v2', ...(state.connector ? ['xaria/v1'] : [])] });
      if (!u.pathname.startsWith('/wp-json/')) { res.writeHead(404); res.end(); return; }
      if (req.headers.authorization !== auth) return json(401, { code: 'rest_not_logged_in' });
      const path = u.pathname.slice('/wp-json'.length);
      const parsed = body ? JSON.parse(body) : undefined;
      state.log.push({ method: req.method ?? 'GET', path, body: parsed });
      if (path === '/wp/v2/users/me') return json(200, { id: 2, name: 'Editor', roles: ['editor'], capabilities: { edit_posts: true, edit_pages: true, publish_posts: true, upload_files: true } });
      if (path === '/xaria/v1/status') return state.connector ? json(200, { version: '1.0.0', seo_plugin: 'yoast' }) : json(404, { code: 'rest_no_route' });
      if (path === '/wp/v2/pages' || path === '/wp/v2/posts') {
        if (req.method === 'POST') {
          const id = 100 + state.posts.length;
          state.posts.push({ id, ...parsed });
          return json(201, { id, link: `${origin}/?p=${id}`, status: parsed.status });
        }
        const type = path.endsWith('pages') ? 'pages' : 'posts';
        const list = pages.filter((p) => p.type === type).map(item);
        return json(200, Number(u.searchParams.get('page') ?? 1) > 1 ? [] : list, { 'x-wp-totalpages': '1' });
      }
      const m = /^\/wp\/v2\/(pages|posts|media)\/(\d+)$/.exec(path);
      if (m) {
        const [, type, idS] = m; const id = Number(idS);
        if (type === 'media') {
          if (!state.alt.has(id)) return json(404, {});
          if (req.method === 'POST') state.alt.set(id, String(parsed.alt_text));
          return json(200, { id, alt_text: state.alt.get(id) });
        }
        const key = `${type}:${id}`;
        if (!state.seo.has(key)) return json(404, {});
        if (req.method === 'POST' && parsed.xaria_seo && state.connector) state.seo.set(key, { ...state.seo.get(key)!, ...parsed.xaria_seo });
        return json(200, { id, ...(state.connector ? { xaria_seo: state.seo.get(key) } : {}) });
      }
      if (path === '/wp/v2/media') {
        return json(200, [...state.alt.entries()].map(([id, alt]) => ({ id, source_url: `${origin}/img/${id}.jpg`, alt_text: alt, title: { raw: `bild-${id}` }, post: 10 })), { 'x-wp-totalpages': '1' });
      }
      return json(404, { code: 'rest_no_route' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  state.origin = origin;
  state.close = () => new Promise((r) => server.close(() => r()));
  return state;
}
