import Link from 'next/link';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { growthRepo } from '@/db/tenant-growth';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { dfsConfigured } from '@/lib/keywords/dataforseo';
import { SiteSwitch } from '@/components/SiteSwitch';
import { AutoRefresh } from '@/components/AutoRefresh';
import { Sparkline } from '@/components/Charts';
import { rankCheckNow } from '@/app/actions-growth';

export const metadata = { title: 'Rankings' };

type SP = Promise<Record<string, string | undefined>>;

/** Pozisyon değişimi: pozitif = yükseldi (sayı küçüldü). */
function Change({ cur, prev }: { cur: number | null | undefined; prev: number | null | undefined }) {
  if (prev === undefined || cur === undefined) return <span className="sub">—</span>;
  if (cur === null && prev === null) return <span className="sub">—</span>;
  if (cur === null) return <span className="delta down">↓ 100+</span>;
  if (prev === null) return <span className="delta up">↑</span>;
  const d = Math.round((prev - cur) * 10) / 10;
  if (d === 0) return <span className="delta">±0</span>;
  return <span className={`delta ${d > 0 ? 'up' : 'down'}`}>{d > 0 ? '↑' : '↓'} {Math.abs(d)}</span>;
}

export default async function RankingsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const r = t.rank;
  const sites = await tenantRepo(db, ctx).sites.list();
  const head = <div className="page-head"><div><h1>{r.title}</h1><p>{r.subtitle}</p></div></div>;
  if (!sites.length) {
    return <>{head}<section className="card"><div className="empty">{t.analyzer.noSites} <Link href="/sites" style={{ color: 'var(--gold)' }}>{t.analyzer.addSite}</Link></div></section></>;
  }
  const site = sites.find((s) => s.id === sp.site) ?? sites[0];
  const repo = growthRepo(db, ctx);
  const [rows, gsc, job] = await Promise.all([repo.rankings.list(site.id), repo.gsc.status(site.id), repo.lastJob(site.id, 'rank_check')]);
  const dfs = dfsConfigured();
  const gscOn = Boolean(gsc?.property && gsc.status === 'connected');
  const busy = job && (job.status === 'queued' || job.status === 'running');
  const errs = r.errors as Record<string, string>;
  const df = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const nf = new Intl.NumberFormat(locale);
  const lastSerp = rows.map((x) => x.serp?.checkedAt).filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0];

  return (
    <>
      {busy && <AutoRefresh everyMs={4000} />}
      {head}
      <div className="toolbar">
        <SiteSwitch sites={sites} value={site.id} label={r.site} />
        {dfs && rows.length > 0 && (
          <form action={rankCheckNow}><input type="hidden" name="siteId" value={site.id} />
            <button className="btn btn-gold" disabled={Boolean(busy)}>{busy ? r.queued : r.checkNow}</button></form>
        )}
      </div>
      {sp.error && <div className="alert alert-err">{errs[sp.error] ?? errs.dfs_provider_error}</div>}
      {job?.status === 'failed' && job.error && !sp.error && <div className="alert alert-err">{r.jobFailed} {errs[job.error] ?? job.error}</div>}

      {!dfs && !gscOn ? (
        <section className="card" style={{ marginBottom: 14 }}><p>{r.noSources}</p></section>
      ) : (
        <div className="notes" style={{ marginBottom: 14 }}>
          {gscOn ? <p>{r.gscNote}</p> : <p>{r.gscMissing} <Link href={`/search-console?site=${site.id}`} style={{ color: 'var(--gold)' }}>→</Link></p>}
          {dfs ? <p>{r.serpNote} {r.costNote}</p> : <p>{r.dfsMissing}</p>}
        </div>
      )}

      <section className="card">
        {rows.length ? (
          <>
            {lastSerp && <p className="sub" style={{ marginBottom: 10 }}>{r.lastCheck}: {df.format(lastSerp)}</p>}
            <div style={{ overflowX: 'auto' }}>
              <table className="table">
                <thead><tr>
                  <th>{r.colKeyword}</th>
                  {dfs && <><th>{r.colSerp}</th><th>{r.colChange}</th></>}
                  {gscOn && <th>{r.colGsc}</th>}
                  <th className="hide-sm">{r.colUrl}</th><th className="hide-sm">{r.colHistory}</th>
                </tr></thead>
                <tbody>{rows.map((k) => {
                  const gd = k.gsc?.data as { clicks?: number; impressions?: number } | null | undefined;
                  const main = dfs ? k.serp : k.gsc;
                  return (
                    <tr key={k.id}>
                      <td><span className="domain" style={{ fontWeight: 500 }}>{k.keyword}</span>
                        <div className="sub">{k.location} · {k.language.toUpperCase()}{k.searchVolume !== null ? ` · ${nf.format(k.searchVolume)}/mo` : ''}</div></td>
                      {dfs && <>
                        <td className="pos">{k.serp ? (k.serp.position === null ? <span className="sub">{r.notFound}</span> : `#${k.serp.position}`) : <span className="sub">—</span>}</td>
                        <td><Change cur={k.serp?.position} prev={k.serp?.previous} /></td>
                      </>}
                      {gscOn && <td>{k.gsc ? <><b>{k.gsc.position}</b>{gd && <div className="sub">{nf.format(gd.clicks ?? 0)} {r.clicks} · {nf.format(gd.impressions ?? 0)} {r.impressions}</div>}</> : <span className="sub">—</span>}</td>}
                      <td className="hide-sm url-cell">{k.serp?.url ? <a href={k.serp.url} target="_blank" rel="noreferrer noopener">{k.serp.url.replace(/^https?:\/\/[^/]+/, '') || '/'}</a> : <span className="sub">—</span>}</td>
                      <td className="hide-sm">{main ? <Sparkline points={main.history} /> : <span className="sub">—</span>}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="empty">{r.empty} <Link href="/keywords" style={{ color: 'var(--gold)' }}>{r.goKeywords}</Link></div>
        )}
      </section>
    </>
  );
}
