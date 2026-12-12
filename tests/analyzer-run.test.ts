/**
 * Analiz işinin veritabanı tarafı: kuyruk, kayıt, görevler, düzelen hatalar, izolasyon.
 * TEST_DATABASE_URL yoksa atlanır.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { and, eq, sql as dsql } from 'drizzle-orm';
import postgres from 'postgres';
import * as schema from '../src/db/schema';
import { seedPlans } from '../src/db/seed';
import { ensureOrganizationForUser, getUserContext, tenantRepo, type UserContext } from '../src/db/tenant';
import { claimNextCrawl, failStaleCrawls, runCrawl } from '../src/lib/analyzer/run';
import { startFixtureSite, type FixtureSite } from './helpers/fixture-site';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d('analiz işi', () => {
  const client = postgres(url ?? 'postgres://invalid', { max: 3, onnotice: () => {} });
  const db = drizzle(client, { schema });
  let site: FixtureSite;
  let a: UserContext, b: UserContext;
  let siteId: string;
  const opts = { fetcher: { allowPrivate: true, timeoutMs: 5000 }, pagespeed: async () => ({ status: 'not_configured' as const }) };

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
    site = await startFixtureSite();
    // Yerel test sunucusu IP adresinde çalıştığı için site doğrudan eklenir (normalde adres kontrolünden geçer)
    const [s] = await db.insert(schema.sites).values({ organizationId: a.organizationId, name: 'Fixture', url: `${site.origin}/`, domain: '127.0.0.1' }).returning();
    siteId = s.id;
  }, 30000);

  afterAll(async () => { await site.close(); await client.end(); });

  it('analiz sıraya alınır; aynı site için ikinci analiz başlatılamaz', async () => {
    const r1 = await tenantRepo(db, a).crawls.start(siteId);
    expect(r1.ok).toBe(true);
    expect(await tenantRepo(db, a).crawls.start(siteId)).toEqual({ ok: false, error: 'already_running' });
  });

  it('başka müşteri bu sitede analiz başlatamaz ve raporu göremez', async () => {
    expect(await tenantRepo(db, b).crawls.start(siteId)).toEqual({ ok: false, error: 'not_found' });
    const [c] = await db.select().from(schema.crawls).limit(1);
    expect(await tenantRepo(db, b).crawls.get(c.id)).toBeNull();
    expect(await tenantRepo(db, b).crawls.list()).toEqual([]);
  });

  it('işleyici işi alır, tarar ve sonuçları kaydeder', async () => {
    const id = await claimNextCrawl(db);
    expect(id).not.toBeNull();
    expect(await claimNextCrawl(db)).toBeNull(); // aynı iş iki kez alınmaz
    await runCrawl(db, id!, opts);
    const rep = await tenantRepo(db, a).crawls.get(id!);
    expect(rep!.crawl.status).toBe('done');
    expect(rep!.crawl.score).toBeGreaterThan(0);
    expect(rep!.pages.length).toBeGreaterThan(3);
    const codes = new Set(rep!.issues.map((i) => i.code));
    for (const c of ['https_missing', 'broken_internal', 'title_missing', 'img_large', 'inline_images']) expect(codes.has(c), c).toBe(true);
    // Metin Türkçe kaydedilir, değerler data alanında
    const tm = rep!.issues.find((i) => i.code === 'title_missing')!;
    expect(tm.recommendation.length).toBeGreaterThan(20);
    const tasks = await db.select().from(schema.tasks).where(eq(schema.tasks.siteId, siteId));
    expect(tasks.length).toBe(new Set(rep!.issues.filter((i) => i.severity !== 'info').map((i) => i.code)).size);
    expect(Math.min(...tasks.map((t) => t.priority))).toBe(1);
    const dash = await tenantRepo(db, a).dashboard();
    expect(dash.avgScore).toBe(rep!.crawl.score);
    expect(dash.openIssues).toBeGreaterThan(0);
    expect(dash.openTasks.length).toBeGreaterThan(0);
  }, 30000);

  it('ikinci analizde düzelen hatalar "düzeltildi" olur, devam edenlerin ilk görülme tarihi korunur', async () => {
    const before = await db.select().from(schema.issues).where(and(eq(schema.issues.siteId, siteId), eq(schema.issues.code, 'broken_internal')));
    // Kontakt sayfasına başlık ekle (title_missing düzelir)
    site.set('/kontakt.html', `<!DOCTYPE html><html lang="de"><head><title>Kontakt Beispiel Limousine Innsbruck</title></head><body><h1>Kontakt</h1></body></html>`);
    const r = await tenantRepo(db, a).crawls.start(siteId);
    expect(r.ok).toBe(true);
    const id = await claimNextCrawl(db);
    await runCrawl(db, id!, opts);
    const fixed = await db.select().from(schema.issues).where(and(eq(schema.issues.siteId, siteId), eq(schema.issues.status, 'fixed')));
    expect(fixed.some((i) => i.code === 'title_missing')).toBe(true);
    const after = await db.select().from(schema.issues).where(and(eq(schema.issues.siteId, siteId), eq(schema.issues.code, 'broken_internal'), eq(schema.issues.status, 'open')));
    expect(after[0].firstSeenAt.getTime()).toBe(before[0].firstSeenAt.getTime());
    const rep = await tenantRepo(db, a).crawls.get(id!);
    expect((rep!.crawl.summary as { fixedIssues: number }).fixedIssues).toBeGreaterThan(0);
    expect(rep!.previousScore).not.toBeNull();
  }, 30000);

  it('ana sayfa açılmazsa puan 0 ve tek hata', async () => {
    const [s2] = await db.insert(schema.sites).values({ organizationId: a.organizationId, name: 'Down', url: 'http://127.0.0.1:1/', domain: 'down.test' }).returning();
    await tenantRepo(db, a).crawls.start(s2.id);
    const id = await claimNextCrawl(db);
    await runCrawl(db, id!, opts);
    const rep = await tenantRepo(db, a).crawls.get(id!);
    expect(rep!.crawl.status).toBe('done');
    expect(rep!.crawl.score).toBe(0);
    expect(rep!.issues.map((i) => i.code)).toEqual(['homepage_unreachable']);
  }, 30000);

  it('takılı kalan işler hatalı olarak işaretlenir', async () => {
    await db.insert(schema.crawls).values({ organizationId: a.organizationId, siteId, status: 'running', startedAt: new Date(Date.now() - 3600_000) });
    await failStaleCrawls(db);
    const stale = await db.select().from(schema.crawls).where(eq(schema.crawls.error, 'timeout'));
    expect(stale).toHaveLength(1);
  });

  it('günlük limit (yönetici olmayan müşteri)', async () => {
    const [sb] = await db.insert(schema.sites).values({ organizationId: b.organizationId, name: 'B', url: 'https://b.example/', domain: 'b.example' }).returning();
    for (let i = 0; i < 5; i++) {
      await db.insert(schema.crawls).values({ organizationId: b.organizationId, siteId: sb.id, status: 'done' });
    }
    expect(await tenantRepo(db, b).crawls.start(sb.id)).toEqual({ ok: false, error: 'daily_limit' });
  });
});
