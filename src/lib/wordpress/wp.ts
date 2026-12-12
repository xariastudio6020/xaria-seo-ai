/**
 * WordPress REST API istemcisi (Uygulama Şifresi ile).
 * - Bağlantı sadece HTTPS (WordPress uygulama şifreleri de HTTPS ister).
 * - Okuma ve yazma ayrı fonksiyonlarda; yazma fonksiyonları sadece kullanıcının onayladığı değişikliklerle çağrılır.
 * - SEO başlığı/açıklaması için sitede "XARIA SEO Connector" eklentisi gerekir (Yoast / Rank Math / kendi alanı).
 */
import { safeHttp, type HttpClient, HttpError } from '../net/safe-http';

export type WpCreds = { username: string; appPassword: string };
export type WpConn = { apiRoot: string; creds: WpCreds; http?: HttpClient; allowPrivate?: boolean };

export class WpError extends Error {
  constructor(public code: 'not_wordpress' | 'auth' | 'forbidden' | 'not_found' | 'https_required' | 'network' | 'blocked' | 'bad_response' | 'conflict', message?: string) { super(message ?? code); }
}

export type WpItem = {
  type: 'pages' | 'posts'; id: number; link: string; title: string; status: string; modified: string;
  seo: { title: string; description: string } | null;
};
export type WpMedia = { id: number; url: string; alt: string; title: string; postId: number | null };

const auth = (c: WpCreds) => `Basic ${Buffer.from(`${c.username}:${c.appPassword.replace(/\s+/g, '')}`).toString('base64')}`;
const strip = (s: unknown) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/&#8211;/g, '–').replace(/&#8217;/g, '’').replace(/&amp;/g, '&').replace(/&#038;/g, '&').replace(/&quot;/g, '"').replace(/&#8220;|&#8221;/g, '"').trim();

function join(root: string, path: string) {
  // ?rest_route= biçimi de desteklenir
  if (root.includes('rest_route=')) {
    const [p, q] = path.split('?');
    return `${root}${p}${q ? `&${q}` : ''}`;
  }
  return `${root.replace(/\/$/, '')}${path}`;
}

async function call(c: WpConn, path: string, o: { method?: 'GET' | 'POST'; body?: unknown } = {}) {
  const http = c.http ?? safeHttp;
  let res;
  try {
    res = await http(join(c.apiRoot, path), {
      method: o.method ?? 'GET', allowPrivate: c.allowPrivate,
      headers: { authorization: auth(c.creds), ...(o.body ? { 'content-type': 'application/json' } : {}) },
      body: o.body ? JSON.stringify(o.body) : undefined, timeoutMs: 45_000,
    });
  } catch (e) {
    if (e instanceof HttpError && e.code.startsWith('blocked')) throw new WpError('blocked');
    throw new WpError('network', e instanceof Error ? e.message : undefined);
  }
  if (res.status === 401) throw new WpError('auth');
  if (res.status === 403) throw new WpError('forbidden');
  if (res.status === 404) throw new WpError('not_found');
  if (res.status >= 400) throw new WpError('bad_response', `HTTP ${res.status}: ${res.text.slice(0, 200)}`);
  const j = res.json();
  if (j === null) throw new WpError('bad_response', 'not_json');
  return { json: j as unknown, headers: res.headers };
}

/** Sitenin REST API kökünü bulur (/wp-json/ veya ?rest_route=/). Giriş bilgisi gerektirmez. */
export async function discover(siteUrl: string, o: { http?: HttpClient; allowPrivate?: boolean } = {}): Promise<string> {
  const http = o.http ?? safeHttp;
  const u = new URL(siteUrl);
  if (u.protocol !== 'https:' && !o.allowPrivate) throw new WpError('https_required');
  const base = `${u.protocol}//${u.host}`;
  for (const root of [`${base}/wp-json`, `${base}/?rest_route=`]) {
    try {
      const r = await http(root.includes('rest_route') ? `${root}/` : `${root}/`, { allowPrivate: o.allowPrivate, timeoutMs: 20_000 });
      const j = r.json<{ namespaces?: string[] }>();
      if (r.status === 200 && j && Array.isArray(j.namespaces) && j.namespaces.includes('wp/v2')) {
        // Yönlendirme olduysa son adresi kök kabul et
        const final = new URL(r.url);
        return root.includes('rest_route') ? `${final.protocol}//${final.host}/?rest_route=` : `${final.protocol}//${final.host}${final.pathname.replace(/\/$/, '')}`;
      }
    } catch (e) {
      if (e instanceof HttpError && e.code.startsWith('blocked')) throw new WpError('blocked');
    }
  }
  throw new WpError('not_wordpress');
}

export async function verify(c: WpConn) {
  const { json } = await call(c, '/wp/v2/users/me?context=edit');
  const me = json as { id?: number; name?: string; capabilities?: Record<string, boolean>; roles?: string[] };
  const caps = me.capabilities ?? {};
  if (!caps.edit_posts && !caps.edit_pages) throw new WpError('forbidden');
  let connector: { version: string; seoPlugin: 'yoast' | 'rankmath' | 'none' } | null = null;
  try {
    const { json: st } = await call(c, '/xaria/v1/status');
    const s = st as { version?: string; seo_plugin?: string };
    connector = { version: String(s.version ?? ''), seoPlugin: s.seo_plugin === 'yoast' || s.seo_plugin === 'rankmath' ? s.seo_plugin : 'none' };
  } catch { /* eklenti yok */ }
  return {
    user: String(me.name ?? ''), roles: me.roles ?? [],
    canPublish: Boolean(caps.publish_posts), canEditPages: Boolean(caps.edit_pages), canUpload: Boolean(caps.upload_files), connector,
  };
}

/** Sayfa ve yazıları listeler (en fazla max). */
export async function listItems(c: WpConn, type: 'pages' | 'posts', max = 200): Promise<WpItem[]> {
  const out: WpItem[] = [];
  for (let page = 1; out.length < max && page <= 10; page++) {
    let res;
    try {
      res = await call(c, `/wp/v2/${type}?context=edit&per_page=100&page=${page}&status=publish&_fields=id,link,title,status,modified,xaria_seo`);
    } catch (e) {
      if (e instanceof WpError && (e.code === 'bad_response' || e.code === 'not_found') && page > 1) break; // sayfa sonu
      throw e;
    }
    const arr = Array.isArray(res.json) ? res.json : [];
    for (const it of arr as { id: number; link: string; title?: { raw?: string; rendered?: string }; status: string; modified: string; xaria_seo?: { title?: string; description?: string } | null }[]) {
      out.push({
        type, id: it.id, link: it.link, title: it.title?.raw ?? strip(it.title?.rendered), status: it.status, modified: it.modified,
        seo: it.xaria_seo ? { title: String(it.xaria_seo.title ?? ''), description: String(it.xaria_seo.description ?? '') } : null,
      });
    }
    const totalPages = Number(res.headers['x-wp-totalpages'] ?? 1);
    if (arr.length < 100 || page >= totalPages) break;
  }
  return out.slice(0, max);
}

export async function listMediaWithoutAlt(c: WpConn, max = 100): Promise<WpMedia[]> {
  const out: WpMedia[] = [];
  for (let page = 1; out.length < max && page <= 10; page++) {
    let res;
    try {
      res = await call(c, `/wp/v2/media?context=edit&media_type=image&per_page=100&page=${page}&_fields=id,source_url,alt_text,title,post`);
    } catch (e) {
      if (e instanceof WpError && (e.code === 'bad_response' || e.code === 'not_found') && page > 1) break;
      throw e;
    }
    const arr = Array.isArray(res.json) ? res.json : [];
    for (const m of arr as { id: number; source_url: string; alt_text?: string; title?: { raw?: string; rendered?: string }; post?: number | null }[]) {
      if (!String(m.alt_text ?? '').trim()) out.push({ id: m.id, url: m.source_url, alt: '', title: m.title?.raw ?? strip(m.title?.rendered), postId: m.post ?? null });
    }
    if (arr.length < 100 || page >= Number(res.headers['x-wp-totalpages'] ?? 1)) break;
  }
  return out.slice(0, max);
}

export type Field = 'seo_title' | 'seo_description' | 'alt_text';

/** Alanın sitedeki ŞU ANKİ değeri (uygulamadan hemen önce okunur, geri alma için saklanır). */
export async function readField(c: WpConn, target: { type: 'pages' | 'posts' | 'media'; id: number }, field: Field): Promise<string> {
  if (field === 'alt_text') {
    const { json } = await call(c, `/wp/v2/media/${target.id}?context=edit&_fields=id,alt_text`);
    return String((json as { alt_text?: string }).alt_text ?? '');
  }
  const { json } = await call(c, `/wp/v2/${target.type}/${target.id}?context=edit&_fields=id,xaria_seo`);
  const seo = (json as { xaria_seo?: { title?: string; description?: string } | null }).xaria_seo;
  if (!seo) throw new WpError('not_found', 'connector_missing');
  return String((field === 'seo_title' ? seo.title : seo.description) ?? '');
}

export async function writeField(c: WpConn, target: { type: 'pages' | 'posts' | 'media'; id: number }, field: Field, value: string) {
  if (field === 'alt_text') {
    await call(c, `/wp/v2/media/${target.id}`, { method: 'POST', body: { alt_text: value } });
  } else {
    await call(c, `/wp/v2/${target.type}/${target.id}`, { method: 'POST', body: { xaria_seo: field === 'seo_title' ? { title: value } : { description: value } } });
  }
  // Yazılanı geri oku: gerçekten kaydedildi mi?
  const now = await readField(c, target, field);
  if (now.trim() !== value.trim()) throw new WpError('conflict', 'value_not_saved');
}

/** Onaylanmış içeriği WordPress'e gönderir. Varsayılan: taslak. */
export async function createPost(c: WpConn, p: { title: string; html: string; slug?: string | null; status: 'draft' | 'publish'; seo?: { title?: string | null; description?: string | null } | null }) {
  const body: Record<string, unknown> = { title: p.title, content: p.html, status: p.status };
  if (p.slug) body.slug = p.slug;
  if (p.seo && (p.seo.title || p.seo.description)) body.xaria_seo = { ...(p.seo.title ? { title: p.seo.title } : {}), ...(p.seo.description ? { description: p.seo.description } : {}) };
  const { json } = await call(c, '/wp/v2/posts', { method: 'POST', body });
  const j = json as { id?: number; link?: string; status?: string };
  if (!j.id) throw new WpError('bad_response', 'no_id');
  return { id: j.id, link: String(j.link ?? ''), status: String(j.status ?? p.status) };
}
