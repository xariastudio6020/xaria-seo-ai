/**
 * Müşteri verisi izolasyonu.
 *
 * Uygulamadaki her veri okuma/yazma işlemi buradaki fonksiyonlardan geçer ve
 * her sorgu `organization_id` ile filtrelenir. Sayfalar ve API'ler doğrudan
 * tabloya sorgu yazmaz. tests/tenant.test.ts bu kuralı gerçek veritabanında test eder.
 */
import { and, asc, count, desc, eq, gt, gte, inArray, lt, sql } from 'drizzle-orm';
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
  /** Abonelik durumu; "locked" = deneme bitti veya abonelik iptal (veriler okunur, yeni işlem yapılamaz) */
  subscriptionStatus: 'trialing' | 'active' | 'past_due' | 'canceled' | 'manual';
  periodEnd: Date | null;
  locked: boolean;
};

/** Abonelik aktif değilken: mevcut veriler görünür, yeni iş başlatılamaz. */
export const LOCKED_LIMITS: s.PlanLimits = { sites: 0, aiArticlesPerMonth: 0, keywordResearch: false, competitors: false, searchConsole: false, pdfReports: false, aiVisibility: false, prioritySupport: false };

export const TRIAL_DAYS = () => Math.max(0, Number(process.env.TRIAL_DAYS ?? 14) || 0);

export function isLocked(isPlatformAdmin: boolean, status: string | null, periodEnd: Date | null, now = new Date()) {
  if (isPlatformAdmin) return false;
  if (!status || status === 'canceled') return true;
  if (status === 'trialing') return !periodEnd || periodEnd.getTime() < now.getTime();
  // past_due: Stripe ödemeyi yeniden dener; bu sürede erişim açık kalır (sayfada uyarı gösterilir)
  return false;
}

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
    // Yeni müşteri: TRIAL_DAYS gün PRO deneme (0 = deneme yok, hemen ödeme gerekir)
    await tx.insert(s.subscriptions).values({
      organizationId: org.id,
      planCode: first ? 'business' : 'pro',
      status: first ? 'manual' : 'trialing',
      currentPeriodEnd: first ? null : new Date(Date.now() + TRIAL_DAYS() * 86_400_000),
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
      status: s.subscriptions.status,
      periodEnd: s.subscriptions.currentPeriodEnd,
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
  const locked = isLocked(r.isPlatformAdmin, r.status, r.periodEnd);
  return {
    userId,
    organizationId: r.organizationId,
    organizationName: r.organizationName,
    role: r.role,
    isPlatformAdmin: r.isPlatformAdmin,
    planCode: r.planCode ?? 'basic',
    limits: locked ? LOCKED_LIMITS : r.limits ?? fallback,
    subscriptionStatus: r.status ?? 'canceled',
    periodEnd: r.periodEnd ?? null,
    locked,
  };
}

export type StartCrawlResult =
  | { ok: true; crawlId: string }
  | { ok: false; error: 'not_found' | 'already_running' | 'daily_limit' | 'locked' };

/** Yönetici olmayan organizasyonlar için günlük analiz limiti */
export const DAILY_CRAWL_LIMIT = 5;

export type ContentPatch = {
  title?: string; metaTitle?: string | null; metaDescription?: string | null; slug?: string | null;
  bodyMarkdown?: string; reviewNotes?: string | null; faq?: { q: string; a: string }[];
};

export type NewContent = {
  siteId: string; title: string; metaTitle: string; metaDescription: string; slug: string; language: string;
  targetKeyword: string; topic: string; tone: string; bodyMarkdown: string; faq: { q: string; a: string }[];
  internalLinks: { url: string; anchor: string; reason?: string }[]; relatedKeywords: string[]; warnings: string[];
  wordCount: number; aiProvider: string;
};

export type SaveKeyword = {
  keyword: string; searchVolume: number | null; difficulty: number | null; intent: string | null;
  cpc: number | null; competition: number | null; groupName: string | null; dataSource: string | null;
};

export type AddSiteResult =
  | { ok: true; site: typeof s.sites.$inferSelect }
  | { ok: false; error: UrlError | 'duplicate' | 'limit' };

/** Sadece verilen organizasyonun verisine erişebilen depo. */
export function tenantRepo(db: DB, ctx: Pick<UserContext, 'organizationId' | 'userId' | 'limits' | 'isPlatformAdmin'> & { locked?: boolean }) {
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

    crawls: {
      start: async (siteId: string): Promise<StartCrawlResult> => {
        const [site] = await db.select({ id: s.sites.id }).from(s.sites).where(and(eq(s.sites.id, siteId), eq(s.sites.organizationId, org))).limit(1);
        if (!site) return { ok: false, error: 'not_found' };
        if (ctx.locked) return { ok: false, error: 'locked' };
        const active = await db.select({ id: s.crawls.id }).from(s.crawls)
          .where(and(eq(s.crawls.siteId, siteId), eq(s.crawls.organizationId, org), inArray(s.crawls.status, ['queued', 'running']))).limit(1);
        if (active.length) return { ok: false, error: 'already_running' };
        if (!ctx.isPlatformAdmin) {
          const [{ n }] = await db.select({ n: count() }).from(s.crawls)
            .where(and(eq(s.crawls.organizationId, org), gte(s.crawls.createdAt, new Date(Date.now() - 24 * 3600_000))));
          if (Number(n) >= DAILY_CRAWL_LIMIT) return { ok: false, error: 'daily_limit' };
        }
        const [c] = await db.insert(s.crawls).values({
          organizationId: org, siteId, status: 'queued', requestedBy: ctx.userId, maxPages: ctx.isPlatformAdmin ? 200 : 50,
        }).returning({ id: s.crawls.id });
        await db.insert(s.auditLogs).values({ organizationId: org, userId: ctx.userId, action: 'crawl.started', target: siteId });
        return { ok: true, crawlId: c.id };
      },

      list: (limit = 30) => db
        .select({
          id: s.crawls.id, status: s.crawls.status, score: s.crawls.score, pagesCrawled: s.crawls.pagesCrawled, error: s.crawls.error,
          createdAt: s.crawls.createdAt, finishedAt: s.crawls.finishedAt, siteId: s.crawls.siteId, domain: s.sites.domain, siteName: s.sites.name,
        })
        .from(s.crawls).innerJoin(s.sites, eq(s.sites.id, s.crawls.siteId))
        .where(eq(s.crawls.organizationId, org))
        .orderBy(desc(s.crawls.createdAt)).limit(limit),

      get: async (id: string) => {
        const [crawl] = await db.select().from(s.crawls).where(and(eq(s.crawls.id, id), eq(s.crawls.organizationId, org))).limit(1);
        if (!crawl) return null;
        const [site] = await db.select().from(s.sites).where(and(eq(s.sites.id, crawl.siteId), eq(s.sites.organizationId, org))).limit(1);
        const issues = await db.select().from(s.issues).where(and(eq(s.issues.crawlId, id), eq(s.issues.organizationId, org)));
        const pages = await db.select().from(s.pages).where(and(eq(s.pages.crawlId, id), eq(s.pages.organizationId, org))).orderBy(asc(s.pages.url));
        const previous = await db.select({ score: s.crawls.score, finishedAt: s.crawls.finishedAt }).from(s.crawls)
          .where(and(eq(s.crawls.siteId, crawl.siteId), eq(s.crawls.organizationId, org), eq(s.crawls.status, 'done'), gt(s.crawls.score, 0), lt(s.crawls.createdAt, crawl.createdAt)))
          .orderBy(desc(s.crawls.createdAt)).limit(1);
        return { crawl, site, issues, pages, previousScore: previous[0]?.score ?? null };
      },
    },

    content: {
      list: () => db
        .select({
          id: s.contents.id, title: s.contents.title, status: s.contents.status, language: s.contents.language,
          targetKeyword: s.contents.targetKeyword, wordCount: s.contents.wordCount, updatedAt: s.contents.updatedAt,
          siteName: s.sites.name, siteId: s.contents.siteId,
        })
        .from(s.contents).innerJoin(s.sites, eq(s.sites.id, s.contents.siteId))
        .where(and(eq(s.contents.organizationId, org), sql`${s.contents.status} <> 'archived'`))
        .orderBy(desc(s.contents.updatedAt)),

      get: async (id: string) => {
        const [row] = await db.select().from(s.contents).where(and(eq(s.contents.id, id), eq(s.contents.organizationId, org))).limit(1);
        if (!row) return null;
        const [site] = await db.select().from(s.sites).where(and(eq(s.sites.id, row.siteId), eq(s.sites.organizationId, org))).limit(1);
        return { content: row, site: site ?? null };
      },

      /** Bu ay üretilen AI içerik sayısı (paket limiti için) */
      aiThisMonth: async () => {
        const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
        const [{ n }] = await db.select({ n: count() }).from(s.contents)
          .where(and(eq(s.contents.organizationId, org), eq(s.contents.aiGenerated, true), gte(s.contents.createdAt, start)));
        return Number(n);
      },

      create: async (c: NewContent) => {
        const [site] = await db.select({ id: s.sites.id }).from(s.sites).where(and(eq(s.sites.id, c.siteId), eq(s.sites.organizationId, org))).limit(1);
        if (!site) return null;
        const [row] = await db.insert(s.contents).values({
          ...c, organizationId: org, status: 'draft', aiGenerated: true, createdBy: ctx.userId,
        }).returning({ id: s.contents.id });
        await db.insert(s.auditLogs).values({ organizationId: org, userId: ctx.userId, action: 'content.generated', target: row.id });
        return row.id;
      },

      update: async (id: string, patch: ContentPatch) => {
        const res = await db.update(s.contents).set({ ...patch, updatedAt: new Date() })
          .where(and(eq(s.contents.id, id), eq(s.contents.organizationId, org), inArray(s.contents.status, ['draft', 'approved'])))
          .returning({ id: s.contents.id, status: s.contents.status });
        // Onaylanmış içerik değişirse tekrar taslağa düşer: onaysız metin onaylı görünmesin
        if (res[0]?.status === 'approved') {
          await db.update(s.contents).set({ status: 'draft', approvedBy: null, approvedAt: null }).where(eq(s.contents.id, id));
        }
        return res.length > 0;
      },

      setStatus: async (id: string, status: 'draft' | 'approved' | 'archived') => {
        const patch = status === 'approved'
          ? { status, approvedBy: ctx.userId, approvedAt: new Date() }
          : { status, approvedBy: null, approvedAt: null };
        const res = await db.update(s.contents).set({ ...patch, updatedAt: new Date() })
          .where(and(eq(s.contents.id, id), eq(s.contents.organizationId, org))).returning({ id: s.contents.id });
        if (res.length) await db.insert(s.auditLogs).values({ organizationId: org, userId: ctx.userId, action: `content.${status}`, target: id });
        return res.length > 0;
      },
    },

    keywords: {
      list: (siteId?: string) => db
        .select({
          id: s.keywords.id, keyword: s.keywords.keyword, searchVolume: s.keywords.searchVolume, difficulty: s.keywords.difficulty,
          intent: s.keywords.intent, cpc: s.keywords.cpc, groupName: s.keywords.groupName, dataSource: s.keywords.dataSource,
          tracked: s.keywords.tracked, location: s.keywords.location, language: s.keywords.language, siteId: s.keywords.siteId,
          siteName: s.sites.name, dataUpdatedAt: s.keywords.dataUpdatedAt,
        })
        .from(s.keywords).innerJoin(s.sites, eq(s.sites.id, s.keywords.siteId))
        .where(and(eq(s.keywords.organizationId, org), siteId ? eq(s.keywords.siteId, siteId) : sql`true`))
        .orderBy(desc(s.keywords.tracked), sql`${s.keywords.searchVolume} desc nulls last`, asc(s.keywords.keyword)),

      save: async (siteId: string, location: string, language: string, items: SaveKeyword[]) => {
        const [site] = await db.select({ id: s.sites.id }).from(s.sites).where(and(eq(s.sites.id, siteId), eq(s.sites.organizationId, org))).limit(1);
        if (!site || !items.length) return 0;
        const rows = items.slice(0, 300).map((k) => ({
          organizationId: org, siteId, location, language, keyword: k.keyword.trim().toLowerCase().slice(0, 120),
          searchVolume: k.searchVolume, difficulty: k.difficulty, intent: k.intent, cpc: k.cpc, competition: k.competition,
          groupName: k.groupName, dataSource: k.dataSource, dataUpdatedAt: k.dataSource ? new Date() : null,
        }));
        const res = await db.insert(s.keywords).values(rows).onConflictDoUpdate({
          target: [s.keywords.siteId, s.keywords.keyword, s.keywords.location, s.keywords.language],
          set: {
            // Gerçek veri, veri olmayan kaydın üzerine yazılır; tersi olmaz
            searchVolume: sql`coalesce(excluded.search_volume, ${s.keywords.searchVolume})`,
            difficulty: sql`coalesce(excluded.difficulty, ${s.keywords.difficulty})`,
            intent: sql`coalesce(excluded.intent, ${s.keywords.intent})`,
            cpc: sql`coalesce(excluded.cpc, ${s.keywords.cpc})`,
            competition: sql`coalesce(excluded.competition, ${s.keywords.competition})`,
            dataSource: sql`coalesce(excluded.data_source, ${s.keywords.dataSource})`,
            dataUpdatedAt: sql`coalesce(excluded.data_updated_at, ${s.keywords.dataUpdatedAt})`,
            groupName: sql`coalesce(excluded.group_name, ${s.keywords.groupName})`,
          },
        }).returning({ id: s.keywords.id });
        return res.length;
      },

      remove: async (id: string) => (await db.delete(s.keywords).where(and(eq(s.keywords.id, id), eq(s.keywords.organizationId, org))).returning({ id: s.keywords.id })).length > 0,

      toggleTrack: async (id: string) => (await db.update(s.keywords).set({ tracked: sql`not ${s.keywords.tracked}` })
        .where(and(eq(s.keywords.id, id), eq(s.keywords.organizationId, org))).returning({ id: s.keywords.id })).length > 0,
    },

    /** Bir sitenin son taramasındaki sayfalar (iç link önerileri için) */
    latestPages: async (siteId: string) => {
      const [c] = await db.select({ id: s.crawls.id }).from(s.crawls)
        .where(and(eq(s.crawls.siteId, siteId), eq(s.crawls.organizationId, org), eq(s.crawls.status, 'done'), gt(s.crawls.score, 0)))
        .orderBy(desc(s.crawls.finishedAt)).limit(1);
      if (!c) return [];
      return db.select({ url: s.pages.url, title: s.pages.title }).from(s.pages)
        .where(and(eq(s.pages.crawlId, c.id), eq(s.pages.organizationId, org), eq(s.pages.statusCode, 200)))
        .orderBy(asc(s.pages.url)).limit(60);
    },

    logUsage: (kind: string, amount: number, meta: Record<string, unknown>, costCents?: number) =>
      db.insert(s.usageEvents).values({ organizationId: org, kind, amount, meta, costCents: costCents ?? null }),

    /** Dashboard sayıları. Hepsi gerçek veritabanı kayıtlarından gelir; yoksa 0/null döner. */
    dashboard: async () => {
      const one = async <T>(q: Promise<T[]>) => (await q)[0];
      const [sitesN, openIssues, published, aiContents, trackedKw, gsc] = await Promise.all([
        one(db.select({ n: count() }).from(s.sites).where(eq(s.sites.organizationId, org))),
        one(db.select({ n: count() }).from(s.issues).where(and(eq(s.issues.organizationId, org), eq(s.issues.status, 'open'), sql`${s.issues.severity} <> 'info'`))),
        one(db.select({ n: count() }).from(s.contents).where(and(eq(s.contents.organizationId, org), eq(s.contents.status, 'published')))),
        one(db.select({ n: count() }).from(s.contents).where(and(eq(s.contents.organizationId, org), eq(s.contents.aiGenerated, true)))),
        one(db.select({ n: count() }).from(s.keywords).where(and(eq(s.keywords.organizationId, org), eq(s.keywords.tracked, true)))),
        one(db.select({ n: count() }).from(s.integrations).where(and(eq(s.integrations.organizationId, org), eq(s.integrations.provider, 'google_search_console'), eq(s.integrations.status, 'connected')))),
      ]);
      // Her sitenin son tamamlanan analizinin puanı
      const scored = await db.execute<{ score: number | null }>(sql`
        select distinct on (site_id) score from crawls
        where organization_id = ${org} and status = 'done'
        order by site_id, finished_at desc`);
      const scores = [...scored].map((r) => r.score).filter((v): v is number => v !== null);
      const recentCrawls = await db
        .select({ id: s.crawls.id, status: s.crawls.status, score: s.crawls.score, createdAt: s.crawls.createdAt, domain: s.sites.domain, siteId: s.crawls.siteId })
        .from(s.crawls)
        .innerJoin(s.sites, eq(s.sites.id, s.crawls.siteId))
        .where(eq(s.crawls.organizationId, org))
        .orderBy(desc(s.crawls.createdAt))
        .limit(5);
      const openTasks = await db
        .select({ id: s.tasks.id, title: s.tasks.title, priority: s.tasks.priority, data: s.tasks.data, domain: s.sites.domain })
        .from(s.tasks)
        .innerJoin(s.sites, eq(s.sites.id, s.tasks.siteId))
        .where(and(eq(s.tasks.organizationId, org), eq(s.tasks.status, 'todo')))
        .orderBy(s.tasks.priority, desc(s.tasks.createdAt))
        .limit(6);
      // Search Console (gerçek veri): tüm sitelerin günlük toplamı
      const gscDays = await db.execute<{ key: string; clicks: number; impressions: number; position: number }>(sql`
        select key, sum(clicks)::int as clicks, sum(impressions)::int as impressions,
               coalesce(sum(position * impressions) / nullif(sum(impressions), 0), 0)::float as position
        from gsc_rows where organization_id = ${org} and kind = 'date' group by key order by key`);
      const { comparePeriods } = await import('./tenant-growth');
      const traffic = comparePeriods([...gscDays].map((r) => ({ key: r.key, clicks: Number(r.clicks), impressions: Number(r.impressions), position: Number(r.position) })));
      return {
        traffic,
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
