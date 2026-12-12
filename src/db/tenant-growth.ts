/**
 * Aşama 4 veri katmanı: Search Console, sıralama takibi, rakipler.
 * Her sorgu organizationId ile sınırlıdır (firmalar birbirinin verisini göremez).
 */
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as s from './schema';
import type { UserContext } from './tenant';
import { normalizeSiteUrl } from '../lib/url';
import { decryptJson } from '../lib/crypto';
import { revokeToken } from '../lib/google/gsc';
import { enqueue, type JobType } from '../lib/jobs/queue';

type DB = PostgresJsDatabase<typeof s>;
type Ctx = Pick<UserContext, 'organizationId' | 'userId' | 'limits' | 'isPlatformAdmin'>;

export const MAX_COMPETITORS = 5;

export type GscTotals = { clicks: number; impressions: number; ctr: number | null; position: number | null; days: number };

export function totals(rows: { clicks: number; impressions: number; position: number }[]): GscTotals {
  const clicks = rows.reduce((a, r) => a + r.clicks, 0);
  const impressions = rows.reduce((a, r) => a + r.impressions, 0);
  // Ortalama pozisyon: gösterim ağırlıklı (Search Console ile aynı mantık)
  const pos = impressions ? rows.reduce((a, r) => a + r.position * r.impressions, 0) / impressions : null;
  return { clicks, impressions, ctr: impressions ? clicks / impressions : null, position: pos === null ? null : Math.round(pos * 10) / 10, days: rows.length };
}

/** Son 28 gün ile önceki 28 gün (veri olan son güne göre). */
export function comparePeriods(dates: { key: string; clicks: number; impressions: number; position: number }[]) {
  const sorted = [...dates].sort((a, b) => a.key.localeCompare(b.key));
  if (!sorted.length) return null;
  const last = new Date(`${sorted[sorted.length - 1].key}T00:00:00Z`).getTime();
  const dayMs = 86_400_000;
  const cur = sorted.filter((d) => last - new Date(`${d.key}T00:00:00Z`).getTime() < 28 * dayMs);
  const prev = sorted.filter((d) => { const x = last - new Date(`${d.key}T00:00:00Z`).getTime(); return x >= 28 * dayMs && x < 56 * dayMs; });
  return { current: totals(cur), previous: prev.length ? totals(prev) : null, series: cur, lastDate: sorted[sorted.length - 1].key };
}

export function growthRepo(db: DB, ctx: Ctx) {
  const org = ctx.organizationId;
  const ownSite = async (siteId: string) => {
    const [site] = await db.select().from(s.sites).where(and(eq(s.sites.id, siteId), eq(s.sites.organizationId, org))).limit(1);
    return site ?? null;
  };
  const gscInteg = async (siteId: string) => {
    const [i] = await db.select().from(s.integrations).where(and(
      eq(s.integrations.organizationId, org), eq(s.integrations.siteId, siteId), eq(s.integrations.provider, 'google_search_console'),
    )).limit(1);
    return i ?? null;
  };
  const lastJob = async (siteId: string, type: JobType) => {
    const [j] = await db.select({ status: s.jobs.status, error: s.jobs.error, createdAt: s.jobs.createdAt, finishedAt: s.jobs.finishedAt, result: s.jobs.result })
      .from(s.jobs).where(and(eq(s.jobs.organizationId, org), eq(s.jobs.siteId, siteId), eq(s.jobs.type, type)))
      .orderBy(desc(s.jobs.createdAt)).limit(1);
    return j ?? null;
  };
  const queue = async (siteId: string, type: JobType, payload?: Record<string, unknown>) => {
    const site = await ownSite(siteId);
    if (!site) return { error: 'invalid' as const };
    const id = await enqueue(db, { organizationId: org, siteId: site.id, type, payload });
    return id ? { ok: true as const } : { error: 'already_queued' as const };
  };

  return {
    lastJob,

    gsc: {
      /** Bağlantı durumu. Token'lar asla dışarı verilmez. */
      status: async (siteId: string) => {
        const i = await gscInteg(siteId);
        if (!i) return null;
        const m = (i.meta ?? {}) as Record<string, unknown>;
        return {
          status: i.status, property: (m.property as string | null) ?? null, properties: (m.properties as string[] | undefined) ?? [],
          lastSyncAt: (m.lastSyncAt as string | undefined) ?? null, lastError: (m.lastError as string | null | undefined) ?? null,
          connectedBy: (m.connectedBy as string | undefined) ?? null,
          sitemaps: (m.sitemaps as { path: string; lastDownloaded: string | null; errors: number; warnings: number; submitted: number | null; isPending: boolean }[] | null | undefined) ?? null,
        };
      },
      setProperty: async (siteId: string, property: string) => {
        const i = await gscInteg(siteId);
        if (!i) return { error: 'invalid' as const };
        const m = (i.meta ?? {}) as Record<string, unknown>;
        const list = (m.properties as string[] | undefined) ?? [];
        if (!list.includes(property)) return { error: 'invalid' as const };
        await db.update(s.integrations).set({ meta: { ...m, property, lastError: null }, status: 'connected', updatedAt: new Date() }).where(eq(s.integrations.id, i.id));
        await db.delete(s.gscRows).where(and(eq(s.gscRows.organizationId, org), eq(s.gscRows.siteId, siteId)));
        await enqueue(db, { organizationId: org, siteId, type: 'gsc_sync' });
        return { ok: true as const };
      },
      sync: (siteId: string) => queue(siteId, 'gsc_sync'),
      disconnect: async (siteId: string) => {
        const i = await gscInteg(siteId);
        if (!i) return;
        if (i.encryptedCredentials) {
          try {
            const { refreshToken } = decryptJson<{ refreshToken: string }>(i.encryptedCredentials, process.env.ENCRYPTION_KEY ?? '');
            await revokeToken(refreshToken);
          } catch { /* token zaten geçersiz olabilir */ }
        }
        await db.delete(s.integrations).where(eq(s.integrations.id, i.id));
        await db.delete(s.gscRows).where(and(eq(s.gscRows.organizationId, org), eq(s.gscRows.siteId, siteId)));
        await db.insert(s.auditLogs).values({ organizationId: org, userId: ctx.userId, action: 'gsc.disconnected', target: siteId });
      },
      data: async (siteId: string) => {
        const rows = await db.select().from(s.gscRows).where(and(eq(s.gscRows.organizationId, org), eq(s.gscRows.siteId, siteId)));
        const by = (k: string) => rows.filter((r) => r.kind === k);
        const top = (k: string) => by(k).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 50);
        return { periods: comparePeriods(by('date')), queries: top('query'), pages: top('page'), queryCount: by('query').length };
      },
    },

    rankings: {
      /** Takip edilen kelimeler + her kaynaktan son ölçüm, 7 gün önceki ölçüm ve geçmiş. */
      list: async (siteId: string) => {
        const kws = await db.select().from(s.keywords)
          .where(and(eq(s.keywords.organizationId, org), eq(s.keywords.siteId, siteId), eq(s.keywords.tracked, true)))
          .orderBy(sql`${s.keywords.searchVolume} desc nulls last`, asc(s.keywords.keyword));
        if (!kws.length) return [];
        const since = new Date(Date.now() - 90 * 86_400_000);
        const hist = await db.select().from(s.keywordRankings)
          .where(and(eq(s.keywordRankings.organizationId, org), inArray(s.keywordRankings.keywordId, kws.map((k) => k.id)), gte(s.keywordRankings.checkedAt, since)))
          .orderBy(asc(s.keywordRankings.checkedAt));
        const weekAgo = Date.now() - 6.5 * 86_400_000;
        return kws.map((k) => {
          const mine = hist.filter((h) => h.keywordId === k.id);
          const src = (source: string) => {
            const h = mine.filter((x) => x.source === source);
            if (!h.length) return null;
            const last = h[h.length - 1];
            const before = [...h].reverse().find((x) => x.checkedAt.getTime() <= weekAgo) ?? null;
            return {
              position: last.position, url: last.rankingUrl, checkedAt: last.checkedAt, data: last.data,
              previous: before ? before.position : undefined,
              history: h.map((x) => ({ t: x.checkedAt.getTime(), p: x.position })),
            };
          };
          return { id: k.id, keyword: k.keyword, location: k.location, language: k.language, searchVolume: k.searchVolume, gsc: src('gsc'), serp: src('dataforseo') };
        });
      },
      checkNow: (siteId: string) => queue(siteId, 'rank_check'),
    },

    competitors: {
      list: async (siteId: string) => db.select().from(s.competitors)
        .where(and(eq(s.competitors.organizationId, org), eq(s.competitors.siteId, siteId)))
        .orderBy(desc(s.competitors.isOwn), asc(s.competitors.createdAt)),
      add: async (siteId: string, input: string, name?: string) => {
        const site = await ownSite(siteId);
        if (!site) return { error: 'invalid' as const };
        if (!ctx.limits.competitors && !ctx.isPlatformAdmin) return { error: 'plan' as const };
        const check = normalizeSiteUrl(input);
        if (!check.ok) return { error: check.error };
        const bare = (h: string) => h.replace(/^www\./, '');
        if (bare(check.domain) === bare(site.domain)) return { error: 'own_domain' as const };
        const n = await db.select({ n: sql<number>`count(*)` }).from(s.competitors)
          .where(and(eq(s.competitors.siteId, site.id), eq(s.competitors.isOwn, false)));
        if (Number(n[0].n) >= MAX_COMPETITORS) return { error: 'limit' as const };
        const rows = await db.insert(s.competitors).values({ organizationId: org, siteId: site.id, domain: check.domain, name: name?.trim() || null })
          .onConflictDoNothing().returning({ id: s.competitors.id });
        if (!rows.length) return { error: 'exists' as const };
        await db.insert(s.auditLogs).values({ organizationId: org, userId: ctx.userId, action: 'competitor.added', target: check.domain });
        await enqueue(db, { organizationId: org, siteId: site.id, type: 'competitor_check' });
        return { ok: true as const };
      },
      remove: async (id: string) => {
        await db.delete(s.competitors).where(and(eq(s.competitors.id, id), eq(s.competitors.organizationId, org), eq(s.competitors.isOwn, false)));
      },
      checkNow: (siteId: string) => queue(siteId, 'competitor_check'),
      keywordsNow: (siteId: string, location: string, language: string) => queue(siteId, 'competitor_keywords', { location, language }),
    },
  };
}
