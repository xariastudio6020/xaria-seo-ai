import Link from 'next/link';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { growthRepo } from '@/db/tenant-growth';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { dfsConfigured, LOCATIONS } from '@/lib/keywords/dataforseo';
import { keywordGap, type RankedKeyword } from '@/lib/keywords/serp';
import type { Snapshot } from '@/lib/competitors/snapshot';
import { fillInsight, insights } from '@/lib/competitors/insights';
import { SiteSwitch } from '@/components/SiteSwitch';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ConfirmButton } from '@/components/ConfirmButton';
import { addCompetitor, analyzeCompetitors, competitorKeywordsNow, removeCompetitor } from '@/app/actions-growth';

export const metadata = { title: 'Competitors' };

type SP = Promise<Record<string, string | undefined>>;
type KwSnap = { items: RankedKeyword[]; total: number; location: string; language: string; fetchedAt: string };

export default async function CompetitorsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const c = t.comp;
  const sites = await tenantRepo(db, ctx).sites.list();
  const head = <div className="page-head"><div><h1>{c.title}</h1><p>{c.subtitle}</p></div></div>;
  if (!sites.length) {
    return <>{head}<section className="card"><div className="empty">{t.analyzer.noSites} <Link href="/sites" style={{ color: 'var(--gold)' }}>{t.analyzer.addSite}</Link></div></section></>;
  }
  const site = sites.find((s) => s.id === sp.site) ?? sites[0];
  const repo = growthRepo(db, ctx);
  const [list, job, kwJob] = await Promise.all([repo.competitors.list(site.id), repo.lastJob(site.id, 'competitor_check'), repo.lastJob(site.id, 'competitor_keywords')]);
  const allowed = ctx.limits.competitors || ctx.isPlatformAdmin;
  const errs = { ...(t.sites.errors as Record<string, string>), ...(c.errors as Record<string, string>) };
  const busy = job && (job.status === 'queued' || job.status === 'running');
  const kwBusy = kwJob && (kwJob.status === 'queued' || kwJob.status === 'running');
  const df = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const nf = new Intl.NumberFormat(locale);
  const own = list.find((x) => x.isOwn);
  const rivals = list.filter((x) => !x.isOwn);
  const cols = own ? [own, ...rivals] : rivals;
  const snap = (x: (typeof list)[number]) => x.lastSnapshot as unknown as Snapshot | null;
  const ownSnap = own ? snap(own) : null;
  const found = ownSnap ? insights(ownSnap, rivals.flatMap((r) => (snap(r) ? [{ domain: r.domain, snap: snap(r)! }] : []))) : [];
  const ins = c.insights as Record<string, string>;
  const dfs = dfsConfigured();
  const ownKw = own?.keywordSnapshot as unknown as KwSnap | null;

  const rowDefs: { label: string; v: (s: Snapshot) => React.ReactNode; best?: (s: Snapshot) => number | null; higher?: boolean }[] = [
    { label: c.rows.score, v: (s) => <b>{s.score}</b>, best: (s) => s.score, higher: true },
    { label: c.rows.problems, v: (s) => s.severities.critical + s.severities.high, best: (s) => s.severities.critical + s.severities.high, higher: false },
    { label: c.rows.pages, v: (s) => `${s.htmlPages}${s.pageLimitReached ? '+' : ''}` },
    { label: c.rows.sitemap, v: (s) => s.sitemapUrls ?? '—' },
    { label: c.rows.avgWords, v: (s) => s.avgWords ?? '—', best: (s) => s.avgWords, higher: true },
    { label: c.rows.thin, v: (s) => s.thinPages },
    { label: c.rows.blog, v: (s) => s.blogPages, best: (s) => s.blogPages, higher: true },
    { label: c.rows.languages, v: (s) => s.languages.map((l) => l.toUpperCase()).join(', ') || '—' },
    { label: c.rows.hreflang, v: (s) => (s.hreflang ? c.yes : c.no) },
    { label: c.rows.schema, v: (s) => <span className="sub">{s.schemaTypes.join(', ') || '—'}</span> },
    { label: c.rows.altMissing, v: (s) => (s.imagesNoAltPct === null ? '—' : `${s.imagesNoAltPct}%`), best: (s) => s.imagesNoAltPct, higher: false },
    { label: c.rows.ttfb, v: (s) => (s.avgTtfbMs === null ? '—' : `${nf.format(s.avgTtfbMs)} ms`), best: (s) => s.avgTtfbMs, higher: false },
    { label: c.rows.perf, v: (s) => s.pagespeed?.performance ?? '—', best: (s) => s.pagespeed?.performance ?? null, higher: true },
    { label: c.rows.homeTitle, v: (s) => <span className="sub clamp">{s.home?.title ?? '—'}{s.home ? ` (${s.home.titleLen})` : ''}</span> },
    { label: c.rows.homeDesc, v: (s) => <span className="sub clamp">{s.home?.description ?? '—'}{s.home?.description ? ` (${s.home.descLen})` : ''}</span> },
  ];

  return (
    <>
      {(busy || kwBusy) && <AutoRefresh everyMs={5000} />}
      {head}
      <div className="toolbar">
        <SiteSwitch sites={sites} value={site.id} label={c.site} />
        {allowed && rivals.length > 0 && (
          <form action={analyzeCompetitors}><input type="hidden" name="siteId" value={site.id} />
            <button className="btn btn-ghost" disabled={Boolean(busy)}>{busy ? c.analyzing : c.analyze}</button></form>
        )}
      </div>
      {sp.error && <div className="alert alert-err">{errs[sp.error] ?? errs.invalid}</div>}

      {!allowed ? <section className="card"><p>{errs.plan}</p></section> : (
        <>
          <section className="card" style={{ marginBottom: 14 }}>
            <h2>{c.addTitle} <span className="sub">{rivals.length}/5</span></h2>
            <form action={addCompetitor} className="inline-form" style={{ marginTop: 10 }}>
              <input type="hidden" name="siteId" value={site.id} />
              <input name="url" placeholder={c.addPh} required maxLength={200} disabled={rivals.length >= 5} />
              <input name="name" placeholder={c.name} maxLength={80} disabled={rivals.length >= 5} />
              <button className="btn btn-gold" disabled={rivals.length >= 5}>{c.addBtn}</button>
            </form>
            {rivals.length > 0 && (
              <div className="chips">
                {rivals.map((r) => (
                  <form key={r.id} action={removeCompetitor} className="chip">
                    <input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="id" value={r.id} />
                    <span>{r.name ? `${r.name} · ` : ''}{r.domain}</span>
                    <span className="sub">{r.lastError ? c.failed : r.lastCheckedAt ? df.format(r.lastCheckedAt) : c.notChecked}</span>
                    <ConfirmButton label="×" confirm={c.removeConfirm} />
                  </form>
                ))}
              </div>
            )}
          </section>

          {!rivals.length ? <section className="card"><div className="empty">{c.none}</div></section> : (
            <>
              {busy && <div className="alert alert-ok">{c.analyzing}</div>}
              <section className="card" style={{ marginBottom: 14 }}>
                <h2>{c.compareTitle}</h2>
                <p className="hint" style={{ margin: '4px 0 12px' }}>{c.compareNote}</p>
                <div style={{ overflowX: 'auto' }}>
                  <table className="table compare">
                    <thead><tr><th />{cols.map((x) => (
                      <th key={x.id}>{x.isOwn ? <span className="pill pill-you">{c.you}</span> : null} {x.domain}
                        {x.lastError && <div className="sub" style={{ color: 'var(--err)' }}>{c.failed}</div>}</th>
                    ))}</tr></thead>
                    <tbody>{rowDefs.map((row) => {
                      const vals = cols.map((x) => { const sn = snap(x); return sn && row.best ? row.best(sn) : null; }).filter((v): v is number => v !== null);
                      const bestVal = row.best && vals.length > 1 ? (row.higher ? Math.max(...vals) : Math.min(...vals)) : null;
                      return (
                        <tr key={row.label}><th>{row.label}</th>{cols.map((x) => {
                          const sn = snap(x);
                          const isBest = sn && row.best && bestVal !== null && row.best(sn) === bestVal;
                          return <td key={x.id} className={isBest ? 'best' : undefined}>{sn ? row.v(sn) : <span className="sub">{c.notChecked}</span>}</td>;
                        })}</tr>
                      );
                    })}</tbody>
                  </table>
                </div>
              </section>

              {ownSnap && (
                <section className="card" style={{ marginBottom: 14 }}>
                  <h2>{c.insightsTitle}</h2>
                  {found.length ? <ul className="insights">{found.map((i, k) => <li key={k}>{fillInsight(ins[i.kind], i)}</li>)}</ul>
                    : <div className="empty">{ins.none}</div>}
                </section>
              )}

              <section className="card">
                <h2>{c.kwTitle}</h2>
                <p className="hint" style={{ margin: '4px 0 12px' }}>{c.kwNote}</p>
                {!dfs ? <div className="empty">{c.kwMissing}</div> : (
                  <>
                    <form action={competitorKeywordsNow} className="inline-form" style={{ marginBottom: 12 }}>
                      <input type="hidden" name="siteId" value={site.id} />
                      <label className="sub">{c.location} <select name="location" defaultValue={ownKw?.location ?? 'Austria'}>{LOCATIONS.map((l) => <option key={l.code} value={l.name}>{l.name}</option>)}</select></label>
                      <label className="sub">{c.language} <select name="language" defaultValue={ownKw?.language ?? 'de'}>{['de', 'en', 'tr'].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}</select></label>
                      <button className="btn btn-gold" disabled={Boolean(kwBusy)}>{kwBusy ? c.kwLoading : c.kwBtn}</button>
                      <span className="sub">{c.kwCost}</span>
                    </form>
                    {kwJob?.status === 'failed' && kwJob.error && <div className="alert alert-err">{errs[kwJob.error] ?? kwJob.error}</div>}
                    {!ownKw ? <div className="empty">{c.kwNone}</div> : rivals.map((r) => {
                      const theirs = r.keywordSnapshot as unknown as KwSnap | null;
                      if (!theirs) return null;
                      const gap = keywordGap(ownKw.items, theirs.items);
                      return (
                        <details key={r.id} className="kw-block" open={rivals.length === 1}>
                          <summary><b>{r.domain}</b> <span className="sub">· {c.kwRanked}: {nf.format(theirs.total)} ({c.you}: {nf.format(ownKw.total)}) · {theirs.location} {theirs.language.toUpperCase()}</span></summary>
                          <div className="grid2" style={{ marginTop: 10 }}>
                            <div>
                              <h3>{c.gapTitle} <span className="sub">{gap.missing.length}</span></h3>
                              <KwTable rows={gap.missing.slice(0, 40).map((g) => [g.keyword, g.searchVolume, null, g.them])} c={c} nf={nf} />
                            </div>
                            <div>
                              <h3>{c.sharedTitle} <span className="sub">{gap.shared.length}</span></h3>
                              <KwTable rows={gap.shared.slice(0, 40).map((g) => [g.keyword, g.searchVolume, g.own, g.them])} c={c} nf={nf} />
                            </div>
                          </div>
                        </details>
                      );
                    })}
                  </>
                )}
              </section>
            </>
          )}
        </>
      )}
    </>
  );
}

function KwTable({ rows, c, nf }: { rows: [string, number | null, number | null, number][]; c: { colKeyword: string; colVolume: string; colYou: string; colThem: string; kwNone: string }; nf: Intl.NumberFormat }) {
  if (!rows.length) return <div className="empty">{c.kwNone}</div>;
  return (
    <table className="table compact">
      <thead><tr><th>{c.colKeyword}</th><th>{c.colVolume}</th><th>{c.colYou}</th><th>{c.colThem}</th></tr></thead>
      <tbody>{rows.map(([k, v, o, t]) => (
        <tr key={k}><td>{k}</td><td>{v === null ? '—' : nf.format(v)}</td><td>{o === null ? '—' : `#${o}`}</td><td>#{t}</td></tr>
      ))}</tbody>
    </table>
  );
}
