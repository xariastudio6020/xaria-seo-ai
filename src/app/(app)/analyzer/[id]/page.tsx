import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { issueTexts, issueTitle, groupData, fill } from '@/i18n/issues';
import { ISSUE_DEFS, type Category, type IssueCode, type Severity } from '@/lib/analyzer/rules';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ScoreRing } from '@/components/ScoreRing';
import type { PageSpeedResult } from '@/lib/analyzer/pagespeed';

export const metadata = { title: 'Report' };

const SEV_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
const SEV_CLASS: Record<Severity, string> = { critical: 'b-err', high: 'b-err', medium: 'b-wait', low: 'b-empty', info: 'b-empty' };
const CATS: (Category | 'all')[] = ['all', 'technical', 'indexing', 'content', 'links', 'images', 'performance', 'mobile'];

type Summary = {
  durationMs?: number; pagesCrawled?: number; indexablePages?: number; https?: string; fixedIssues?: number;
  hostVariant?: { duplicate: boolean; finalUrl: string } | null;
  robots?: { found: boolean; blocksAll: boolean; sitemaps: string[] };
  sitemap?: { found: boolean; valid: boolean; urlCount: number; otherHost: boolean; url: string | null };
  pagespeed?: PageSpeedResult;
};

const path = (u: string) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } };

export default async function ReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ cat?: string }> }) {
  const { id } = await params;
  const { cat: catParam } = await searchParams;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const a = t.analyzer;
  const texts = issueTexts[locale];
  const data = await tenantRepo(db, ctx).crawls.get(id);
  if (!data || !data.site) notFound();
  const { crawl, site, issues, pages, previousScore } = data;
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const cat = (CATS as string[]).includes(catParam ?? '') ? (catParam as Category | 'all') : 'all';

  const head = (
    <div className="page-head">
      <div>
        <Link href="/analyzer" className="sub">{a.back}</Link>
        <h1 style={{ marginTop: 6 }}>{site.name}</h1>
        <p><a href={site.url} target="_blank" rel="noopener noreferrer nofollow">{site.url}</a> · {fmt.format(crawl.createdAt)}</p>
      </div>
      {crawl.status === 'done' && <Link className="btn btn-gold" href="/fixer">{t.nav.fixer} →</Link>}
    </div>
  );

  if (crawl.status === 'queued' || crawl.status === 'running') {
    return (
      <>
        <AutoRefresh />
        {head}
        <section className="card" style={{ maxWidth: 620 }}>
          <span className="badge b-wait">{a.status[crawl.status]}</span>
          <p style={{ margin: '14px 0 6px' }}>{a.running}</p>
          <p className="stat-value">{crawl.pagesCrawled} <span className="sub" style={{ fontSize: 14, fontWeight: 400 }}>{a.pagesSoFar}</span></p>
        </section>
      </>
    );
  }
  if (crawl.status === 'failed') {
    return (<>{head}<section className="card"><div className="alert alert-err">{a.failedReason}: {crawl.error}</div></section></>);
  }

  const sm = (crawl.summary ?? {}) as Summary;
  const sevCount = Object.fromEntries(SEV_ORDER.map((s) => [s, issues.filter((i) => i.severity === s).length])) as Record<Severity, number>;
  const realIssues = issues.filter((i) => i.severity !== 'info').length;
  const delta = previousScore !== null && crawl.score !== null ? crawl.score - previousScore : null;

  // Hata türüne göre grupla
  type Group = { code: IssueCode; severity: Severity; category: string; items: typeof issues };
  const groups = new Map<string, Group>();
  for (const i of issues) {
    if (!(i.code in ISSUE_DEFS)) continue;
    const g = groups.get(i.code) ?? { code: i.code as IssueCode, severity: i.severity, category: i.category, items: [] };
    if (SEV_ORDER.indexOf(i.severity) < SEV_ORDER.indexOf(g.severity)) g.severity = i.severity;
    g.items.push(i);
    groups.set(i.code, g);
  }
  const sorted = [...groups.values()]
    .filter((g) => cat === 'all' || g.category === cat)
    .sort((x, y) => SEV_ORDER.indexOf(x.severity) - SEV_ORDER.indexOf(y.severity) || y.items.length - x.items.length);
  const catCount = (c: string) => [...groups.values()].filter((g) => c === 'all' || g.category === c).length;

  const issuesPerPage = new Map<string, number>();
  for (const i of issues) if (i.pageUrl && i.severity !== 'info') issuesPerPage.set(i.pageUrl, (issuesPerPage.get(i.pageUrl) ?? 0) + 1);

  const check = (state: 'ok' | 'problem' | 'missing' | 'wait', label: string) => (
    <span className={`badge ${state === 'ok' ? 'b-live' : state === 'wait' ? 'b-wait' : 'b-err'}`}>{label}</span>
  );
  const psi = sm.pagespeed;

  return (
    <>
      {head}

      <section className="grid stats report-stats" style={{ marginBottom: 14 }}>
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <ScoreRing score={crawl.score ?? 0} />
          <div>
            <div className="stat-label">{a.score}</div>
            {delta !== null && (
              <div style={{ marginTop: 6, fontWeight: 600, color: delta >= 0 ? 'var(--ok)' : 'var(--err)' }}>{delta >= 0 ? '+' : ''}{delta} <span className="sub" style={{ fontWeight: 400 }}>{a.change}</span></div>
            )}
          </div>
        </div>
        <div className="card"><div className="stat-label">{a.pages}</div><div className="stat-value">{sm.pagesCrawled ?? pages.length}</div><div className="stat-note">{a.indexable}: {sm.indexablePages ?? '—'}</div></div>
        <div className="card">
          <div className="stat-label">{a.issues}</div><div className="stat-value">{realIssues}</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {SEV_ORDER.filter((s) => s !== 'info' && sevCount[s]).map((s) => <span key={s} className={`badge ${SEV_CLASS[s]}`}>{a.severity[s]} {sevCount[s]}</span>)}
          </div>
        </div>
        <div className="card"><div className="stat-label">{a.fixed}</div><div className="stat-value">{sm.fixedIssues ?? 0}</div><div className="stat-note">{a.duration}: {sm.durationMs ? `${Math.round(sm.durationMs / 1000)} s` : '—'}</div></div>
      </section>

      <section className="card" style={{ marginBottom: 14 }}>
        <h2>{a.checks}</h2>
        <div className="checks">
          <div><span>{a.https}</span>{sm.https === 'ok' ? check('ok', a.ok) : check('problem', a.problem)}</div>
          <div><span>{a.hostVariant}</span>{sm.hostVariant?.duplicate ? check('problem', a.problem) : check('ok', a.ok)}</div>
          <div><span>{a.robots}</span>{!sm.robots?.found ? check('missing', a.missing) : sm.robots.blocksAll ? check('problem', a.problem) : check('ok', a.ok)}</div>
          <div><span>{a.sitemap}{sm.sitemap?.valid ? ` · ${sm.sitemap.urlCount} ${a.urls}` : ''}</span>
            {!sm.sitemap?.found ? check('missing', a.missing) : !sm.sitemap.valid || sm.sitemap.otherHost ? check('problem', a.problem) : check('ok', a.ok)}</div>
          <div><span>{a.pagespeed}</span>
            {psi?.status === 'ok' ? <b>{psi.mobile.performance ?? '—'}/100</b> : check('wait', a.notConfigured)}</div>
        </div>
        {psi?.status === 'ok' ? (
          <div className="psi">
            {([['performance', psi.mobile.performance], ['seo', psi.mobile.seo], ['accessibility', psi.mobile.accessibility], ['bestPractices', psi.mobile.bestPractices]] as const).map(([k, v]) => (
              <div key={k}><b>{v ?? '—'}</b><span>{a[k]}</span></div>
            ))}
            <div><b>{psi.mobile.lcpMs ? `${(psi.mobile.lcpMs / 1000).toFixed(1)} s` : '—'}</b><span>{a.lcp}</span></div>
          </div>
        ) : <p className="hint" style={{ marginTop: 12 }}>{a.psiNote}</p>}
        <p className="hint" style={{ marginTop: 8 }}>{a.indexNote}</p>
      </section>

      <section className="card" style={{ marginBottom: 14 }}>
        <div className="tabs">
          {CATS.map((c) => (
            <Link key={c} href={`/analyzer/${id}${c === 'all' ? '' : `?cat=${c}`}`} className={c === cat ? 'on' : ''} scroll={false}>
              {a.category[c]} <small>{catCount(c)}</small>
            </Link>
          ))}
        </div>
        {sorted.length ? sorted.map((g) => {
          const tx = texts[g.code];
          const first = g.items[0];
          const pagesAffected = g.items.filter((i) => i.pageUrl).length;
          const multi = g.items.length > 1;
          const title = issueTitle(locale, g.code, groupData(g.code, g.items));
          return (
            <article key={g.code} className="issue">
              <div className="issue-head">
                <span className={`badge ${SEV_CLASS[g.severity]}`}>{a.severity[g.severity]}</span>
                <h3>{title}</h3>
                <span className="sub">{pagesAffected ? a.affectedCount.replace('{n}', String(pagesAffected)) : a.siteWide}</span>
              </div>
              <p className="issue-fix"><b>{a.fix}:</b> {fill(tx.f, first.data)}</p>
              {(pagesAffected > 0 || (first.data?.urls?.length ?? 0) > 0) && (
                <details>
                  <summary>{a.details}</summary>
                  <ul>
                    {g.items.map((i) => (
                      <li key={i.id}>
                        {i.pageUrl ? <a href={i.pageUrl} target="_blank" rel="noopener noreferrer nofollow">{path(i.pageUrl)}</a> : a.siteWide}
                        {i.data?.v !== undefined && multi ? <span className="sub"> · {i.data.v}</span> : null}
                        {i.data?.urls?.length ? <ul className="sub">{i.data.urls.slice(0, 10).map((u) => <li key={u}>→ {u}</li>)}</ul> : null}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </article>
          );
        }) : <div className="empty">{a.noIssues}</div>}
      </section>

      <section className="card">
        <h2>{a.pagesTable}</h2>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>{a.colUrl}</th><th>{a.colStatus}</th><th className="hide-sm">{a.colTitle}</th><th className="hide-sm">{a.colWords}</th><th className="hide-sm">{a.colTime}</th><th>{a.colIssues}</th></tr></thead>
            <tbody>
              {pages.map((p) => (
                <tr key={p.id}>
                  <td><a href={p.url} target="_blank" rel="noopener noreferrer nofollow" className="domain" style={{ fontWeight: 500 }}>{path(p.url)}</a></td>
                  <td><span className={`badge ${p.statusCode && p.statusCode < 300 ? 'b-live' : 'b-err'}`}>{p.statusCode ?? '—'}</span></td>
                  <td className="hide-sm sub" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title ?? '—'}</td>
                  <td className="hide-sm">{p.wordCount ?? '—'}</td>
                  <td className="hide-sm">{p.loadMs !== null ? `${p.loadMs} ms` : '—'}</td>
                  <td>{issuesPerPage.get(p.url) ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
