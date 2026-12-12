/**
 * Aşama 5–6: WordPress (öneri → onay → uygula → geri al), FTP yükleme, PDF rapor, AI görünürlük,
 * Stripe abonelik, kilit (deneme bitti) ve yönetim paneli.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { and, eq, sql as dsql } from 'drizzle-orm';
import postgres from 'postgres';
import Stripe from 'stripe';
import * as schema from '../src/db/schema';
import { seedPlans } from '../src/db/seed';
import { ensureOrganizationForUser, getUserContext, isLocked, tenantRepo, type UserContext } from '../src/db/tenant';
import { opsRepo } from '../src/db/tenant-ops';
import { adminRepo, AdminError } from '../src/db/admin';
import { ruleProposals, type PageLive } from '../src/lib/wordpress/ops';
import { writeField, WpError } from '../src/lib/wordpress/wp';
import { analyzeAnswer, firstIndex } from '../src/lib/visibility/engines';
import { handleEvent, mapStatus, planForPrice } from '../src/lib/billing/stripe';
import { claimNextJob, enqueue, finishJob } from '../src/lib/jobs/queue';
import { runJob } from '../src/lib/jobs/handlers';
import { renderReportPdf } from '../src/lib/reports/pdf';
import type { ReportData } from '../src/lib/reports/data';
import { deployFiles, rollbackFiles, testTarget, DeployError, cleanRemoteDir } from '../src/lib/deploy/ftp';
import { PLUGIN_PHP } from '../src/lib/wordpress/plugin';
import { startFakeWp, type FakeWp } from './helpers/fake-wp';

/* ------------------------------------------------------------------ saf fonksiyonlar */

describe('WordPress önerileri (kurallar)', () => {
  const item = (id: number, seo: { title: string; description: string } | null) => ({ type: 'pages' as const, id, link: `https://x.at/${id}`, title: `Seite ${id}`, status: 'publish', modified: '', seo });
  const live = (id: number, title: string | null, description: string | null, seo = { title: '', description: '' } as { title: string; description: string } | null): PageLive =>
    ({ item: item(id, seo), title, description, h1: null, lang: 'de', excerpt: '' });

  it('AI yokken: uzun başlık kısaltılır, eksik açıklama uydurulmaz, eklenti yoksa öneri yok', () => {
    const p = ruleProposals([
      live(1, 'Limousinenservice Innsbruck – Flughafentransfer, Business und VIP Fahrten | Diamond', null),
      live(2, 'Kurzer Titel', 'x'.repeat(200).replace(/x{10}/g, 'wort wort ')),
      live(3, 'Sehr langer Titel ohne Plugin der sicher über sechzig Zeichen lang ist und bleibt', null, null),
    ], 'Diamond', null);
    expect(p.find((x) => x.targetId === '1' && x.field === 'seo_title')!.newValue.length).toBeLessThanOrEqual(60);
    expect(p.some((x) => x.targetId === '1' && x.field === 'seo_description')).toBe(false);
    expect(p.find((x) => x.targetId === '2' && x.field === 'seo_description')!.newValue.length).toBeLessThanOrEqual(155);
    expect(p.some((x) => x.targetId === '3')).toBe(false);
    expect(p.every((x) => x.source === 'rule')).toBe(true);
  });
  it('AI önerisi uygun uzunluktaysa kullanılır; uygunsuzsa kullanılmaz', () => {
    const ai = new Map([['1pages', { title: 'Limousine Innsbruck mit Chauffeur | Diamond', description: 'Zu kurz' }]]);
    const p = ruleProposals([live(1, 'Limousinenservice Innsbruck – Flughafentransfer, Business und VIP Fahrten | Diamond', null)], 'Diamond', ai);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ field: 'seo_title', source: 'ai', newValue: 'Limousine Innsbruck mit Chauffeur | Diamond' });
  });
});

describe('AI görünürlük analizi', () => {
  it('marka, sıra, rakipler ve kaynak', () => {
    const a = { text: 'Empfehlenswert sind Taxi Tirol, danach Diamond Limousine und auch Limo-Wien. DiamondBack ist eine Fahrradmarke.', sources: ['https://www.diamondlimousine.at/preise', 'https://x.at'], tokens: 1 };
    const r = analyzeAnswer(a, ['Diamond Limousine'], ['Taxi Tirol', 'Limo-Wien', 'Uber'], 'diamondlimousine.at');
    expect(r).toEqual({ mentioned: true, position: 2, competitorMentions: ['Taxi Tirol', 'Limo-Wien'], cited: true });
    expect(firstIndex('DiamondBack Räder', 'Diamond')).toBe(-1);
    expect(firstIndex('Gäste lieben Xaria Studio.', 'xaria studio')).toBeGreaterThan(0);
    expect(firstIndex('Şık İstanbul limuzin', 'istanbul')).toBeGreaterThan(0);
    expect(analyzeAnswer({ text: 'Keine Empfehlung.', sources: [], tokens: 0 }, ['Diamond'], [], 'd.at')).toMatchObject({ mentioned: false, position: null });
  });
});

describe('abonelik kuralları', () => {
  it('kilit: deneme bitince / iptalde kilitli, yönetici asla', () => {
    const now = new Date('2026-12-12T00:00:00Z');
    expect(isLocked(false, 'trialing', new Date('2026-12-20T00:00:00Z'), now)).toBe(false);
    expect(isLocked(false, 'trialing', new Date('2026-12-01T00:00:00Z'), now)).toBe(true);
    expect(isLocked(false, 'canceled', null, now)).toBe(true);
    expect(isLocked(false, 'past_due', null, now)).toBe(false);
    expect(isLocked(false, 'active', null, now)).toBe(false);
    expect(isLocked(true, 'canceled', null, now)).toBe(false);
  });
  it('Stripe fiyat → paket, durum eşlemesi', () => {
    const env = { STRIPE_PRICE_BASIC: 'price_b', STRIPE_PRICE_PRO: 'price_p', STRIPE_PRICE_BUSINESS: 'price_x' };
    expect(planForPrice('price_p', env)).toBe('pro');
    expect(planForPrice('price_unknown', env)).toBeNull();
    expect(mapStatus('unpaid')).toBe('past_due');
    expect(mapStatus('incomplete_expired')).toBe('canceled');
  });
  it('webhook imzası doğrulanır (yanlış imza reddedilir)', () => {
    const st = new Stripe('sk_test_x');
    const payload = JSON.stringify({ id: 'evt_1', object: 'event', type: 'ping', data: { object: {} } });
    const header = st.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test' });
    expect(st.webhooks.constructEvent(payload, header, 'whsec_test').id).toBe('evt_1');
    expect(() => st.webhooks.constructEvent(payload, header, 'whsec_baska')).toThrow();
  });
});

describe('PDF rapor', () => {
  it('Türkçe karakterlerle, veri olmayan bölümlerde "veri yok" yazarak PDF üretir', async () => {
    const d: ReportData = {
      site: { name: 'Diamond Limousine', url: 'https://www.diamondlimousine.at/', domain: 'diamondlimousine.at' }, period: '2026-11', generatedAt: '2026-12-01T08:00:00Z',
      seo: { score: 58, prevScore: 41, crawledAt: '2026-11-28T10:00:00Z', open: { critical: 1, high: 3, medium: 5 }, fixed: 12, newIssues: 2 },
      gsc: null, rankings: [{ keyword: 'limousine innsbruck', source: 'dataforseo', start: 9, end: 4, url: null }, { keyword: 'chauffeur tirol', source: 'gsc', start: undefined, end: 12.3, url: null }],
      content: { created: 2, approved: 1, published: 1, titles: [{ title: 'Flughafentransfer İnnsbruck – Größe & Komfort', status: 'published' }] },
      changes: { applied: 7, byField: { seo_title: 4, alt_text: 3 }, rolledBack: 0, deployed: 1 }, competitors: [], visibility: [],
      tasks: [{ title: 'x', priority: 1, n: 3, code: 'https_missing' }],
    };
    for (const lang of ['tr', 'de', 'en'] as const) {
      const pdf = await renderReportPdf(d, lang);
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.length).toBeGreaterThan(20_000); // gömülü yazı tipi ile
    }
  });
});

describe('XARIA SEO Connector eklentisi', () => {
  it('yetki kontrolü ve temizleme içerir', () => {
    expect(PLUGIN_PHP).toContain("current_user_can('edit_post', $post->ID)");
    expect(PLUGIN_PHP).toContain('sanitize_text_field');
    expect(PLUGIN_PHP).toContain("defined('ABSPATH')");
    expect(PLUGIN_PHP).toContain('esc_attr');
  });
});

/* ------------------------------------------------------------------ FTP (yerel FTP sunucusu ile) */

describe('FTP ile yükleme, yedek ve geri alma', () => {
  let root: string; let server: { close: () => Promise<unknown> | void }; let port: number;
  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'xftp-'));
    fs.mkdirSync(path.join(root, 'www', 'img'), { recursive: true });
    fs.writeFileSync(path.join(root, 'www', 'index.html'), 'ESKI INDEX');
    fs.writeFileSync(path.join(root, 'www', 'img', 'a.jpg'), 'ESKI RESIM');
    port = 21000 + Math.floor(Math.random() * 2000);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { FtpSrv } = require('ftp-srv');
    const srv = new FtpSrv({ url: `ftp://127.0.0.1:${port}`, pasv_url: '127.0.0.1', pasv_min: port + 1, pasv_max: port + 50, anonymous: false, log: { info() {}, debug() {}, trace() {}, warn() {}, error() {}, child() { return this; } } });
    srv.on('login', ({ username, password }: { username: string; password: string }, resolve: (o: { root: string }) => void, reject: (e: Error) => void) =>
      (username === 'u' && password === 'p' ? resolve({ root }) : reject(new Error('bad'))));
    await srv.listen();
    server = srv;
  }, 20000);
  afterAll(async () => { await server.close(); fs.rmSync(root, { recursive: true, force: true }); });

  const t = (o: Partial<Parameters<typeof testTarget>[0]> = {}) => ({ host: '127.0.0.1', port, user: 'u', password: 'p', secure: false, remoteDir: '/www', ...o });

  it('özel adres korumayı kapatmadan reddedilir; yanlış şifre ve "../" reddedilir', async () => {
    await expect(testTarget(t())).rejects.toMatchObject({ code: 'blocked' });
    await expect(testTarget(t({ password: 'x' }), true)).rejects.toMatchObject({ code: 'auth' });
    expect(() => cleanRemoteDir('/www/../../etc')).toThrow(DeployError);
  });
  it('index olmayan klasöre yüklemez', async () => {
    expect(await testTarget(t({ remoteDir: '/www/img' }), true)).toMatchObject({ hasIndex: false });
    const files = new Map([['index.html', new TextEncoder().encode('YENI')]]);
    await expect(deployFiles(t({ remoteDir: '/www/img' }), files, true)).rejects.toMatchObject({ code: 'not_site_root' });
  });
  it('önce yedek alır, yükler; geri alma eski hali getirir ve yeni dosyayı siler', async () => {
    expect(await testTarget(t(), true)).toMatchObject({ hasIndex: true });
    const files = new Map([
      ['index.html', new TextEncoder().encode('YENI INDEX')], ['img/a.jpg', new TextEncoder().encode('YENI RESIM')], ['sitemap.xml', new TextEncoder().encode('<urlset/>')],
    ]);
    const r = await deployFiles(t(), files, true);
    expect(r.uploaded).toBe(3);
    expect([...r.backup.keys()].sort()).toEqual(['img/a.jpg', 'index.html']);
    expect(r.created).toEqual(['sitemap.xml']);
    expect(fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8')).toBe('YENI INDEX');
    expect(fs.existsSync(path.join(root, 'www', 'sitemap.xml'))).toBe(true);
    const rb = await rollbackFiles(t(), r.backup, r.created, true);
    expect(rb).toEqual({ restored: 2, removed: 1 });
    expect(fs.readFileSync(path.join(root, 'www', 'index.html'), 'utf8')).toBe('ESKI INDEX');
    expect(fs.readFileSync(path.join(root, 'www', 'img', 'a.jpg'), 'utf8')).toBe('ESKI RESIM');
    expect(fs.existsSync(path.join(root, 'www', 'sitemap.xml'))).toBe(false);
  });
});

/* ------------------------------------------------------------------ veritabanı */

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const KEY = 'k'.repeat(40);

d('Aşama 5–6 – veritabanı', () => {
  const client = postgres(url ?? 'postgres://invalid', { max: 4, onnotice: () => {} });
  const db = drizzle(client, { schema });
  let admin: UserContext, a: UserContext, b: UserContext;
  let siteId: string;
  let wp: FakeWp;
  const wpOpts = () => ({ env: { ENCRYPTION_KEY: KEY }, allowPrivate: true, fetcher: { allowPrivate: true, timeoutMs: 4000 } });

  beforeAll(async () => {
    await db.execute(dsql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await migrate(db, { migrationsFolder: './drizzle' });
    await seedPlans(db);
    for (const u of [{ id: 'u0', name: 'XARIA', email: 'x@x.at' }, { id: 'ua', name: 'A', email: 'a@x.at' }, { id: 'ub', name: 'B', email: 'b@x.at' }]) {
      await db.insert(schema.user).values({ ...u, emailVerified: false });
      await ensureOrganizationForUser(db, u);
    }
    admin = (await getUserContext(db, 'u0'))!;
    a = (await getUserContext(db, 'ua'))!;
    b = (await getUserContext(db, 'ub'))!;
    wp = await startFakeWp();
    const [s] = await db.insert(schema.sites).values({ organizationId: a.organizationId, name: 'Diamond', url: `${wp.origin}/`, domain: 'diamond.at' }).returning();
    siteId = s.id;
    process.env.ENCRYPTION_KEY = KEY;
  }, 30000);
  afterAll(async () => { await wp.close(); await client.end(); });

  const runNext = async (o: Record<string, unknown> = {}) => {
    const j = await claimNextJob(db);
    expect(j).not.toBeNull();
    const r = await runJob(db, j!, o);
    await finishJob(db, j!.id, r);
    return r;
  };

  it('yeni müşteri PRO deneme ile başlar; yönetici değildir', () => {
    expect(a).toMatchObject({ planCode: 'pro', subscriptionStatus: 'trialing', locked: false, isPlatformAdmin: false });
    expect(admin.isPlatformAdmin).toBe(true);
  });

  it('WordPress: yanlış şifre reddedilir, doğru şifre şifreli kaydedilir', async () => {
    expect(await opsRepo(db, a).wp.connect(siteId, { username: 'editor', appPassword: 'yanlis-sifre' }, wpOpts())).toEqual({ error: 'auth' });
    expect(await opsRepo(db, a).wp.connect(siteId, { username: 'editor', appPassword: 'abcd efgh ijkl mnop' }, wpOpts())).toEqual({ ok: true });
    const [i] = await db.select().from(schema.integrations);
    expect(i.encryptedCredentials).not.toContain('abcd');
    const st = await opsRepo(db, a).wp.status(siteId);
    expect(st).toMatchObject({ user: 'Editor', connector: { version: '1.0.0', seoPlugin: 'yoast' } });
    expect(JSON.stringify(st)).not.toContain('abcd');
    // başka firma bu siteye bağlanamaz / göremez
    expect(await opsRepo(db, b).wp.connect(siteId, { username: 'editor', appPassword: 'abcd efgh ijkl mnop' }, wpOpts())).toEqual({ error: 'invalid' });
    expect(await opsRepo(db, b).wp.status(siteId)).toBeNull();
  });

  it('tarama önerileri üretir; sitede hiçbir şey değişmez', async () => {
    const before = JSON.stringify([...wp.seo.entries()]);
    const r = await runNext(wpOpts());
    expect(r).toMatchObject({ checked: 3, missingAlt: 1 });
    const props = await opsRepo(db, a).wp.proposals(siteId);
    // AI yok: uzun başlık (pages:11) kısaltılır, uzun olmayan açıklamalar uydurulmaz
    expect(props.map((p) => `${p.targetType}:${p.targetId}:${p.field}`)).toEqual(['pages:11:seo_title']);
    expect(wp.log.filter((l) => l.method === 'POST')).toEqual([]);
    expect(JSON.stringify([...wp.seo.entries()])).toBe(before);
    expect(await opsRepo(db, b).wp.proposals(siteId)).toEqual([]);
  });

  it('onaylanmayan uygulanmaz; onaylanan (düzenlenmiş haliyle) uygulanır, eski değer saklanır', async () => {
    const [p] = await opsRepo(db, a).wp.proposals(siteId);
    // başka firma onaylayamaz
    expect(await opsRepo(db, b).wp.approve(siteId, [{ id: p.id, value: 'Hack' }])).toEqual({ error: 'nothing' });
    // onaysız iş (approvedBy boş) hiçbir şey yazmaz
    await enqueue(db, { organizationId: a.organizationId, siteId, type: 'wp_apply', payload: { ids: [p.id] } });
    expect(await runNext(wpOpts())).toEqual({ applied: 0, failed: 0 });
    expect(wp.seo.get('pages:11')!.title).toContain('Salzburg und Wien');
    // onay
    expect(await opsRepo(db, a).wp.approve(siteId, [{ id: p.id, value: 'Preise Limousine Innsbruck | Diamond' }])).toMatchObject({ ok: true });
    expect(await runNext(wpOpts())).toEqual({ applied: 1, failed: 0 });
    expect(wp.seo.get('pages:11')!.title).toBe('Preise Limousine Innsbruck | Diamond');
    const [h] = await opsRepo(db, a).wp.history(siteId);
    expect(h).toMatchObject({ status: 'applied', newValue: 'Preise Limousine Innsbruck | Diamond', approvedBy: 'ua' });
    expect(h.oldValue).toContain('Salzburg und Wien');
  });

  it('sitede arada değiştiyse üzerine yazılmaz', async () => {
    await db.insert(schema.siteChanges).values({ organizationId: a.organizationId, siteId, provider: 'wordpress', targetType: 'posts', targetId: '20', field: 'seo_title', oldValue: 'Blog', newValue: 'Neuer Titel', source: 'rule', approvedBy: 'ua' });
    wp.seo.set('posts:20', { ...wp.seo.get('posts:20')!, title: 'Vom Kunden geändert' });
    const [c] = await db.select().from(schema.siteChanges).where(eq(schema.siteChanges.targetId, '20'));
    await enqueue(db, { organizationId: a.organizationId, siteId, type: 'wp_apply', payload: { ids: [c.id] } });
    expect(await runNext(wpOpts())).toEqual({ applied: 0, failed: 1 });
    expect(wp.seo.get('posts:20')!.title).toBe('Vom Kunden geändert');
  });

  it('geri alma eski değeri yazar; sonradan elle değiştirildiyse dokunmaz', async () => {
    const [h] = (await opsRepo(db, a).wp.history(siteId)).filter((x) => x.status === 'applied');
    expect(await opsRepo(db, a).wp.rollback(siteId, [h.id])).toEqual({ ok: true });
    expect(await runNext(wpOpts())).toEqual({ rolledBack: 1, failed: 0 });
    expect(wp.seo.get('pages:11')!.title).toContain('Salzburg und Wien');
    // tekrar uygula, sonra kullanıcı WordPress'te elle değiştirsin → geri alma reddedilir
    await db.update(schema.siteChanges).set({ status: 'applied', newValue: 'X1' }).where(eq(schema.siteChanges.id, h.id));
    wp.seo.set('pages:11', { ...wp.seo.get('pages:11')!, title: 'Elle yazıldı' });
    await opsRepo(db, a).wp.rollback(siteId, [h.id]);
    expect(await runNext(wpOpts())).toEqual({ rolledBack: 0, failed: 1 });
    expect(wp.seo.get('pages:11')!.title).toBe('Elle yazıldı');
  });

  it('yazılan değer geri okunarak doğrulanır', async () => {
    wp.connector = false;
    await expect(writeField({ apiRoot: `${wp.origin}/wp-json`, creds: { username: 'editor', appPassword: 'abcd efgh ijkl mnop' }, allowPrivate: true }, { type: 'pages', id: 11 }, 'seo_title', 'Y'))
      .rejects.toBeInstanceOf(WpError);
    wp.connector = true;
  });

  it('içerik: onaysız gönderilmez; onaylı içerik taslak olarak gider', async () => {
    const [c] = await db.insert(schema.contents).values({
      organizationId: a.organizationId, siteId, title: 'Flughafentransfer', language: 'de', bodyMarkdown: '## Ablauf\n\nText **fett**.', metaTitle: 'MT', metaDescription: 'MD',
      faq: [{ q: 'Wie?', a: 'So.' }],
    }).returning();
    expect(await opsRepo(db, a).wp.publish(c.id, 'draft', wpOpts())).toEqual({ error: 'approve_first' });
    await db.update(schema.contents).set({ status: 'approved' }).where(eq(schema.contents.id, c.id));
    expect(await opsRepo(db, b).wp.publish(c.id, 'draft', wpOpts())).toEqual({ error: 'invalid' });
    const r = await opsRepo(db, a).wp.publish(c.id, 'draft', wpOpts());
    expect(r).toMatchObject({ ok: true, status: 'draft' });
    const sent = wp.posts[0];
    expect(sent).toMatchObject({ title: 'Flughafentransfer', status: 'draft', xaria_seo: { title: 'MT', description: 'MD' } });
    expect(sent.content).toContain('<h2>Ablauf</h2>');
    expect(sent.content).toContain('<strong>fett</strong>');
    const [after] = await db.select().from(schema.contents).where(eq(schema.contents.id, c.id));
    expect(after.status).toBe('approved'); // taslak: yayınlanmış sayılmaz
    expect(after.externalStatus).toBe('draft');
  });

  it('aylık PDF rapor: oluşturulur, sadece kendi firması indirir', async () => {
    const [cr] = await db.insert(schema.crawls).values({ organizationId: a.organizationId, siteId, status: 'done', score: 61, finishedAt: new Date(Date.UTC(2026, 10, 20)) }).returning();
    expect(cr.id).toBeTruthy();
    expect(await opsRepo(db, a).reports.generate(siteId, '2026-11', 'de')).toEqual({ ok: true });
    const r = await runNext();
    expect(r).toMatchObject({ period: '2026-11' });
    const [rep] = await opsRepo(db, a).reports.list(siteId);
    expect(rep).toMatchObject({ period: '2026-11', language: 'de', status: 'done' });
    const pdf = await opsRepo(db, a).reports.pdf(rep.id);
    expect(Buffer.from(pdf!.pdf!).subarray(0, 5).toString()).toBe('%PDF-');
    expect(await opsRepo(db, b).reports.pdf(rep.id)).toBeNull();
    expect(await opsRepo(db, b).reports.generate(siteId, '2026-11', 'de')).toMatchObject({ error: expect.any(String) });
    const [row] = await db.select().from(schema.reports);
    expect((row.data as unknown as ReportData).seo!.score).toBe(61);
    expect((row.data as unknown as ReportData).gsc).toBeNull(); // veri yok → tahmin yok
  });

  it('AI görünürlük: paket kontrolü, sonuçlar ve izolasyon', async () => {
    // PRO denemede AI görünürlük yok
    expect(await opsRepo(db, a).vis.add(siteId, 'Bester Limousinenservice in Innsbruck?', ['Diamond'], [])).toEqual({ error: 'plan' });
    await db.update(schema.subscriptions).set({ planCode: 'business', status: 'active' }).where(eq(schema.subscriptions.organizationId, a.organizationId));
    a = (await getUserContext(db, 'ua'))!;
    expect(await opsRepo(db, a).vis.add(siteId, 'kurz', ['Diamond'], [])).toEqual({ error: 'invalid' });
    expect(await opsRepo(db, a).vis.add(siteId, 'Bester Limousinenservice in Innsbruck?', ['Diamond Limousine', 'diamond.at'], ['Taxi Tirol'])).toEqual({ ok: true });
    expect(await opsRepo(db, a).vis.run(siteId)).toEqual({ ok: true });
    const fake = async (u: string) => ({
      status: 200, ok: true, text: async () => '',
      json: async () => (u.includes('anthropic') || u.includes('/v1/messages')
        ? { content: [{ type: 'text', text: 'Ich empfehle Taxi Tirol oder Diamond Limousine.' }], usage: { input_tokens: 10, output_tokens: 20 } }
        : { choices: [{ message: { content: 'Keine Empfehlung möglich.' } }], citations: ['https://diamond.at/x'], usage: { prompt_tokens: 5, completion_tokens: 5 } }),
    });
    const r = await runNext({ env: { ANTHROPIC_API_KEY: 'k', PERPLEXITY_API_KEY: 'p' }, aiVisFetch: fake });
    expect(r).toMatchObject({ prompts: 1, engines: 2, ok: 2 });
    const res = await opsRepo(db, a).vis.results(siteId);
    const claude = res.find((x) => x.engine === 'claude')!;
    const ppx = res.find((x) => x.engine === 'perplexity')!;
    expect(claude).toMatchObject({ mentioned: true, position: 2, competitorMentions: ['Taxi Tirol'] });
    expect(ppx).toMatchObject({ mentioned: false, sources: ['https://diamond.at/x'] });
    expect(await opsRepo(db, b).vis.results(siteId)).toEqual([]);
    expect(await opsRepo(db, b).vis.prompts(siteId)).toEqual([]);
  });

  it('deneme bitince hesap kilitlenir: veriler durur, yeni iş başlatılamaz', async () => {
    await db.update(schema.subscriptions).set({ planCode: 'pro', status: 'trialing', currentPeriodEnd: new Date(Date.now() - 86_400_000) }).where(eq(schema.subscriptions.organizationId, a.organizationId));
    const locked = (await getUserContext(db, 'ua'))!;
    expect(locked.locked).toBe(true);
    expect(locked.limits.sites).toBe(0);
    expect(await tenantRepo(db, locked).crawls.start(siteId)).toEqual({ ok: false, error: 'locked' });
    expect(await opsRepo(db, locked).wp.scan(siteId)).toEqual({ error: 'locked' });
    expect(await opsRepo(db, locked).reports.generate(siteId, '2026-11', 'tr')).toEqual({ error: 'locked' });
    expect((await opsRepo(db, locked).reports.list(siteId)).length).toBe(1); // veriler görünür
  });

  it('Stripe olayı aboneliği açar; aynı olay iki kez işlenmez; yönetici hesabı etkilenmez', async () => {
    const env = { STRIPE_PRICE_BASIC: 'price_b', STRIPE_PRICE_PRO: 'price_p', STRIPE_PRICE_BUSINESS: 'price_x' };
    const sub = (org: string, status: Stripe.Subscription.Status, price = 'price_p') => ({
      id: 'sub_1', object: 'subscription', customer: 'cus_1', status, cancel_at_period_end: false, metadata: { orgId: org },
      items: { data: [{ price: { id: price }, current_period_end: Math.floor(Date.UTC(2027, 0, 12) / 1000) }] },
    }) as unknown as Stripe.Subscription;
    const ev = (id: string, type: string, obj: unknown) => ({ id, type, data: { object: obj } }) as unknown as Stripe.Event;
    const r = await handleEvent(db, ev('evt_1', 'checkout.session.completed', { mode: 'subscription', subscription: 'sub_1', client_reference_id: a.organizationId }), async () => sub(a.organizationId, 'active'), env);
    expect(r).toMatchObject({ ok: true, plan: 'pro', status: 'active' });
    const ctx = (await getUserContext(db, 'ua'))!;
    expect(ctx).toMatchObject({ planCode: 'pro', subscriptionStatus: 'active', locked: false });
    expect(await handleEvent(db, ev('evt_1', 'checkout.session.completed', {}), async () => sub(a.organizationId, 'active'), env)).toEqual({ skipped: true });
    // İptal
    await handleEvent(db, ev('evt_2', 'customer.subscription.deleted', sub(a.organizationId, 'canceled')), async () => sub(a.organizationId, 'canceled'), env);
    expect((await getUserContext(db, 'ua'))!.locked).toBe(true);
    // Yönetici organizasyonu Stripe'tan değiştirilemez
    expect(await handleEvent(db, ev('evt_3', 'customer.subscription.updated', sub(admin.organizationId, 'canceled')), async () => sub(admin.organizationId, 'canceled'), env)).toMatchObject({ ok: false, reason: 'platform_admin' });
    expect((await getUserContext(db, 'u0'))!.locked).toBe(false);
  });

  it('yönetim: sadece platform yöneticisi; elle paket ve gün ekleme', async () => {
    expect(() => adminRepo(db, a)).toThrow(AdminError);
    const repo = adminRepo(db, admin);
    await repo.setSubscription(a.organizationId, { planCode: 'business', status: 'active', addDays: 30 });
    const { orgs, stats } = await repo.overview();
    expect(orgs.length).toBe(3);
    expect(stats).toMatchObject({ customers: 2, active: 1, mrrCents: 14900 });
    await expect(repo.setSubscription(admin.organizationId, { planCode: 'basic', status: 'canceled', addDays: 0 })).rejects.toBeInstanceOf(AdminError);
    const [sub] = await db.select().from(schema.subscriptions).where(and(eq(schema.subscriptions.organizationId, a.organizationId)));
    expect(sub.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect((await repo.audit()).some((l) => l.action === 'admin.subscription_set')).toBe(true);
  });
});
