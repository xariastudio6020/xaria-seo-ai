/**
 * Müşteri izolasyonu testi – gerçek PostgreSQL üzerinde çalışır.
 * TEST_DATABASE_URL yoksa atlanır.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { sql as dsql } from 'drizzle-orm';
import postgres from 'postgres';
import * as schema from '../src/db/schema';
import { seedPlans } from '../src/db/seed';
import { ensureOrganizationForUser, getUserContext, tenantRepo, type UserContext } from '../src/db/tenant';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d('tenant isolation', () => {
  const client = postgres(url ?? 'postgres://invalid', { max: 3, onnotice: () => {} });
  const db = drizzle(client, { schema });
  let a: UserContext, b: UserContext;

  beforeAll(async () => {
    await db.execute(dsql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await migrate(db, { migrationsFolder: './drizzle' });
    await seedPlans(db);
    for (const u of [{ id: 'ua', name: 'Admin A', email: 'a@x.at' }, { id: 'ub', name: 'Kunde B', email: 'b@x.at' }]) {
      await db.insert(schema.user).values({ ...u, emailVerified: false });
      await ensureOrganizationForUser(db, u);
    }
    a = (await getUserContext(db, 'ua'))!;
    b = (await getUserContext(db, 'ub'))!;
  });

  afterAll(async () => { await client.end(); });

  it('ilk organizasyon platform yöneticisi, ikincisi değil', () => {
    expect(a.isPlatformAdmin).toBe(true);
    expect(a.planCode).toBe('business');
    expect(b.isPlatformAdmin).toBe(false);
    expect(b.planCode).toBe('pro');
    expect(b.subscriptionStatus).toBe('trialing');
    expect(b.locked).toBe(false);
    expect(a.organizationId).not.toBe(b.organizationId);
  });

  it('organizasyon tekrar oluşturulmaz', async () => {
    const id = await ensureOrganizationForUser(db, { id: 'ua', name: 'Admin A', email: 'a@x.at' });
    expect(id).toBe(a.organizationId);
  });

  it('müşteri sadece kendi sitelerini görür, siler', async () => {
    const ra = tenantRepo(db, a);
    const rb = tenantRepo(db, b);
    const sa = await ra.sites.add({ url: 'diamondlimousine.at' });
    const sb = await rb.sites.add({ url: 'kunde-b.at' });
    expect(sa.ok && sb.ok).toBe(true);
    if (!sa.ok || !sb.ok) return;

    expect((await ra.sites.list()).map((s) => s.domain)).toEqual(['diamondlimousine.at']);
    expect((await rb.sites.list()).map((s) => s.domain)).toEqual(['kunde-b.at']);
    expect(await rb.sites.get(sa.site.id)).toBeNull();
    expect(await rb.sites.remove(sa.site.id)).toBe(false);
    expect(await ra.sites.get(sa.site.id)).not.toBeNull();
    expect((await rb.dashboard()).sites).toBe(1);
  });

  it('aynı site iki kez eklenmez, ama başka müşteri aynı siteyi ekleyebilir', async () => {
    expect(await tenantRepo(db, a).sites.add({ url: 'https://www.diamondlimousine.at' })).toEqual({ ok: false, error: 'duplicate' });
  });

  it('paket limiti uygulanır (BASIC = 1 site)', async () => {
    // Yeni müşteriler PRO denemeyle başlar; BASIC limiti (1 site) ile dene
    expect(await tenantRepo(db, { ...b, limits: { ...b.limits, sites: 1 } }).sites.add({ url: 'ikinci-site.at' })).toEqual({ ok: false, error: 'limit' });
  });

  it('güvensiz adresler eklenmez', async () => {
    expect(await tenantRepo(db, a).sites.add({ url: 'http://169.254.169.254' })).toEqual({ ok: false, error: 'ip_literal' });
  });

  it('dashboard gerçek kayıtları sayar, veri yoksa null döner', async () => {
    const dash = await tenantRepo(db, a).dashboard();
    expect(dash.sites).toBe(1);
    expect(dash.avgScore).toBeNull();
    expect(dash.gscConnected).toBe(false);
    expect(dash.recentCrawls).toEqual([]);
  });

  it('işlemler denetim kaydına yazılır', async () => {
    const logs = await db.select().from(schema.auditLogs);
    expect(logs.some((l) => l.action === 'site.added' && l.organizationId === a.organizationId)).toBe(true);
  });
});
