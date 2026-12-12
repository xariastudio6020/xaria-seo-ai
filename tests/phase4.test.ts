/**
 * Aşama 4: Search Console, sıralama takibi, rakip analizi.
 * Saf fonksiyonlar her zaman; veritabanı testleri TEST_DATABASE_URL varsa çalışır.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { and, eq, sql as dsql } from 'drizzle-orm';
import postgres from 'postgres';
import * as schema from '../src/db/schema';
import { seedPlans } from '../src/db/seed';
import { ensureOrganizationForUser, getUserContext, type UserContext } from '../src/db/tenant';
import { comparePeriods, growthRepo, totals } from '../src/db/tenant-growth';
import { authUrl, matchProperty, parseRows, pkcePair, GSC_SCOPE } from '../src/lib/google/gsc';
import { newState, readState } from '../src/lib/google/state';
import { findRank, keywordGap, parseRanked } from '../src/lib/keywords/serp';
import { insights } from '../src/lib/competitors/insights';
import type { Snapshot } from '../src/lib/competitors/snapshot';
import { encryptJson } from '../src/lib/crypto';
import { claimNextJob, enqueue, failJob, finishJob } from '../src/lib/jobs/queue';
import { JobError, runJob, scheduleDue } from '../src/lib/jobs/handlers';
import { startFixtureSite, type FixtureSite } from './helpers/fixture-site';

/* ------------------------------------------------------------------ saf fonksiyonlar */

describe('Search Console yardımcıları', () => {
  const props = [
    { siteUrl: 'https://www.diamondlimousine.at/', permissionLevel: 'siteOwner' },
    { siteUrl: 'sc-domain:xariastudio.com', permissionLevel: 'siteFullUser' },
    { siteUrl: 'https://other.at/', permissionLevel: 'siteOwner' },
  ];
  it('doğru mülkü seçer; başka sitenin mülkünü asla seçmez', () => {
    expect(matchProperty(props, 'https://www.diamondlimousine.at/')).toBe('https://www.diamondlimousine.at/');
    expect(matchProperty(props, 'https://diamondlimousine.at/')).toBe('https://www.diamondlimousine.at/');
    expect(matchProperty(props, 'https://seo.xariastudio.com/')).toBe('sc-domain:xariastudio.com');
    expect(matchProperty(props, 'https://xariastudio.com/')).toBe('sc-domain:xariastudio.com');
    expect(matchProperty(props, 'https://notxariastudio.com/')).toBeNull();
    expect(matchProperty(props, 'https://diamond-limousine.at/')).toBeNull();
  });
  it('yetkisiz (doğrulanmamış) mülk listeye girmez – parseRows bozuk satırları atlar', () => {
    const rows = parseRows({ rows: [{ keys: ['a'], clicks: 3, impressions: 10, ctr: 0.3, position: 2.5 }, { keys: [] }, { clicks: 1 }] });
    expect(rows).toEqual([{ key: 'a', clicks: 3, impressions: 10, ctr: 0.3, position: 2.5 }]);
  });
  it('yetki adresi sadece okuma izni ve PKCE içerir, secret içermez', () => {
    const { challenge } = pkcePair();
    const u = new URL(authUrl('st8', challenge, { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'TOPSECRET', APP_URL: 'http://localhost:3000' }));
    expect(u.searchParams.get('scope')).toBe(GSC_SCOPE);
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/google/callback');
    expect(u.toString()).not.toContain('TOPSECRET');
  });
  it('state çerezi: imza, süre ve nonce kontrol edilir', () => {
    const secret = 'x'.repeat(40);
    const { state, cookie } = newState({ v: 'ver', uid: 'u1', org: 'o1', site: 's1' }, secret, 1000);
    expect(readState(cookie, state.n, secret, 2000)?.uid).toBe('u1');
    expect(readState(cookie, 'baska', secret, 2000)).toBeNull();
    expect(readState(cookie, state.n, 'y'.repeat(40), 2000)).toBeNull();
    expect(readState(cookie, state.n, secret, 1000 + 11 * 60_000)).toBeNull();
    const [data, sig] = cookie.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(data, 'base64url').toString()), uid: 'evil' })).toString('base64url');
    expect(readState(`${forged}.${sig}`, state.n, secret, 2000)).toBeNull();
  });
  it('dönem karşılaştırması: pozisyon gösterim ağırlıklı', () => {
    expect(totals([{ clicks: 1, impressions: 100, position: 2 }, { clicks: 1, impressions: 300, position: 10 }]).position).toBe(8);
    const days = Array.from({ length: 60 }, (_, i) => ({ key: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), clicks: i < 32 ? 1 : 2, impressions: 10, position: 5 }));
    const p = comparePeriods(days)!;
    expect(p.current.days).toBe(28);
    expect(p.current.clicks).toBe(56);
    expect(p.previous!.clicks).toBe(28 + 0); // önceki 28 günün hepsi 1 tıklama
    expect(comparePeriods([])).toBeNull();
  });
});

describe('sıralama ve rakip yardımcıları', () => {
  it('SERP: sadece organik sonuçlarda, www farkı olmadan bulur', () => {
    const result = { items: [
      { type: 'paid', domain: 'www.diamondlimousine.at', rank_group: 1 },
      { type: 'organic', domain: 'taxi.at', rank_group: 1, url: 'https://taxi.at/' },
      { type: 'organic', domain: 'diamondlimousine.at', rank_group: 2, url: 'https://diamondlimousine.at/preis.html' },
    ] };
    expect(findRank(result, 'www.diamondlimousine.at')).toEqual({ position: 2, url: 'https://diamondlimousine.at/preis.html' });
    expect(findRank(result, 'xariastudio.com')).toEqual({ position: null, url: null });
    expect(findRank(null, 'a.at')).toEqual({ position: null, url: null });
  });
  it('kelime karşılaştırması', () => {
    const own = parseRanked({ total_count: 2, items: [
      { keyword_data: { keyword: 'Limousine Wien', keyword_info: { search_volume: 500 } }, ranked_serp_element: { serp_item: { rank_group: 8, url: 'u' } } },
      { keyword_data: { keyword: 'chauffeur innsbruck', keyword_info: { search_volume: 90 } }, ranked_serp_element: { serp_item: { rank_group: 3 } } },
      { keyword_data: { keyword: 'bozuk' }, ranked_serp_element: {} },
    ] });
    expect(own.items.length).toBe(2);
    const them = parseRanked({ items: [
      { keyword_data: { keyword: 'limousine wien', keyword_info: { search_volume: 500 } }, ranked_serp_element: { serp_item: { rank_group: 2 } } },
      { keyword_data: { keyword: 'flughafentransfer wien', keyword_info: { search_volume: 900 } }, ranked_serp_element: { serp_item: { rank_group: 4, url: 'https://r.at/f' } } },
    ] }).items;
    const g = keywordGap(own.items, them);
    expect(g.shared).toEqual([{ keyword: 'limousine wien', searchVolume: 500, own: 8, them: 2 }]);
    expect(g.missing.map((m) => m.keyword)).toEqual(['flughafentransfer wien']);
    expect(g.onlyOwn).toBe(1);
  });
  it('fırsatlar sadece belirgin farklarda üretilir', () => {
    const base: Snapshot = {
      score: 60, pagesCrawled: 10, htmlPages: 10, pageLimitReached: false, sitemapUrls: 10, https: 'ok', avgWords: 400, medianWords: 400, thinPages: 1,
      blogPages: 1, languages: ['de'], hreflang: false, schemaTypes: ['Organization'], pagesWithSchema: 1, imagesNoAltPct: 0, avgTtfbMs: 200, home: null,
      severities: { critical: 0, high: 0, medium: 0, low: 0, info: 0 }, pagespeed: { performance: 50, lcpMs: 3000 },
    };
    expect(insights(base, [{ domain: 'same.at', snap: { ...base } }])).toEqual([]);
    const k = insights(base, [{ domain: 'r.at', snap: { ...base, score: 80, blogPages: 12, avgWords: 900, schemaTypes: ['Organization', 'LocalBusiness', 'FAQPage'], hreflang: true, pagespeed: { performance: 90, lcpMs: 1 } } }]).map((i) => i.kind);
    expect(k).toEqual(['score', 'blog', 'words', 'schema', 'speed', 'hreflang']);
  });
});

/* ------------------------------------------------------------------ veritabanı */

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const KEY = 'k'.repeat(40);

type Call = { url: string; body?: string; auth?: string };

/** Sahte Google: token, mülkler, Search Analytics, sitemaps */
function fakeGoogle(opts: { revoked?: boolean } = {}) {
  const calls: Call[] = [];
  const res = (status: number, body: unknown) => ({ status, ok: status < 400, json: async () => body, text: async () => JSON.stringify(body) });
  const f = async (u: string, init?: { body?: string; headers?: Record<string, string> }) => {
    calls.push({ url: u, body: init?.body, auth: init?.headers?.authorization });
    if (u.endsWith('/token')) return opts.revoked ? res(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }) : res(200, { access_token: 'AT', expires_in: 3600 });
    if (u.endsWith('/sitemaps')) return res(200, { sitemap: [{ path: 'https://fx.at/sitemap.xml', lastDownloaded: '2026-12-01T10:00:00Z', errors: 0, warnings: 0, contents: [{ submitted: 23 }] }] });
    if (u.includes('/searchAnalytics/query')) {
      const b = JSON.parse(init!.body!);
      if (b.dimensions[0] === 'date') {
        const rows = Array.from({ length: 60 }, (_, i) => ({ keys: [new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10)], clicks: 3, impressions: 40, ctr: 0.075, position: 9.5 }));
        return res(200, { rows });
      }
      if (b.dimensions[0] === 'page') return res(200, { rows: [{ keys: ['https://fx.at/preis.html'], clicks: 50, impressions: 900, ctr: 0.055, position: 6.2 }] });
      const isWeek = b.startDate > new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
      return res(200, { rows: [
        { keys: ['limousine innsbruck'], clicks: isWeek ? 7 : 30, impressions: isWeek ? 120 : 500, ctr: 0.06, position: isWeek ? 4.26 : 5.1 },
        { keys: ['chauffeur tirol'], clicks: 2, impressions: 80, ctr: 0.025, position: 12.4 },
      ] });
    }
    return res(404, { error: { message: 'not found' } });
  };
  return { f, calls };
}

/** Sahte DataForSEO SERP */
function fakeDfs(positions: Record<string, number | null>, status = 20000) {
  let n = 0;
  const f = async (_u: string, init: { body: string }) => {
    n++;
    const task = JSON.parse(init.body)[0];
    const pos = positions[task.keyword];
    const items = [{ type: 'organic', domain: 'rakip.at', rank_group: 1, url: 'https://rakip.at/' }];
    if (pos) items.push({ type: 'organic', domain: 'www.fx.at', rank_group: pos, url: 'https://www.fx.at/landing' });
    return { status: 200, ok: true, json: async () => ({ tasks: [{ status_code: status, status_message: status === 20000 ? 'Ok.' : 'Payment Required.', cost: 0.002, result: [{ items }] }] }) };
  };
  return { f, count: () => n };
}

d('Aşama 4 – veritabanı', () => {
  const client = postgres(url ?? 'postgres://invalid', { max: 4, onnotice: () => {} });
  const db = drizzle(client, { schema });
  let a: UserContext, b: UserContext;
  let siteId: string;
  let fixture: FixtureSite;

  beforeAll(async () => {
    await db.execute(dsql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await migrate(db, { migrationsFolder: './drizzle' });
    await seedPlans(db);
    for (const u of [{ id: 'ua', name: 'A', email: 'a@x.at' }, { id: 'ub', name: 'B', email: 'b@x.at' }]) {
      await db.insert(schema.user).values({ ...u, emailVerified: false });
      await ensureOrganizationForUser(db, u);
    }
    a = (await getUserContext(db, 'ua'))!;
    b = (await getUserContext(db, 'ub'))!;
    const [s] = await db.insert(schema.sites).values({ organizationId: a.organizationId, name: 'FX', url: 'https://www.fx.at/', domain: 'www.fx.at' }).returning();
    siteId = s.id;
    await db.insert(schema.keywords).values([
      { organizationId: a.organizationId, siteId, keyword: 'limousine innsbruck', tracked: true },
      { organizationId: a.organizationId, siteId, keyword: 'vip transfer tirol', tracked: true },
      { organizationId: a.organizationId, siteId, keyword: 'nicht beobachtet', tracked: false },
    ]);
    fixture = await startFixtureSite();
  }, 30000);
  afterAll(async () => { await fixture.close(); await client.end(); });

  const job = async (type: Parameters<typeof enqueue>[1]['type'], payload?: Record<string, unknown>) => {
    await enqueue(db, { organizationId: a.organizationId, siteId, type, payload });
    const j = await claimNextJob(db);
    expect(j?.type).toBe(type);
    return j!;
  };

  it('kuyruk: aynı iş iki kez kuyruğa girmez; geçici hata en fazla 3 kez denenir', async () => {
    expect(await enqueue(db, { organizationId: a.organizationId, siteId, type: 'gsc_sync' })).not.toBeNull();
    expect(await enqueue(db, { organizationId: a.organizationId, siteId, type: 'gsc_sync' })).toBeNull();
    const j = (await claimNextJob(db))!;
    expect(await claimNextJob(db)).toBeNull();
    await failJob(db, j, 'x', true);
    const [r] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, j.id));
    expect(r.status).toBe('queued');
    expect(r.runAfter.getTime()).toBeGreaterThan(Date.now() + 9 * 60_000);
    await failJob(db, { id: j.id, attempts: 3 }, 'x', true);
    const [r2] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, j.id));
    expect(r2.status).toBe('failed');
  });

  it('Search Console: veriler kaydedilir, token şifreli, takip edilen kelimeye pozisyon yazılır', async () => {
    await db.insert(schema.integrations).values({
      organizationId: a.organizationId, siteId, provider: 'google_search_console',
      encryptedCredentials: encryptJson({ refreshToken: 'RT-SECRET' }, KEY), meta: { property: 'https://www.fx.at/', properties: ['https://www.fx.at/', 'sc-domain:fremd.at'] },
    });
    const g = fakeGoogle();
    const j = await job('gsc_sync');
    const res = await runJob(db, j, { env: { ENCRYPTION_KEY: KEY, GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's' }, googleFetch: g.f as never });
    await finishJob(db, j.id, res);
    expect(res).toMatchObject({ dates: 60, queries: 2, pages: 1, trackedFound: 1 });
    // refresh token sadece Google token adresine gider, API çağrıları Bearer access token ile
    expect(g.calls.filter((c) => c.body?.includes('RT-SECRET')).every((c) => c.url.endsWith('/token'))).toBe(true);
    expect(g.calls.filter((c) => c.url.includes('/webmasters/')).every((c) => c.auth === 'Bearer AT')).toBe(true);
    const [integ] = await db.select().from(schema.integrations);
    expect(integ.encryptedCredentials).not.toContain('RT-SECRET');

    const data = await growthRepo(db, a).gsc.data(siteId);
    expect(data.periods!.current.clicks).toBe(84);
    expect(data.periods!.previous!.clicks).toBe(84);
    expect(data.queries[0].key).toBe('limousine innsbruck');
    const st = await growthRepo(db, a).gsc.status(siteId);
    expect(st!.sitemaps![0].submitted).toBe(23);
    expect(JSON.stringify(st)).not.toContain('RT-SECRET');

    const list = await growthRepo(db, a).rankings.list(siteId);
    const li = list.find((k) => k.keyword === 'limousine innsbruck')!;
    expect(li.gsc!.position).toBe(4.3);
    // Search Console'da görünmeyen kelime için pozisyon uydurulmaz
    expect(list.find((k) => k.keyword === 'vip transfer tirol')!.gsc).toBeNull();
    expect(list.some((k) => k.keyword === 'nicht beobachtet')).toBe(false);
  });

  it('başka firma Search Console verisini göremez, mülk değiştiremez, bağlantıyı silemez', async () => {
    const rb = growthRepo(db, b);
    expect(await rb.gsc.status(siteId)).toBeNull();
    const data = await rb.gsc.data(siteId);
    expect(data.periods).toBeNull();
    expect(data.queries).toEqual([]);
    expect(await rb.rankings.list(siteId)).toEqual([]);
    expect(await rb.gsc.setProperty(siteId, 'https://www.fx.at/')).toEqual({ error: 'invalid' });
    expect(await rb.gsc.sync(siteId)).toEqual({ error: 'invalid' });
    await rb.gsc.disconnect(siteId);
    expect(await growthRepo(db, a).gsc.status(siteId)).not.toBeNull();
  });

  it('mülk sadece Google hesabında olanlardan seçilebilir', async () => {
    const ra = growthRepo(db, a);
    expect(await ra.gsc.setProperty(siteId, 'https://baska-site.at/')).toEqual({ error: 'invalid' });
  });

  it('Google erişimi geri alınınca bağlantı "revoked" olur, eski veriler silinmez', async () => {
    const j = await job('gsc_sync');
    await expect(runJob(db, j, { env: { ENCRYPTION_KEY: KEY, GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's' }, googleFetch: fakeGoogle({ revoked: true }).f as never }))
      .rejects.toMatchObject({ code: 'google_revoked', retry: false });
    await failJob(db, j, 'google_revoked', false);
    const st = await growthRepo(db, a).gsc.status(siteId);
    expect(st!.status).toBe('revoked');
    expect((await growthRepo(db, a).gsc.data(siteId)).queries.length).toBe(2);
  });

  it('sıralama: DataForSEO sonucu kaydedilir, bulunamayan kelime "ilk 100\'de yok" olur', async () => {
    const dfs = fakeDfs({ 'limousine innsbruck': 3, 'vip transfer tirol': null });
    const j = await job('rank_check');
    const res = await runJob(db, j, { env: { DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' }, dfsFetch: dfs.f });
    await finishJob(db, j.id, res);
    expect(res).toMatchObject({ checked: 2, found: 1 });
    expect(dfs.count()).toBe(2); // takip edilmeyen kelime sorgulanmaz (para harcanmaz)
    const list = await growthRepo(db, a).rankings.list(siteId);
    expect(list.find((k) => k.keyword === 'limousine innsbruck')!.serp).toMatchObject({ position: 3, url: 'https://www.fx.at/landing' });
    expect(list.find((k) => k.keyword === 'vip transfer tirol')!.serp).toMatchObject({ position: null });
    // Aynı gün tekrar kontrol: kayıt çoğalmaz
    const j2 = await job('rank_check');
    await runJob(db, j2, { env: { DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' }, dfsFetch: fakeDfs({ 'limousine innsbruck': 2 }).f });
    await finishJob(db, j2.id, {});
    const rows = await db.select().from(schema.keywordRankings).where(eq(schema.keywordRankings.source, 'dataforseo'));
    expect(rows.length).toBe(2);
    const usage = await db.select().from(schema.usageEvents).where(eq(schema.usageEvents.kind, 'dataforseo_call'));
    expect(usage.length).toBe(2);
  });

  it('DataForSEO bakiyesi bitince iş tekrar denenmeden durur', async () => {
    const j = await job('rank_check');
    const err = await runJob(db, j, { env: { DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' }, dfsFetch: fakeDfs({}, 40200).f }).catch((e) => e);
    expect(err).toBeInstanceOf(JobError);
    expect(err).toMatchObject({ code: 'dfs_no_credit', retry: false });
    await failJob(db, j, err.code, err.retry);
  });

  it('rakip ekleme kuralları: kendi alan adı, özel adres, tekrar, sınır, başka firma', async () => {
    const ra = growthRepo(db, a);
    expect(await ra.competitors.add(siteId, 'fx.at')).toEqual({ error: 'own_domain' });
    expect((await ra.competitors.add(siteId, 'http://127.0.0.1/')).error).toBeTruthy();
    expect((await ra.competitors.add(siteId, 'http://192.168.1.5/')).error).toBeTruthy();
    expect(await ra.competitors.add(siteId, 'rakip1.at', 'Rakip Eins')).toEqual({ ok: true });
    expect(await ra.competitors.add(siteId, 'https://rakip1.at/')).toEqual({ error: 'exists' });
    for (const n of [2, 3, 4, 5]) expect(await ra.competitors.add(siteId, `rakip${n}.at`)).toEqual({ ok: true });
    expect(await ra.competitors.add(siteId, 'rakip6.at')).toEqual({ error: 'limit' });
    expect(await growthRepo(db, b).competitors.add(siteId, 'x.at')).toEqual({ error: 'invalid' });
    expect(await growthRepo(db, b).competitors.list(siteId)).toEqual([]);
    // b, a'nın rakibini silemez
    const [r1] = await db.select().from(schema.competitors).where(eq(schema.competitors.domain, 'rakip1.at'));
    await growthRepo(db, b).competitors.remove(r1.id);
    expect((await ra.competitors.list(siteId)).length).toBe(5);
    // PRO altı paket rakip ekleyemez
    expect(await growthRepo(db, { ...a, isPlatformAdmin: false, limits: { ...a.limits, competitors: false } }).competitors.add(siteId, 'z.at')).toEqual({ error: 'plan' });
    for (const n of [2, 3, 4, 5]) {
      const [r] = await db.select().from(schema.competitors).where(eq(schema.competitors.domain, `rakip${n}.at`));
      await ra.competitors.remove(r.id);
    }
  });

  it('rakip tarama: kendi site ve rakip aynı kurallarla taranır; ulaşılamayan rakip hata olarak işaretlenir', async () => {
    // Kendi site yerel deneme sitesine çevrilir, rakip de aynı siteye (gerçek tarama)
    await db.update(schema.sites).set({ url: `${fixture.origin}/` }).where(eq(schema.sites.id, siteId));
    await db.insert(schema.competitors).values({ organizationId: a.organizationId, siteId, domain: 'kapali.invalid' });
    await db.delete(schema.jobs).where(eq(schema.jobs.siteId, siteId));
    const j = await job('competitor_check');
    const res = await runJob(db, j, {
      fetcher: { allowPrivate: true, timeoutMs: 4000 }, pagespeed: async () => ({ status: 'not_configured' as const }),
      competitorUrl: (dm) => (dm === 'rakip1.at' ? `${fixture.origin}/` : 'http://kapali.invalid/'),
    });
    expect(res).toMatchObject({ checked: 3, ok: 2 });
    const list = await growthRepo(db, a).competitors.list(siteId);
    const own = list.find((x) => x.isOwn)!;
    const r1 = list.find((x) => x.domain === 'rakip1.at')!;
    const bad = list.find((x) => x.domain === 'kapali.invalid')!;
    expect(list[0].isOwn).toBe(true);
    const so = own.lastSnapshot as unknown as Snapshot;
    expect(so.htmlPages).toBeGreaterThan(3);
    expect(so.score).toBe((r1.lastSnapshot as unknown as Snapshot).score);
    expect(so.https).toBe('no_https');
    expect(bad.lastSnapshot).toBeNull();
    expect(bad.lastError).toBeTruthy();
  });

  it('rakip kelimeleri: her alan adı için DataForSEO verisi kaydedilir', async () => {
    const f = async (_u: string, init: { body: string }) => {
      const t = JSON.parse(init.body)[0];
      const items = t.target === 'rakip1.at'
        ? [{ keyword_data: { keyword: 'limousine innsbruck', keyword_info: { search_volume: 300 } }, ranked_serp_element: { serp_item: { rank_group: 1 } } }]
        : [];
      return { status: 200, ok: true, json: async () => ({ tasks: [{ status_code: 20000, cost: 0.02, result: [{ total_count: items.length, items }] }] }) };
    };
    const j = await job('competitor_keywords', { location: 'Austria', language: 'de' });
    const res = await runJob(db, j, { env: { DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' }, dfsFetch: f });
    expect(res).toMatchObject({ domains: 3 });
    const [r1] = await db.select().from(schema.competitors).where(eq(schema.competitors.domain, 'rakip1.at'));
    expect((r1.keywordSnapshot as { items: unknown[] }).items.length).toBe(1);
  });

  it('zamanlayıcı: bağlı Search Console ve takip edilen kelimeler için iş koyar, ücretli işleri sağlayıcı yoksa koymaz', async () => {
    await db.delete(schema.jobs);
    await db.update(schema.integrations).set({ status: 'connected', meta: { property: 'https://www.fx.at/', properties: ['https://www.fx.at/'] } });
    await db.update(schema.competitors).set({ lastCheckedAt: new Date(Date.now() - 8 * 86_400_000) });
    await db.update(schema.keywordRankings).set({ checkedAt: new Date(Date.now() - 2 * 86_400_000) });
    const r = await scheduleDue(db, {});
    expect(r.enqueued).toBe(2); // gsc + rakip tarama; DataForSEO yok → sıralama yok
    const r2 = await scheduleDue(db, { DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' });
    expect(r2.enqueued).toBe(1); // sıralama; diğerleri zaten kuyrukta
    const types = (await db.select().from(schema.jobs)).map((x) => x.type).sort();
    expect(types).toEqual(['competitor_check', 'gsc_sync', 'rank_check']);
    expect(await scheduleDue(db, { DATAFORSEO_LOGIN: 'l', DATAFORSEO_PASSWORD: 'p' })).toMatchObject({ enqueued: 0 });
  });

  it('site silinince Search Console verisi, işler ve rakipler de silinir', async () => {
    await db.delete(schema.sites).where(and(eq(schema.sites.id, siteId), eq(schema.sites.organizationId, a.organizationId)));
    for (const t of [schema.gscRows, schema.jobs, schema.competitors, schema.integrations]) {
      expect((await db.select().from(t)).length).toBe(0);
    }
  });
});
