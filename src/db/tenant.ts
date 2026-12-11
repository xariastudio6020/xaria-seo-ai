/**
 * Müşteri verisi izolasyonu.
 *
 * Uygulamadaki her veri okuma/yazma işlemi buradaki fonksiyonlardan geçer ve
 * her sorgu `organization_id` ile filtrelenir. Sayfalar ve API'ler doğrudan
 * tabloya sorgu yazmaz. tests/tenant.test.ts bu kuralı gerçek veritabanında test eder.
 */
import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as s from './schema';
import { normalizeSiteUrl, type UrlError } from '../lib/url';

type DB = PostgresJsDatabase<typeof s>;

export type UserContext = {
  userId: string;
  organizationId: string;
  organizationName: string;
  role: 'owner' | 'admin' | 'member';
  isPlatformAdmin: boolean;
  planCode: string;
  limits: s.PlanLimits;
};

/**
 * Yeni kullanıcı için organizasyon oluşturur (yoksa).
 * Sistemdeki ilk organizasyon platform yöneticisi (XARIA) olur ve BUSINESS paketi alır.
 */
export async function ensureOrganizationForUser(db: DB, user: { id: string; name: string; email: string }) {
  return db.transaction(async (tx) => {
    const existing = await tx.select().from(s.memberships).where(eq(s.memberships.userId, user.id)).limit(1);
    if (existing.length) return existing[0].organizationId;

    // Aynı anda iki ilk kayıt yarışmasın diye kilitle
    await tx.execute(sql`select pg_advisory_xact_lock(424242)`);
    const [{ n }] = await tx.select({ n: count() }).from(s.organizations);
    const first = Number(n) === 0;

    const [org] = await tx.insert(s.organizations)
      .values({ name: user.name?.trim() || user.email, isPlatformAdmin: first })
      .returning();
    await tx.insert(s.memberships).values({ organizationId: org.id, userId: user.id, role: 'owner' });
    await tx.insert(s.subscriptions).values({
      organizationId: org.id,
      planCode: first ? 'business' : 'basic',
      status: first ? 'manual' : 'trialing',
    });
    await tx.insert(s.auditLogs).values({ organizationId: org.id, userId: user.id, action: 'organization.created' });
    return org.id;
  });
}

export async function getUserContext(db: DB, userId: string): Promise<UserContext | null> {
  const rows = await db
    .select({
      organizationId: s.organizations.id,
      organizationName: s.organizations.name,
      isPlatformAdmin: s.organizations.isPlatformAdmin,
      role: s.memberships.role,
      planCode: s.subscriptions.planCode,
      limits: s.plans.limits,
    })
    .from(s.memberships)
    .innerJoin(s.organizations, eq(s.organizations.id, s.memberships.organizationId))
    .leftJoin(s.subscriptions, eq(s.subscriptions.organizationId, s.organizations.id))
    .leftJoin(s.plans, eq(s.plans.code, s.subscriptions.planCode))
    .where(eq(s.memberships.userId, userId))
    .limit(1);
  const r = rows[0];
  if (!r) return null;
  const fallback: s.PlanLimits = { sites: 1, aiArticlesPerMonth: 0, keywordResearch: false, competitors: false, searchConsole: false, pdfReports: false, aiVisibility: false, prioritySupport: false };
  return {
    userId,
    organizationId: r.organizationId,
    organizationName: r.organizationName,
    role: r.role,
    isPlatformAdmin: r.isPlatformAdmin,
    planCode: r.planCode ?? 'basic',
    limits: r.limits ?? fallback,
  };
}

export type AddSiteResult =
  | { ok: true; site: typeof s.sites.$inferSelect }
  | { ok: false; error: UrlError | 'duplicate' | 'limit' };

/** Sadece verilen organizasyonun verisine erişebilen depo. */
export function tenantRepo(db: DB, ctx: Pick<UserContext, 'organizationId' | 'userId' | 'limits' | 'isPlatformAdmin'>) {
  const org = ctx.organizationId;

  return {
    sites: {
      list: () => db.select().from(s.sites).where(eq(s.sites.organizationId, org)).orderBy(desc(s.sites.createdAt)),

      get: async (id: string) => {
        const [row] = await db.select().from(s.sites).where(and(eq(s.sites.id, id), eq(s.sites.organizationId, org))).limit(1);
        return row ?? null;
      },

      add: async (input: { url: string; name?: string; language?: string }): Promise<AddSiteResult> => {
        const check = normalizeSiteUrl(input.url);
        if (!check.ok) return { ok: false, error: check.error };
        const [{ n }] = await db.select({ n: count() }).from(s.sites).where(eq(s.sites.organizationId, org));
        if (!ctx.isPlatformAdmin && Number(n) >= ctx.limits.sites) return { ok: false, error: 'limit' };
        const lang = ['de', 'tr', 'en'].includes(input.language ?? '') ? input.language! : 'de';
        const inserted = await db.insert(s.sites)
          .values({ organizationId: org, url: check.url, domain: check.domain, name: input.name?.trim() || check.domain, defaultLanguage: lang })
          .onConflictDoNothing()
          .returning();
        if (!inserted.length) return { ok: false, error: 'duplicate' };
        await db.insert(s.auditLogs).values({ organizationId: org, userId: ctx.userId, action: 'site.added', target: check.domain });
        return { ok: true, site: inserted[0] };
      },

      remove: async (id: string) => {
        const deleted = await db.delete(s.sites).where(and(eq(s.sites.id, id), eq(s.sites.organizationId, org))).returning({ domain: s.sites.domain });
        if (deleted.length) {
          await db.insert(s.auditLogs).values({ organizationId: org, userId: ctx.userId, action: 'site.removed', target: deleted[0].domain });
        }
        return deleted.length > 0;
      },
    },

    /** Dashboard sayıları. Hepsi gerçek veritabanı kayıtlarından gelir; yoksa 0/null döner. */
    dashboard: async () => {
      const one = async <T>(q: Promise<T[]>) => (await q)[0];
      const [sitesN, openIssues, published, aiContents, trackedKw, gsc] = await Promise.all([
        one(db.select({ n: count() }).from(s.sites).where(eq(s.sites.organizationId, org))),
        one(db.select({ n: count() }).from(s.issues).where(and(eq(s.issues.organizationId, org), eq(s.issues.status, 'open')))),
        one(db.select({ n: count() }).from(s.contents).where(and(eq(s.contents.organizationId, org), eq(s.contents.status, 'published')))),
        one(db.select({ n: count() }).from(s.contents).where(and(eq(s.contents.organizationId, org), eq(s.contents.aiGenerated, true)))),
        one(db.select({ n: count() }).from(s.keywords).where(and(eq(s.keywords.organizationId, org), eq(s.keywords.tracked, true)))),
        one(db.select({ n: count() }).from(s.integrations).where(and(eq(s.integrations.organizationId, org), eq(s.integrations.provider, 'google_search_console'), eq(s.integrations.status, 'connected')))),
      ]);
      const scored = await db
        .select({ score: s.crawls.score })
        .from(s.crawls)
        .where(and(eq(s.crawls.organizationId, org), eq(s.crawls.status, 'done')))
        .orderBy(desc(s.crawls.finishedAt))
        .limit(10);
      const scores = scored.map((r) => r.score).filter((v): v is number => v !== null);
      const recentCrawls = await db
        .select({ id: s.crawls.id, status: s.crawls.status, score: s.crawls.score, createdAt: s.crawls.createdAt, domain: s.sites.domain })
        .from(s.crawls)
        .innerJoin(s.sites, eq(s.sites.id, s.crawls.siteId))
        .where(eq(s.crawls.organizationId, org))
        .orderBy(desc(s.crawls.createdAt))
        .limit(5);
      const openTasks = await db
        .select({ id: s.tasks.id, title: s.tasks.title, priority: s.tasks.priority, domain: s.sites.domain })
        .from(s.tasks)
        .innerJoin(s.sites, eq(s.sites.id, s.tasks.siteId))
        .where(and(eq(s.tasks.organizationId, org), eq(s.tasks.status, 'todo')))
        .orderBy(s.tasks.priority, desc(s.tasks.createdAt))
        .limit(6);
      return {
        sites: Number(sitesN.n),
        openIssues: Number(openIssues.n),
        publishedArticles: Number(published.n),
        aiContents: Number(aiContents.n),
        trackedKeywords: Number(trackedKw.n),
        gscConnected: Number(gsc.n) > 0,
        avgScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
        recentCrawls,
        openTasks,
      };
    },
  };
}
