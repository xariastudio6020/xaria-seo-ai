/**
 * Analiz işi: kuyruktan bir tarama alır, siteyi tarar, kuralları uygular ve sonuçları kaydeder.
 * Kuyruk PostgreSQL üzerindedir (FOR UPDATE SKIP LOCKED) – ayrı bir servis gerekmez.
 */
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as s from '../../db/schema';
import { crawlSite, type CrawlResult } from '../crawler/crawl';
import { createFetcher, type FetcherOptions } from '../crawler/safe-fetch';
import { analyze, isNoindex, type Finding } from './rules';
import { computeScore, PRIORITY, severityCounts } from './score';
import { runPageSpeed, type PageSpeedResult } from './pagespeed';
import { issueTexts, fill } from '../../i18n/issues';

type DB = PostgresJsDatabase<typeof s>;

export type RunOptions = {
  fetcher?: FetcherOptions;
  pagespeed?: (url: string) => Promise<PageSpeedResult>;
};

/** Sıradaki işi kilitleyerek al. Başka işleyici aynı işi alamaz. */
export async function claimNextCrawl(db: DB) {
  const rows = await db.execute<{ id: string }>(sql`
    update crawls set status = 'running', started_at = now()
    where id = (select id from crawls where status = 'queued' order by created_at for update skip locked limit 1)
    returning id`);
  return rows[0]?.id ?? null;
}

/** 30 dakikadan uzun süren (çökmüş) işleri hatalı olarak işaretle. */
export async function failStaleCrawls(db: DB) {
  await db.update(s.crawls)
    .set({ status: 'failed', error: 'timeout', finishedAt: new Date() })
    .where(and(eq(s.crawls.status, 'running'), lt(s.crawls.startedAt, new Date(Date.now() - 30 * 60_000))));
}

export function buildSummary(r: CrawlResult, findings: Finding[], psi: PageSpeedResult) {
  const html = r.pages.filter((p) => p.parsed);
  const indexable = html.filter((p) => p.status === 200 && !isNoindex(p) && (!p.parsed!.canonical || p.parsed!.canonical === p.finalUrl));
  return {
    startUrl: r.startUrl,
    origin: r.origin,
    durationMs: r.durationMs,
    pagesCrawled: r.pages.length,
    htmlPages: html.length,
    indexablePages: indexable.length,
    pageLimitReached: r.pageLimitReached,
    https: r.https,
    hostVariant: r.hostVariant,
    robots: { found: r.robots.found, status: r.robots.status, sitemaps: r.robots.parsed?.sitemaps ?? [], blocksAll: r.robots.parsed?.blocksAll ?? false, crawlDelay: r.robots.parsed?.crawlDelay ?? null },
    sitemap: { url: r.sitemap.url, found: r.sitemap.found, valid: r.sitemap.valid, urlCount: r.sitemap.urls.length, otherHost: r.sitemap.otherHost },
    disallowedByRobots: r.disallowedByRobots.length,
    linksChecked: Object.keys(r.linkChecks).length,
    imagesChecked: Object.keys(r.images).length,
    pagespeed: psi,
    severities: severityCounts(findings),
  };
}

export async function runCrawl(db: DB, crawlId: string, opts: RunOptions = {}) {
  const [crawl] = await db.select().from(s.crawls).where(eq(s.crawls.id, crawlId)).limit(1);
  if (!crawl) return;
  const [site] = await db.select().from(s.sites).where(and(eq(s.sites.id, crawl.siteId), eq(s.sites.organizationId, crawl.organizationId))).limit(1);
  if (!site) {
    await db.update(s.crawls).set({ status: 'failed', error: 'site_missing', finishedAt: new Date() }).where(eq(s.crawls.id, crawlId));
    return;
  }

  const fetcher = createFetcher(opts.fetcher);
  try {
    const result = await crawlSite(site.url, fetcher, {
      maxPages: crawl.maxPages,
      onProgress: async (n) => { await db.update(s.crawls).set({ pagesCrawled: n }).where(eq(s.crawls.id, crawlId)); },
    });
    const homeOk = result.home && result.home.status !== null && result.home.status < 400;
    const psi = homeOk ? await (opts.pagespeed ?? runPageSpeed)(result.home!.finalUrl) : ({ status: 'error', error: 'homepage_unreachable' } as PageSpeedResult);
    const findings = analyze(result, psi);
    const score = computeScore(findings);
    const summary = buildSummary(result, findings, psi);
    await saveResults(db, { crawlId, orgId: crawl.organizationId, siteId: site.id, result, findings, score, summary });
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 300) : 'error';
    await db.update(s.crawls).set({ status: 'failed', error: msg, finishedAt: new Date() }).where(eq(s.crawls.id, crawlId));
  } finally {
    await fetcher.close();
  }
}

async function saveResults(db: DB, x: {
  crawlId: string; orgId: string; siteId: string; result: CrawlResult; findings: Finding[]; score: number; summary: ReturnType<typeof buildSummary>;
}) {
  const tr = issueTexts.tr;
  await db.transaction(async (tx) => {
    // Sayfalar
    const pageRows = x.result.pages.map((p) => ({
      organizationId: x.orgId, crawlId: x.crawlId, url: p.finalUrl, statusCode: p.status,
      title: p.parsed?.title ?? null, metaDescription: p.parsed?.metaDescription ?? null, canonical: p.parsed?.canonical ?? null,
      h1: p.parsed?.h1 ?? null, h2: p.parsed?.h2?.slice(0, 20) ?? null, wordCount: p.parsed?.wordCount ?? null, loadMs: p.ttfbMs,
      data: {
        requestedUrl: p.url, redirects: p.redirects, bytes: p.bytes, error: p.error, contentType: p.contentType,
        inSitemap: p.inSitemap, noindex: isNoindex(p), images: p.parsed?.images.length ?? 0,
        imagesNoAlt: p.parsed?.images.filter((i) => i.alt === null).length ?? 0, links: p.parsed?.links.length ?? 0, lang: p.parsed?.lang ?? null,
      },
    }));
    for (let i = 0; i < pageRows.length; i += 200) await tx.insert(s.pages).values(pageRows.slice(i, i + 200));

    // Önceki açık hatalar: tekrar görülenlerin ilk görülme tarihini koru, görülmeyenleri "düzeltildi" yap
    const key = (code: string, url: string | null) => `${code}|${url ?? ''}`;
    const prev = await tx.select().from(s.issues).where(and(eq(s.issues.siteId, x.siteId), eq(s.issues.status, 'open')));
    const prevByKey = new Map(prev.map((p) => [key(p.code, p.pageUrl), p]));
    const nowKeys = new Set(x.findings.map((f) => key(f.code, f.pageUrl)));
    const fixed = prev.filter((p) => !nowKeys.has(key(p.code, p.pageUrl))).map((p) => p.id);
    if (fixed.length) await tx.update(s.issues).set({ status: 'fixed', resolvedAt: new Date() }).where(inArray(s.issues.id, fixed));
    const stillOpen = prev.filter((p) => nowKeys.has(key(p.code, p.pageUrl))).map((p) => p.id);
    if (stillOpen.length) await tx.delete(s.issues).where(inArray(s.issues.id, stillOpen));

    const issueRows = x.findings.map((f) => ({
      organizationId: x.orgId, siteId: x.siteId, crawlId: x.crawlId, pageUrl: f.pageUrl, code: f.code, category: f.category,
      severity: f.severity, title: fill(tr[f.code].t, f.data), recommendation: fill(tr[f.code].f, f.data), data: f.data,
      firstSeenAt: prevByKey.get(key(f.code, f.pageUrl))?.firstSeenAt ?? new Date(),
    }));
    for (let i = 0; i < issueRows.length; i += 200) await tx.insert(s.issues).values(issueRows.slice(i, i + 200));

    // Otomatik görevler: hata türü başına bir görev, önceliğe göre. Eski otomatik görevler yenilenir.
    await tx.delete(s.tasks).where(and(eq(s.tasks.siteId, x.siteId), eq(s.tasks.status, 'todo'), sql`(${s.tasks.data}->>'auto')::boolean is true`));
    const byCode = new Map<string, { f: Finding; n: number }>();
    for (const f of x.findings) {
      if (f.severity === 'info') continue;
      const g = byCode.get(f.code);
      if (g) { g.n++; if (PRIORITY[f.severity] < PRIORITY[g.f.severity]) g.f = f; } else byCode.set(f.code, { f, n: 1 });
    }
    const taskRows = [...byCode.values()].map(({ f, n }) => ({
      organizationId: x.orgId, siteId: x.siteId, title: fill(tr[f.code].t, f.data), description: fill(tr[f.code].f, f.data),
      priority: PRIORITY[f.severity], data: { code: f.code, n, auto: true },
    }));
    if (taskRows.length) await tx.insert(s.tasks).values(taskRows);

    await tx.insert(s.usageEvents).values({ organizationId: x.orgId, kind: 'crawl_page', amount: x.result.pages.length, meta: { crawlId: x.crawlId } });
    await tx.update(s.crawls).set({
      status: 'done', score: x.score, summary: { ...x.summary, fixedIssues: fixed.length }, pagesCrawled: x.result.pages.length, finishedAt: new Date(), error: null,
    }).where(eq(s.crawls.id, x.crawlId));
  });
}
