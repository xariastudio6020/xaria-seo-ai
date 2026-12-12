/**
 * Arka plan işleri: Search Console eşitleme, sıralama kontrolü, rakip tarama, rakip kelimeleri.
 * Hepsi organizationId ile sınırlıdır; bir iş başka firmanın verisine dokunamaz.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as s from '../../db/schema';
import { decryptJson } from '../crypto';
import { accessToken, day, GoogleError, listSitemaps, searchAnalytics, type FetchLike as GFetch } from '../google/gsc';
import { checkRank, rankedKeywords } from '../keywords/serp';
import { DfsError } from '../keywords/dataforseo';
import { crawlSite } from '../crawler/crawl';
import { createFetcher, type FetcherOptions } from '../crawler/safe-fetch';
import { runPageSpeed, type PageSpeedResult } from '../analyzer/pagespeed';
import { buildSnapshot, COMPARE_PAGES } from '../competitors/snapshot';
import { enqueue } from './queue';
import { wpApply, wpRollback, wpScan, WpJobError, type WpOptions } from '../wordpress/ops';
import { buildReportData } from '../reports/data';
import { renderReportPdf, type ReportLang } from '../reports/pdf';
import { analyzeAnswer, ask, EngineError, engines } from '../visibility/engines';


type DB = PostgresJsDatabase<typeof s>;
type Job = typeof s.jobs.$inferSelect;

export type HandlerOptions = {
  env?: Record<string, string | undefined>;
  googleFetch?: GFetch;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  dfsFetch?: any;
  fetcher?: FetcherOptions;
  pagespeed?: (url: string) => Promise<PageSpeedResult>;
  /** Testler için: rakip alan adından taranacak adres */
  competitorUrl?: (domain: string) => string;
};

/** Hata kodu + tekrar denensin mi */
export class JobError extends Error {
  constructor(public code: string, public retry = false) { super(code); }
}

export const MAX_TRACKED_PER_SITE = 100;

async function siteOf(db: DB, job: Job) {
  if (!job.siteId) throw new JobError('site_missing');
  const [site] = await db.select().from(s.sites).where(and(eq(s.sites.id, job.siteId), eq(s.sites.organizationId, job.organizationId))).limit(1);
  if (!site) throw new JobError('site_missing');
  return site;
}

const startOfDay = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d; };

/* ------------------------------------------------------------ Search Console */

export async function gscSync(db: DB, job: Job, o: HandlerOptions = {}) {
  const env = o.env ?? process.env;
  const site = await siteOf(db, job);
  const [integ] = await db.select().from(s.integrations).where(and(
    eq(s.integrations.organizationId, job.organizationId), eq(s.integrations.siteId, site.id), eq(s.integrations.provider, 'google_search_console'),
  )).limit(1);
  if (!integ || !integ.encryptedCredentials) throw new JobError('not_connected');
  const meta = (integ.meta ?? {}) as Record<string, unknown>;
  const property = typeof meta.property === 'string' ? meta.property : null;
  if (!property) throw new JobError('no_property');

  const setMeta = (m: Record<string, unknown>, status: 'connected' | 'error' | 'revoked' = 'connected') =>
    db.update(s.integrations).set({ status, meta: { ...meta, ...m }, updatedAt: new Date() }).where(eq(s.integrations.id, integ.id));

  try {
    const { refreshToken } = decryptJson<{ refreshToken: string }>(integ.encryptedCredentials, env.ENCRYPTION_KEY ?? '');
    const go = { env, fetch: o.googleFetch };
    const token = await accessToken(refreshToken, go);
    const end = day(-1);
    const [dates, queries, pages, q7, sitemaps] = await Promise.all([
      searchAnalytics(token, property, { startDate: day(-90), endDate: end, dimensions: ['date'], rowLimit: 200 }, go),
      searchAnalytics(token, property, { startDate: day(-28), endDate: end, dimensions: ['query'], rowLimit: 1000 }, go),
      searchAnalytics(token, property, { startDate: day(-28), endDate: end, dimensions: ['page'], rowLimit: 500 }, go),
      searchAnalytics(token, property, { startDate: day(-7), endDate: end, dimensions: ['query'], rowLimit: 5000 }, go),
      listSitemaps(token, property, go).catch(() => null),
    ]);

    const base = { organizationId: job.organizationId, siteId: site.id };
    const rows = [
      ...dates.map((r) => ({ ...base, kind: 'date', ...r, periodStart: r.key, periodEnd: r.key })),
      ...queries.map((r) => ({ ...base, kind: 'query', ...r, periodStart: day(-28), periodEnd: end })),
      ...pages.map((r) => ({ ...base, kind: 'page', ...r, periodStart: day(-28), periodEnd: end })),
      ...q7.map((r) => ({ ...base, kind: 'query7', ...r, periodStart: day(-7), periodEnd: end })),
    ];

    // Takip edilen kelimeler: son 7 günde Search Console'da görünenlerin ortalama pozisyonu
    const tracked = await db.select().from(s.keywords).where(and(eq(s.keywords.siteId, site.id), eq(s.keywords.organizationId, job.organizationId), eq(s.keywords.tracked, true)));
    const q7map = new Map(q7.map((r) => [r.key.trim().toLowerCase(), r]));
    const rankRows = tracked.flatMap((k) => {
      const r = q7map.get(k.keyword.trim().toLowerCase());
      return r ? [{
        organizationId: job.organizationId, keywordId: k.id, source: 'gsc', position: Math.round(r.position * 10) / 10, rankingUrl: null,
        data: { clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, from: day(-7), to: end },
      }] : [];
    });

    await db.transaction(async (tx) => {
      await tx.delete(s.gscRows).where(and(eq(s.gscRows.siteId, site.id), eq(s.gscRows.organizationId, job.organizationId)));
      for (let i = 0; i < rows.length; i += 500) await tx.insert(s.gscRows).values(rows.slice(i, i + 500));
      if (tracked.length) {
        await tx.delete(s.keywordRankings).where(and(
          inArray(s.keywordRankings.keywordId, tracked.map((k) => k.id)), eq(s.keywordRankings.source, 'gsc'), gte(s.keywordRankings.checkedAt, startOfDay()),
        ));
      }
      if (rankRows.length) await tx.insert(s.keywordRankings).values(rankRows);
    });
    await setMeta({ lastSyncAt: new Date().toISOString(), lastError: null, sitemaps, counts: { dates: dates.length, queries: queries.length, pages: pages.length } });
    return { dates: dates.length, queries: queries.length, pages: pages.length, trackedFound: rankRows.length };
  } catch (e) {
    if (e instanceof GoogleError) {
      await setMeta({ lastError: e.code, lastErrorAt: new Date().toISOString() }, e.code === 'revoked' ? 'revoked' : 'error');
      throw new JobError(`google_${e.code}`, e.code === 'provider_error' || e.code === 'quota');
    }
    throw e;
  }
}

/* ------------------------------------------------------------ Sıralama (DataForSEO) */

export async function rankCheck(db: DB, job: Job, o: HandlerOptions = {}) {
  const env = o.env ?? process.env;
  const site = await siteOf(db, job);
  const host = new URL(site.url).hostname;
  const tracked = await db.select().from(s.keywords)
    .where(and(eq(s.keywords.siteId, site.id), eq(s.keywords.organizationId, job.organizationId), eq(s.keywords.tracked, true)))
    .orderBy(asc(s.keywords.createdAt)).limit(MAX_TRACKED_PER_SITE);
  if (!tracked.length) return { checked: 0 };

  let checked = 0; let found = 0; let cost = 0;
  let fatal: DfsError | null = null;
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(3, tracked.length) }, async () => {
    while (i < tracked.length && !fatal) {
      const k = tracked[i++];
      try {
        const r = await checkRank(k.keyword, host, k.location, k.language, { env, fetchImpl: o.dfsFetch });
        cost += r.cost; checked++; if (r.position !== null) found++;
        await db.transaction(async (tx) => {
          await tx.delete(s.keywordRankings).where(and(eq(s.keywordRankings.keywordId, k.id), eq(s.keywordRankings.source, 'dataforseo'), gte(s.keywordRankings.checkedAt, startOfDay())));
          await tx.insert(s.keywordRankings).values({
            organizationId: job.organizationId, keywordId: k.id, source: 'dataforseo', position: r.position, rankingUrl: r.url,
            data: { location: k.location, language: k.language, depth: r.checkedDepth },
          });
        });
      } catch (e) {
        if (e instanceof DfsError && (e.code === 'auth' || e.code === 'no_credit' || e.code === 'not_configured')) fatal = e;
        // tek kelimedeki geçici hata diğerlerini durdurmaz
      }
    }
  }));
  if (checked) {
    await db.insert(s.usageEvents).values({ organizationId: job.organizationId, kind: 'dataforseo_call', amount: checked, costCents: Math.round(cost * 10000) / 100, meta: { purpose: 'rank_check', siteId: site.id } });
  }
  if (fatal) throw new JobError(`dfs_${(fatal as DfsError).code}`);
  if (!checked) throw new JobError('dfs_provider_error', true);
  return { checked, found, costUsd: Math.round(cost * 10000) / 10000 };
}

/* ------------------------------------------------------------ Rakipler */

/** Kendi siteyi karşılaştırma tabanı olarak competitors tablosunda tutar (isOwn). */
export async function ensureOwnRow(db: DB, organizationId: string, site: typeof s.sites.$inferSelect) {
  await db.insert(s.competitors).values({ organizationId, siteId: site.id, domain: site.domain, name: site.name, isOwn: true })
    .onConflictDoNothing();
  const [row] = await db.select().from(s.competitors).where(and(eq(s.competitors.siteId, site.id), eq(s.competitors.domain, site.domain))).limit(1);
  return row;
}

export async function competitorCheck(db: DB, job: Job, o: HandlerOptions = {}) {
  const site = await siteOf(db, job);
  await ensureOwnRow(db, job.organizationId, site);
  const list = await db.select().from(s.competitors)
    .where(and(eq(s.competitors.siteId, site.id), eq(s.competitors.organizationId, job.organizationId)))
    .orderBy(desc(s.competitors.isOwn), asc(s.competitors.createdAt));
  const psi = o.pagespeed ?? runPageSpeed;
  let ok = 0;
  for (const c of list) {
    const url = c.isOwn ? site.url : o.competitorUrl ? o.competitorUrl(c.domain) : `https://${c.domain}/`;
    const fetcher = createFetcher(o.fetcher);
    try {
      const crawl = (u: string) => crawlSite(u, fetcher, { maxPages: COMPARE_PAGES, maxExternalChecks: 0, maxImageChecks: 20 });
      const reachable = (x: Awaited<ReturnType<typeof crawl>>) => Boolean(x.home && x.home.status !== null && x.home.status < 400);
      let r = await crawl(url);
      // Sadece http çalışan rakip siteler için bir deneme daha
      if (!reachable(r) && !c.isOwn && url.startsWith('https://') && r.home?.status == null) r = await crawl(url.replace('https://', 'http://'));
      if (!reachable(r)) throw new Error('homepage_unreachable');
      const ps = await psi(r.home!.finalUrl).catch(() => null);
      const snap = buildSnapshot(r, ps);
      await db.update(s.competitors).set({ lastSnapshot: snap as unknown as Record<string, unknown>, lastCheckedAt: new Date(), lastError: null }).where(eq(s.competitors.id, c.id));
      ok++;
    } catch (e) {
      const msg = e instanceof Error ? e.message.slice(0, 120) : 'error';
      await db.update(s.competitors).set({ lastError: msg, lastCheckedAt: new Date() }).where(eq(s.competitors.id, c.id));
    } finally {
      await fetcher.close();
    }
  }
  return { checked: list.length, ok };
}

export async function competitorKeywords(db: DB, job: Job, o: HandlerOptions = {}) {
  const env = o.env ?? process.env;
  const site = await siteOf(db, job);
  await ensureOwnRow(db, job.organizationId, site);
  const location = String(job.payload.location ?? 'Austria');
  const language = String(job.payload.language ?? 'de');
  const list = await db.select().from(s.competitors).where(and(eq(s.competitors.siteId, site.id), eq(s.competitors.organizationId, job.organizationId)));
  let cost = 0; let n = 0;
  for (const c of list) {
    try {
      const r = await rankedKeywords(c.domain, location, language, 300, { env, fetchImpl: o.dfsFetch });
      cost += r.cost; n++;
      await db.update(s.competitors).set({
        keywordSnapshot: { items: r.items, total: r.total, location, language, fetchedAt: new Date().toISOString() },
        keywordsCheckedAt: new Date(),
      }).where(eq(s.competitors.id, c.id));
    } catch (e) {
      if (e instanceof DfsError && e.code !== 'provider_error') throw new JobError(`dfs_${e.code}`);
    }
  }
  if (n) await db.insert(s.usageEvents).values({ organizationId: job.organizationId, kind: 'dataforseo_call', amount: n, costCents: Math.round(cost * 10000) / 100, meta: { purpose: 'competitor_keywords', siteId: site.id } });
  if (!n) throw new JobError('dfs_provider_error', true);
  return { domains: n, costUsd: Math.round(cost * 10000) / 10000 };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const HANDLERS: Record<string, (db: DB, job: Job, o?: any) => Promise<Record<string, unknown>>> = { gsc_sync: gscSync, rank_check: rankCheck, competitor_check: competitorCheck, competitor_keywords: competitorKeywords };

export async function runJob(db: DB, job: Job, o: MoreOptions = {}) {
  const h = HANDLERS[job.type];
  if (!h) throw new JobError('unknown_type');
  return h(db, job, o);
}

/* ------------------------------------------------------------ Zamanlayıcı */

/**
 * Düzenli işleri kuyruğa koyar. Birden fazla işleyici varsa advisory lock ile tek seferde bir kez.
 * - Search Console: günde bir
 * - Sıralama (DataForSEO, ücretli): RANK_CHECK_INTERVAL_HOURS (varsayılan 24) – sadece "takip" işaretli kelimeler
 * - Rakip tarama: haftada bir (ücretsiz)
 * Rakip kelimeleri (ücretli) otomatik çalışmaz, sadece kullanıcı isteyince.
 */
export async function scheduleDue(rootDb: DB, env: Record<string, string | undefined> = process.env) {
  return rootDb.transaction(async (tx) => {
    const db = tx as unknown as DB;
    const lock = await db.execute<{ ok: boolean }>(sql`select pg_try_advisory_xact_lock(724411) as ok`);
    if (!lock[0]?.ok) return { skipped: true, enqueued: 0 };
    return { skipped: false, enqueued: await scheduleInner(db, env) };
  });
}

async function scheduleInner(db: DB, env: Record<string, string | undefined>) {
  let n = 0;

  const gsc = await db.select({ org: s.integrations.organizationId, siteId: s.integrations.siteId, meta: s.integrations.meta })
    .from(s.integrations).where(and(eq(s.integrations.provider, 'google_search_console'), eq(s.integrations.status, 'connected'), isNotNull(s.integrations.siteId)));
  for (const g of gsc) {
    const m = (g.meta ?? {}) as Record<string, unknown>;
    if (!m.property) continue;
    const last = typeof m.lastSyncAt === 'string' ? Date.parse(m.lastSyncAt) : 0;
    if (Date.now() - last > 20 * 3600_000 && await enqueue(db, { organizationId: g.org, siteId: g.siteId!, type: 'gsc_sync' })) n++;
  }

  if (env.DATAFORSEO_LOGIN?.trim() && env.DATAFORSEO_PASSWORD?.trim()) {
    const hours = Math.max(6, Number(env.RANK_CHECK_INTERVAL_HOURS ?? 24) || 24);
    const due = await db.execute<{ org: string; site_id: string }>(sql`
      select k.organization_id as org, k.site_id from keywords k
      where k.tracked = true
      group by k.organization_id, k.site_id
      having coalesce((select max(r.checked_at) from keyword_rankings r join keywords k2 on k2.id = r.keyword_id
                       where k2.site_id = k.site_id and r.source = 'dataforseo'), 'epoch') < now() - make_interval(hours => ${hours})`);
    for (const d of due) if (await enqueue(db, { organizationId: d.org, siteId: d.site_id, type: 'rank_check' })) n++;
  }

  const comp = await db.execute<{ org: string; site_id: string }>(sql`
    select organization_id as org, site_id from competitors
    group by organization_id, site_id
    having bool_or(not is_own) and coalesce(min(last_checked_at), 'epoch') < now() - interval '7 days'`);
  for (const c of comp) if (await enqueue(db, { organizationId: c.org, siteId: c.site_id, type: 'competitor_check' })) n++;

  // Aylık PDF rapor: ayın ilk 5 gününde, geçen ay için (paket izin veriyorsa ve en az bir analiz varsa)
  const now = new Date();
  if (now.getUTCDate() <= 5) {
    const period = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    const due = await db.execute<{ org: string; site_id: string }>(sql`
      select st.organization_id as org, st.id as site_id from sites st
      join organizations o on o.id = st.organization_id
      left join subscriptions sub on sub.organization_id = o.id
      left join plans p on p.code = sub.plan_code
      where (o.is_platform_admin or ((p.limits->>'pdfReports')::boolean and sub.status in ('active', 'trialing', 'manual')))
        and not exists (select 1 from reports r where r.site_id = st.id and r.period = ${period})
        and exists (select 1 from crawls c where c.site_id = st.id and c.status = 'done')`);
    for (const d of due) if (await enqueue(db, { organizationId: d.org, siteId: d.site_id, type: 'report', payload: { period } })) n++;
  }

  // AI görünürlük: haftada bir (en az bir AI servisi bağlıysa)
  if (engines(env).length) {
    const vis = await db.execute<{ org: string; site_id: string }>(sql`
      select vp.organization_id as org, vp.site_id from visibility_prompts vp
      join organizations o on o.id = vp.organization_id
      left join subscriptions sub on sub.organization_id = o.id
      left join plans p on p.code = sub.plan_code
      where vp.active and (o.is_platform_admin or ((p.limits->>'aiVisibility')::boolean and sub.status in ('active', 'trialing', 'manual')))
      group by vp.organization_id, vp.site_id
      having coalesce((select max(r.checked_at) from visibility_results r join visibility_prompts v2 on v2.id = r.prompt_id where v2.site_id = vp.site_id), 'epoch') < now() - interval '7 days'`);
    for (const v of vis) if (await enqueue(db, { organizationId: v.org, siteId: v.site_id, type: 'visibility_check' })) n++;
  }
  return n;
}

/* ------------------------------------------------------------ Aşama 5–6 işleri */


export type MoreOptions = HandlerOptions & WpOptions & {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  aiVisFetch?: any;
};

async function wrapWp<T>(fn: () => Promise<T>) {
  try { return await fn(); } catch (e) {
    if (e instanceof WpJobError) throw new JobError(e.code, e.retry);
    throw e;
  }
}

export async function reportJob(db: DB, job: Job) {
  const site = await siteOf(db, job);
  const period = String(job.payload.period ?? '');
  if (!/^\d{4}-\d{2}$/.test(period)) throw new JobError('bad_period');
  const lang = (['tr', 'de', 'en'].includes(String(job.payload.language)) ? job.payload.language : ['tr', 'de', 'en'].includes(site.defaultLanguage) ? site.defaultLanguage : 'tr') as ReportLang;
  const data = await buildReportData(db, job.organizationId, site.id, period);
  const pdf = await renderReportPdf(data, lang);
  await db.insert(s.reports).values({ organizationId: job.organizationId, siteId: site.id, period, status: 'done', pdf, data: data as unknown as Record<string, unknown>, language: lang })
    .onConflictDoUpdate({ target: [s.reports.siteId, s.reports.period], set: { status: 'done', pdf, data: data as unknown as Record<string, unknown>, language: lang, createdAt: new Date() } });
  return { period, bytes: pdf.length };
}

export const MAX_PROMPTS_PER_SITE = 20;

export async function visibilityJob(db: DB, job: Job, o: MoreOptions = {}) {
  const env = o.env ?? process.env;
  const site = await siteOf(db, job);
  const list = engines(env);
  if (!list.length) throw new JobError('no_engines');
  const prompts = await db.select().from(s.visibilityPrompts)
    .where(and(eq(s.visibilityPrompts.organizationId, job.organizationId), eq(s.visibilityPrompts.siteId, site.id), eq(s.visibilityPrompts.active, true)))
    .orderBy(asc(s.visibilityPrompts.createdAt)).limit(MAX_PROMPTS_PER_SITE);
  let ok = 0; let failed = 0; let tokens = 0; let lastErr: EngineError | null = null;
  for (const p of prompts) {
    for (const e of list) {
      try {
        const a = await ask(e, p.prompt, { env, fetchImpl: o.aiVisFetch });
        tokens += a.tokens;
        const r = analyzeAnswer(a, p.brandTerms, p.competitorTerms ?? [], site.domain);
        await db.insert(s.visibilityResults).values({
          organizationId: job.organizationId, promptId: p.id, engine: e.id, model: e.model, mentioned: r.mentioned, position: r.position,
          sources: a.sources.slice(0, 20), competitorMentions: r.competitorMentions, rawExcerpt: a.text.slice(0, 4000),
        });
        ok++;
      } catch (err) {
        failed++;
        if (err instanceof EngineError) lastErr = err;
      }
    }
  }
  if (tokens) await db.insert(s.usageEvents).values({ organizationId: job.organizationId, kind: 'ai_tokens', amount: tokens, meta: { purpose: 'visibility', siteId: site.id } });
  if (!ok && lastErr) throw new JobError(`ai_${lastErr.code}`, lastErr.code !== 'auth');
  return { prompts: prompts.length, engines: list.length, ok, failed };
}

Object.assign(HANDLERS, {
  wp_scan: (db: DB, job: Job, o: MoreOptions = {}) => wrapWp(() => wpScan(db, job, o)),
  wp_apply: (db: DB, job: Job, o: MoreOptions = {}) => wrapWp(() => wpApply(db, job, o)),
  wp_rollback: (db: DB, job: Job, o: MoreOptions = {}) => wrapWp(() => wpRollback(db, job, o)),
  report: (db: DB, job: Job) => reportJob(db, job),
  visibility_check: (db: DB, job: Job, o: MoreOptions = {}) => visibilityJob(db, job, o),
});
