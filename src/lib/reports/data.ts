/**
 * Aylık rapor verisi. Sadece veritabanındaki gerçek kayıtlardan derlenir; olmayan veri "null" kalır
 * ve raporda "veri yok" olarak gösterilir (tahmin yok).
 */
import { and, asc, desc, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as s from '../../db/schema';
import { totals, type GscTotals } from '../../db/tenant-growth';
import type { Snapshot } from '../competitors/snapshot';

type DB = PostgresJsDatabase<typeof s>;

export function periodRange(period: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) throw new Error('bad_period');
  const start = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
  const prevStart = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 2, 1));
  return { start, end, prevStart };
}

export function previousPeriod(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

const day = (d: Date) => d.toISOString().slice(0, 10);

export type ReportData = {
  site: { name: string; url: string; domain: string };
  period: string;
  generatedAt: string;
  seo: { score: number | null; prevScore: number | null; crawledAt: string | null; open: Record<string, number>; fixed: number; newIssues: number } | null;
  gsc: { current: GscTotals; previous: GscTotals | null; daily: { key: string; clicks: number; impressions: number }[]; topQueries: { key: string; clicks: number; impressions: number; position: number }[]; topPages: { key: string; clicks: number; impressions: number; position: number }[]; queriesNote: string } | null;
  rankings: { keyword: string; source: 'gsc' | 'dataforseo'; start: number | null | undefined; end: number | null | undefined; url: string | null }[];
  content: { created: number; approved: number; published: number; titles: { title: string; status: string }[] };
  changes: { applied: number; byField: Record<string, number>; rolledBack: number; deployed: number };
  competitors: { domain: string; own: boolean; score: number | null; avgWords: number | null; blogPages: number | null }[];
  visibility: { engine: string; checks: number; mentioned: number }[];
  tasks: { title: string; priority: number; n: number | null; code: string | null }[];
};

export async function buildReportData(db: DB, orgId: string, siteId: string, period: string): Promise<ReportData> {
  const { start, end, prevStart } = periodRange(period);
  const [site] = await db.select().from(s.sites).where(and(eq(s.sites.id, siteId), eq(s.sites.organizationId, orgId))).limit(1);
  if (!site) throw new Error('site_missing');
  const org = and(eq(s.crawls.organizationId, orgId), eq(s.crawls.siteId, siteId), eq(s.crawls.status, 'done'));

  // SEO skoru: dönem sonundaki son analiz ve dönem başından önceki son analiz
  const [cur] = await db.select().from(s.crawls).where(and(org, lt(s.crawls.finishedAt, end))).orderBy(desc(s.crawls.finishedAt)).limit(1);
  const [prev] = await db.select().from(s.crawls).where(and(org, lt(s.crawls.finishedAt, start))).orderBy(desc(s.crawls.finishedAt)).limit(1);
  let seo: ReportData['seo'] = null;
  if (cur) {
    const open = await db.select({ severity: s.issues.severity, n: sql<number>`count(*)::int` }).from(s.issues)
      .where(and(eq(s.issues.organizationId, orgId), eq(s.issues.siteId, siteId), eq(s.issues.status, 'open'))).groupBy(s.issues.severity);
    const [fixed] = await db.select({ n: sql<number>`count(*)::int` }).from(s.issues)
      .where(and(eq(s.issues.organizationId, orgId), eq(s.issues.siteId, siteId), eq(s.issues.status, 'fixed'), gte(s.issues.resolvedAt, start), lt(s.issues.resolvedAt, end)));
    const [neu] = await db.select({ n: sql<number>`count(distinct (${s.issues.code}, coalesce(${s.issues.pageUrl}, '')))::int` }).from(s.issues)
      .where(and(eq(s.issues.organizationId, orgId), eq(s.issues.siteId, siteId), gte(s.issues.firstSeenAt, start), lt(s.issues.firstSeenAt, end), sql`${s.issues.severity} <> 'info'`));
    seo = {
      score: cur.score, prevScore: prev?.score ?? null, crawledAt: cur.finishedAt?.toISOString() ?? null,
      open: Object.fromEntries(open.map((o) => [o.severity, Number(o.n)])), fixed: Number(fixed?.n ?? 0), newIssues: Number(neu?.n ?? 0),
    };
  }

  // Search Console
  const dates = await db.select().from(s.gscRows).where(and(eq(s.gscRows.organizationId, orgId), eq(s.gscRows.siteId, siteId), eq(s.gscRows.kind, 'date'),
    gte(s.gscRows.key, day(prevStart)), lt(s.gscRows.key, day(end)))).orderBy(asc(s.gscRows.key));
  const inCur = dates.filter((d) => d.key >= day(start));
  const inPrev = dates.filter((d) => d.key < day(start));
  let gsc: ReportData['gsc'] = null;
  if (inCur.length) {
    const top = async (kind: string) => (await db.select().from(s.gscRows).where(and(eq(s.gscRows.organizationId, orgId), eq(s.gscRows.siteId, siteId), eq(s.gscRows.kind, kind)))
      .orderBy(desc(s.gscRows.clicks), desc(s.gscRows.impressions)).limit(10)).map((r) => ({ key: r.key, clicks: r.clicks, impressions: r.impressions, position: r.position }));
    const anyQ = await db.select({ a: s.gscRows.periodStart, b: s.gscRows.periodEnd }).from(s.gscRows).where(and(eq(s.gscRows.siteId, siteId), eq(s.gscRows.kind, 'query'))).limit(1);
    gsc = {
      current: totals(inCur), previous: inPrev.length >= 20 ? totals(inPrev) : null,
      daily: inCur.map((d) => ({ key: d.key, clicks: d.clicks, impressions: d.impressions })),
      topQueries: await top('query'), topPages: await top('page'), queriesNote: anyQ[0] ? `${anyQ[0].a} – ${anyQ[0].b}` : '',
    };
  }

  // Sıralamalar: dönem içindeki ilk ve son ölçüm (veya dönemden önceki son ölçüm)
  const kws = await db.select().from(s.keywords).where(and(eq(s.keywords.organizationId, orgId), eq(s.keywords.siteId, siteId), eq(s.keywords.tracked, true)));
  const rankings: ReportData['rankings'] = [];
  if (kws.length) {
    const hist = await db.select().from(s.keywordRankings).where(and(eq(s.keywordRankings.organizationId, orgId), inArray(s.keywordRankings.keywordId, kws.map((k) => k.id)), lt(s.keywordRankings.checkedAt, end)))
      .orderBy(asc(s.keywordRankings.checkedAt));
    for (const k of kws) for (const source of ['dataforseo', 'gsc'] as const) {
      const h = hist.filter((x) => x.keywordId === k.id && x.source === source);
      if (!h.length) continue;
      const last = h[h.length - 1];
      const before = [...h].reverse().find((x) => x.checkedAt < start);
      const first = before ?? h.find((x) => x.checkedAt >= start);
      if (last.checkedAt < start) continue; // bu dönemde ölçüm yok
      rankings.push({ keyword: k.keyword, source, start: first && first !== last ? first.position : undefined, end: last.position, url: last.rankingUrl });
    }
  }

  // İçerik
  const cs = await db.select({ title: s.contents.title, status: s.contents.status, createdAt: s.contents.createdAt, approvedAt: s.contents.approvedAt, publishedAt: s.contents.publishedAt })
    .from(s.contents).where(and(eq(s.contents.organizationId, orgId), eq(s.contents.siteId, siteId)));
  const inP = (d: Date | null) => Boolean(d && d >= start && d < end);
  const content = {
    created: cs.filter((c) => inP(c.createdAt)).length, approved: cs.filter((c) => inP(c.approvedAt)).length, published: cs.filter((c) => inP(c.publishedAt)).length,
    titles: cs.filter((c) => inP(c.createdAt) || inP(c.publishedAt)).slice(0, 10).map((c) => ({ title: c.title, status: c.status })),
  };

  // Sitede yapılan (onaylı) değişiklikler
  const ch = await db.select({ field: s.siteChanges.field, status: s.siteChanges.status, appliedAt: s.siteChanges.appliedAt, rolledBackAt: s.siteChanges.rolledBackAt })
    .from(s.siteChanges).where(and(eq(s.siteChanges.organizationId, orgId), eq(s.siteChanges.siteId, siteId)));
  const applied = ch.filter((c) => (c.status === 'applied' || c.status === 'rolled_back') && inP(c.appliedAt));
  const byField: Record<string, number> = {};
  for (const c of applied) byField[c.field] = (byField[c.field] ?? 0) + 1;
  const runs = await db.select({ deployedAt: s.fixRuns.deployedAt }).from(s.fixRuns).where(and(eq(s.fixRuns.organizationId, orgId), eq(s.fixRuns.siteId, siteId)));
  const changes = { applied: applied.length, byField, rolledBack: ch.filter((c) => inP(c.rolledBackAt)).length, deployed: runs.filter((r) => inP(r.deployedAt)).length };

  // Rakipler (son tarama)
  const comps = await db.select().from(s.competitors).where(and(eq(s.competitors.organizationId, orgId), eq(s.competitors.siteId, siteId))).orderBy(desc(s.competitors.isOwn));
  const competitors = comps.filter((c) => c.lastSnapshot && c.lastCheckedAt && c.lastCheckedAt < end).map((c) => {
    const sn = c.lastSnapshot as unknown as Snapshot;
    return { domain: c.domain, own: c.isOwn, score: sn.score ?? null, avgWords: sn.avgWords ?? null, blogPages: sn.blogPages ?? null };
  });

  // AI görünürlük
  const vis = await db.select({ engine: s.visibilityResults.engine, n: sql<number>`count(*)::int`, m: sql<number>`count(*) filter (where ${s.visibilityResults.mentioned})::int` })
    .from(s.visibilityResults).innerJoin(s.visibilityPrompts, eq(s.visibilityPrompts.id, s.visibilityResults.promptId))
    .where(and(eq(s.visibilityResults.organizationId, orgId), eq(s.visibilityPrompts.siteId, siteId), gte(s.visibilityResults.checkedAt, start), lt(s.visibilityResults.checkedAt, end)))
    .groupBy(s.visibilityResults.engine);

  const tasks = await db.select({ title: s.tasks.title, priority: s.tasks.priority, data: s.tasks.data }).from(s.tasks)
    .where(and(eq(s.tasks.organizationId, orgId), eq(s.tasks.siteId, siteId), eq(s.tasks.status, 'todo'), lte(s.tasks.priority, 3))).orderBy(s.tasks.priority).limit(6);

  return {
    site: { name: site.name, url: site.url, domain: site.domain }, period, generatedAt: new Date().toISOString(),
    seo, gsc, rankings, content, changes, competitors,
    visibility: vis.map((v) => ({ engine: v.engine, checks: Number(v.n), mentioned: Number(v.m) })),
    tasks: tasks.map((t) => ({ title: t.title, priority: t.priority, n: t.data?.n ?? null, code: t.data?.code ?? null })),
  };
}
