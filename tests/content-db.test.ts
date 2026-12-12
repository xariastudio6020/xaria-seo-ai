/** İçerik ve anahtar kelime kayıtları – gerçek PostgreSQL. TEST_DATABASE_URL yoksa atlanır. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { sql as dsql } from 'drizzle-orm';
import postgres from 'postgres';
import * as schema from '../src/db/schema';
import { seedPlans } from '../src/db/seed';
import { ensureOrganizationForUser, getUserContext, tenantRepo, type UserContext, type NewContent } from '../src/db/tenant';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d('içerik ve kelimeler', () => {
  const client = postgres(url ?? 'postgres://invalid', { max: 2, onnotice: () => {} });
  const db = drizzle(client, { schema });
  let a: UserContext, b: UserContext, siteA: string, siteB: string, contentId: string;
  const article = (siteId: string): NewContent => ({
    siteId, title: 'Titel', metaTitle: 'Meta', metaDescription: 'Desc', slug: 'titel', language: 'de', targetKeyword: 'kw', topic: 'Thema',
    tone: 'premium', bodyMarkdown: '## Text', faq: [{ q: 'F', a: 'A' }], internalLinks: [], relatedKeywords: ['x'], warnings: [], wordCount: 2, aiProvider: 'anthropic:test',
  });

  beforeAll(async () => {
    await db.execute(dsql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await migrate(db, { migrationsFolder: './drizzle' });
    await seedPlans(db);
    for (const u of [{ id: 'ua', name: 'A', email: 'a@x.at' }, { id: 'ub', name: 'B', email: 'b@x.at' }]) {
      await db.insert(schema.user).values({ ...u, emailVerified: false });
      await ensureOrganizationForUser(db, u);
    }
    a = (await getUserContext(db, 'ua'))!; b = (await getUserContext(db, 'ub'))!;
    const ra = await tenantRepo(db, a).sites.add({ url: 'diamondlimousine.at' });
    const rb = await tenantRepo(db, b).sites.add({ url: 'kunde-b.at' });
    if (!ra.ok || !rb.ok) throw new Error('setup');
    siteA = ra.site.id; siteB = rb.site.id;
  });
  afterAll(async () => { await client.end(); });

  it('içerik taslak olarak kaydedilir; başka müşterinin sitesine kaydedilemez', async () => {
    contentId = (await tenantRepo(db, a).content.create(article(siteA)))!;
    expect(contentId).toBeTruthy();
    expect(await tenantRepo(db, a).content.create(article(siteB))).toBeNull();
    const got = await tenantRepo(db, a).content.get(contentId);
    expect(got!.content.status).toBe('draft');
    expect(got!.content.faq).toEqual([{ q: 'F', a: 'A' }]);
    expect(await tenantRepo(db, a).content.aiThisMonth()).toBe(1);
  });

  it('başka müşteri içeriği göremez, değiştiremez, onaylayamaz', async () => {
    const rb = tenantRepo(db, b);
    expect(await rb.content.get(contentId)).toBeNull();
    expect(await rb.content.update(contentId, { title: 'hack' })).toBe(false);
    expect(await rb.content.setStatus(contentId, 'approved')).toBe(false);
    expect(await rb.content.list()).toEqual([]);
  });

  it('onay kaydedilir; onaylı içerik düzenlenince tekrar taslak olur', async () => {
    const ra = tenantRepo(db, a);
    expect(await ra.content.setStatus(contentId, 'approved')).toBe(true);
    let c = (await ra.content.get(contentId))!.content;
    expect(c.status).toBe('approved');
    expect(c.approvedBy).toBe('ua');
    expect(await ra.content.update(contentId, { title: 'Neuer Titel', reviewNotes: 'Preis prüfen' })).toBe(true);
    c = (await ra.content.get(contentId))!.content;
    expect(c.status).toBe('draft');
    expect(c.approvedBy).toBeNull();
    expect(c.title).toBe('Neuer Titel');
    expect(c.reviewNotes).toBe('Preis prüfen');
  });

  it('arşivlenen içerik listede görünmez ve düzenlenemez', async () => {
    const ra = tenantRepo(db, a);
    const id2 = (await ra.content.create(article(siteA)))!;
    await ra.content.setStatus(id2, 'archived');
    expect((await ra.content.list()).map((x) => x.id)).toEqual([contentId]);
    expect(await ra.content.update(id2, { title: 'x' })).toBe(false);
  });

  it('kelime kaydı: gerçek veri, verisiz kayıtla silinmez; takip ve silme', async () => {
    const ra = tenantRepo(db, a);
    const real = { keyword: 'Chauffeur Innsbruck', searchVolume: 390, difficulty: 18, intent: 'commercial', cpc: 2.1, competition: 0.4, groupName: 'chauffeur innsbruck', dataSource: 'dataforseo' };
    expect(await ra.keywords.save(siteA, 'Austria', 'de', [real])).toBe(1);
    // Aynı kelime AI fikri olarak (sayısız) tekrar kaydedilirse gerçek veri korunur
    await ra.keywords.save(siteA, 'Austria', 'de', [{ ...real, searchVolume: null, difficulty: null, cpc: null, competition: null, dataSource: null }]);
    let list = await ra.keywords.list(siteA);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ keyword: 'chauffeur innsbruck', searchVolume: 390, difficulty: 18, dataSource: 'dataforseo' });
    expect(await tenantRepo(db, b).keywords.save(siteA, 'Austria', 'de', [real])).toBe(0);
    expect(await tenantRepo(db, b).keywords.toggleTrack(list[0].id)).toBe(false);
    expect(await ra.keywords.toggleTrack(list[0].id)).toBe(true);
    expect((await ra.dashboard()).trackedKeywords).toBe(1);
    expect(await tenantRepo(db, b).keywords.remove(list[0].id)).toBe(false);
    expect(await ra.keywords.remove(list[0].id)).toBe(true);
    list = await ra.keywords.list(siteA);
    expect(list).toHaveLength(0);
  });

  it('kullanım kaydı yazılır', async () => {
    await tenantRepo(db, a).logUsage('ai_tokens', 1234, { purpose: 'article' });
    const rows = await db.select().from(schema.usageEvents);
    expect(rows.some((r) => r.kind === 'ai_tokens' && r.amount === 1234 && r.organizationId === a.organizationId)).toBe(true);
  });
});
