import Link from 'next/link';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { growthRepo } from '@/db/tenant-growth';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { googleConfigured, redirectUri } from '@/lib/google/gsc';
import { SiteSwitch } from '@/components/SiteSwitch';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ConfirmButton } from '@/components/ConfirmButton';
import { LineChart } from '@/components/Charts';
import { gscChooseProperty, gscDisconnect, gscSyncNow } from '@/app/actions-growth';

export const metadata = { title: 'Search Console' };

type SP = Promise<Record<string, string | undefined>>;

export default async function SearchConsolePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const g = t.gsc;
  const sites = await tenantRepo(db, ctx).sites.list();
  const head = <div className="page-head"><div><h1>{g.title}</h1><p>{g.subtitle}</p></div></div>;
  if (!sites.length) {
    return <>{head}<section className="card"><div className="empty">{t.analyzer.noSites} <Link href="/sites" style={{ color: 'var(--gold)' }}>{t.analyzer.addSite}</Link></div></section></>;
  }
  const site = sites.find((s) => s.id === sp.site) ?? sites[0];
  const repo = growthRepo(db, ctx);
  const [st, job] = await Promise.all([repo.gsc.status(site.id), repo.lastJob(site.id, 'gsc_sync')]);
  const data = st?.property ? await repo.gsc.data(site.id) : null;
  const nf = new Intl.NumberFormat(locale);
  const pf = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  const df = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const errs = g.errors as Record<string, string>;
  const busy = job && (job.status === 'queued' || job.status === 'running');
  const allowed = ctx.limits.searchConsole || ctx.isPlatformAdmin;

  const alert = sp.error ? <div className="alert alert-err">{errs[sp.error] ?? errs.provider_error}</div>
    : sp.connected ? <div className="alert alert-ok">{g.okConnected}</div>
    : sp.choose ? <div className="alert alert-ok">{g.okChoose}</div>
    : sp.ok === 'queued' ? <div className="alert alert-ok">{g.okQueued}</div> : null;

  const delta = (cur: number | null, prev: number | null | undefined, lowerIsBetter = false, pct = false) => {
    if (cur === null || prev === null || prev === undefined || prev === 0) return null;
    const d = pct ? (cur - prev) * 100 : ((cur - prev) / prev) * 100;
    if (Math.abs(d) < 0.05) return <span className="delta">±0</span>;
    const good = lowerIsBetter ? d < 0 : d > 0;
    const txt = pct ? `${d > 0 ? '+' : ''}${d.toFixed(1)} pp` : lowerIsBetter ? `${(cur - prev) > 0 ? '+' : ''}${(cur - prev).toFixed(1)}` : `${d > 0 ? '+' : ''}${d.toFixed(0)}%`;
    return <span className={`delta ${good ? 'up' : 'down'}`}>{txt}</span>;
  };

  return (
    <>
      {busy && <AutoRefresh everyMs={3000} />}
      {head}
      <div className="toolbar"><SiteSwitch sites={sites} value={site.id} label={g.site} /></div>
      {alert}

      {!googleConfigured() ? (
        <section className="card" style={{ maxWidth: 820 }}>
          <p>{g.notConfigured}</p>
          <p className="hint" style={{ marginTop: 10 }}>{g.redirectNote} <code>{redirectUri()}</code></p>
        </section>
      ) : !allowed ? (
        <section className="card"><p>{errs.plan}</p></section>
      ) : !st ? (
        <section className="card" style={{ maxWidth: 820 }}>
          <h2>{g.connectTitle}</h2>
          <p className="hint" style={{ margin: '6px 0 16px' }}>{g.connectBody}</p>
          <a className="btn btn-gold" href={`/api/google/connect?site=${site.id}`}>{g.connectBtn}</a>
        </section>
      ) : (
        <>
          <section className="card" style={{ marginBottom: 14 }}>
            <div className="gsc-head">
              <div>
                <span className={`badge ${st.status === 'connected' ? 'b-live' : 'b-err'}`}>{st.status === 'connected' ? g.connected : errs[st.lastError ?? 'provider_error'] ?? errs.provider_error}</span>
                <div className="sub" style={{ marginTop: 6 }}>{g.property}: <b>{st.property ?? '—'}</b>{st.connectedBy ? ` · ${st.connectedBy}` : ''}</div>
                <div className="sub">{g.lastSync}: {st.lastSyncAt ? df.format(new Date(st.lastSyncAt)) : g.never}{busy ? ` · ${g.syncing}` : ''}</div>
                {job?.status === 'failed' && job.error && <div className="sub" style={{ color: 'var(--err)' }}>{errs[job.error.replace(/^google_/, '')] ?? job.error}</div>}
              </div>
              <div className="row-actions">
                {st.status === 'revoked'
                  ? <a className="btn btn-gold" href={`/api/google/connect?site=${site.id}`}>{g.connectBtn}</a>
                  : st.property && <form action={gscSyncNow}><input type="hidden" name="siteId" value={site.id} /><button className="btn btn-ghost" disabled={Boolean(busy)}>{g.syncNow}</button></form>}
                <form action={gscDisconnect}><input type="hidden" name="siteId" value={site.id} /><ConfirmButton label={g.disconnect} confirm={g.disconnectConfirm} /></form>
              </div>
            </div>
          </section>

          {!st.property && (
            <section className="card" style={{ marginBottom: 14, maxWidth: 820 }}>
              <h2>{g.chooseTitle}</h2>
              <p className="hint" style={{ margin: '6px 0 12px' }}>{g.chooseBody}</p>
              <form action={gscChooseProperty} className="inline-form">
                <input type="hidden" name="siteId" value={site.id} />
                <select name="property">{st.properties.map((p) => <option key={p} value={p}>{p}</option>)}</select>
                <button className="btn btn-gold">{g.chooseBtn}</button>
              </form>
            </section>
          )}

          {data && (data.periods ? (
            <>
              <div className="grid4" style={{ marginBottom: 14 }}>
                {([
                  [g.clicks, nf.format(data.periods.current.clicks), delta(data.periods.current.clicks, data.periods.previous?.clicks)],
                  [g.impressions, nf.format(data.periods.current.impressions), delta(data.periods.current.impressions, data.periods.previous?.impressions)],
                  [g.ctr, data.periods.current.ctr === null ? '—' : pf.format(data.periods.current.ctr), delta(data.periods.current.ctr, data.periods.previous?.ctr, false, true)],
                  [g.position, data.periods.current.position ?? '—', delta(data.periods.current.position, data.periods.previous?.position, true)],
                ] as const).map(([label, value, d]) => (
                  <div className="card" key={label}>
                    <div className="stat-label">{label}</div>
                    <div className="stat-value">{value}</div>
                    <div className="stat-note">{g.last28} {d ? <>· {d} {g.vsPrev}</> : ''}</div>
                  </div>
                ))}
              </div>
              {!data.periods.previous && <p className="hint" style={{ marginBottom: 10 }}>{g.noPrev}</p>}
              <section className="card" style={{ marginBottom: 14 }}>
                <h2>{g.chartTitle}</h2>
                <LineChart
                  names={[g.clicks, g.impressions]}
                  labels={data.periods.series.map((d) => d.key.slice(5).split('-').reverse().join('.'))}
                  series={[data.periods.series.map((d) => d.clicks), data.periods.series.map((d) => d.impressions)]}
                />
                <p className="hint">{g.delayNote}</p>
              </section>
              <div className="grid2">
                <section className="card">
                  <h2>{g.topQueries} <span className="sub">{data.queryCount}</span></h2>
                  <GscTable rows={data.queries} col={g.colQuery} g={g} nf={nf} pf={pf} />
                </section>
                <section className="card">
                  <h2>{g.topPages}</h2>
                  <GscTable rows={data.pages} col={g.colPage} g={g} nf={nf} pf={pf} page />
                </section>
              </div>
            </>
          ) : !busy && <section className="card"><div className="empty">{g.noData}</div></section>)}

          {st.property && (
            <section className="card" style={{ marginTop: 14 }}>
              <h2>{g.sitemaps}</h2>
              {st.sitemaps?.length ? (
                <table className="table">
                  <thead><tr><th>Sitemap</th><th>{g.smSubmitted}</th><th>{g.smErrors}</th><th className="hide-sm">{g.smRead}</th></tr></thead>
                  <tbody>{st.sitemaps.map((m) => (
                    <tr key={m.path}>
                      <td className="url-cell">{m.path}{m.isPending && <span className="badge b-wait" style={{ marginLeft: 6 }}>{g.smPending}</span>}</td>
                      <td>{m.submitted ?? '—'}</td>
                      <td style={{ color: m.errors ? 'var(--err)' : undefined }}>{m.errors}{m.warnings ? ` / ${m.warnings}⚠` : ''}</td>
                      <td className="hide-sm sub">{m.lastDownloaded ? df.format(new Date(m.lastDownloaded)) : '—'}</td>
                    </tr>))}</tbody>
                </table>
              ) : <div className="empty">{g.noSitemaps}</div>}
            </section>
          )}
        </>
      )}
    </>
  );
}

function GscTable({ rows, col, g, nf, pf, page }: {
  rows: { key: string; clicks: number; impressions: number; ctr: number; position: number }[]; col: string;
  g: { clicks: string; impressions: string; ctr: string; position: string; noData: string }; nf: Intl.NumberFormat; pf: Intl.NumberFormat; page?: boolean;
}) {
  if (!rows.length) return <div className="empty">{g.noData}</div>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="table compact">
        <thead><tr><th>{col}</th><th>{g.clicks}</th><th className="hide-sm">{g.impressions}</th><th className="hide-sm">{g.ctr}</th><th>{g.position}</th></tr></thead>
        <tbody>{rows.slice(0, 25).map((r) => (
          <tr key={r.key}>
            <td className="url-cell">{page ? <a href={r.key} target="_blank" rel="noreferrer noopener">{r.key.replace(/^https?:\/\/[^/]+/, '') || '/'}</a> : r.key}</td>
            <td>{nf.format(r.clicks)}</td><td className="hide-sm">{nf.format(r.impressions)}</td>
            <td className="hide-sm">{pf.format(r.ctr)}</td><td>{r.position.toFixed(1)}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}
