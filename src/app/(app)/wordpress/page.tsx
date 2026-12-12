import Link from 'next/link';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { opsRepo } from '@/db/tenant-ops';
import { growthRepo } from '@/db/tenant-growth';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { aiConfig } from '@/lib/ai/provider';
import { SiteSwitch } from '@/components/SiteSwitch';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ConfirmButton } from '@/components/ConfirmButton';
import { CheckAll } from '@/components/CheckAll';
import { wpConnectAction, wpDecideAction, wpDisconnectAction, wpRollbackAction, wpScanAction } from '@/app/actions-ops';

export const metadata = { title: 'WordPress' };
type SP = Promise<Record<string, string | undefined>>;

export default async function WordPressPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const w = t.wp;
  const sites = await tenantRepo(db, ctx).sites.list();
  const head = <div className="page-head"><div><h1>{w.title}</h1><p>{w.subtitle}</p></div></div>;
  if (!sites.length) return <>{head}<section className="card"><div className="empty">{t.analyzer.noSites} <Link href="/sites" style={{ color: 'var(--gold)' }}>{t.analyzer.addSite}</Link></div></section></>;
  const site = sites.find((x) => x.id === sp.site) ?? sites[0];
  const repo = opsRepo(db, ctx);
  const g = growthRepo(db, ctx);
  const [st, proposals, history, scanJob, applyJob, rbJob] = await Promise.all([
    repo.wp.status(site.id), repo.wp.proposals(site.id), repo.wp.history(site.id),
    g.lastJob(site.id, 'wp_scan'), g.lastJob(site.id, 'wp_apply'), g.lastJob(site.id, 'wp_rollback'),
  ]);
  const running = (j: typeof scanJob) => Boolean(j && (j.status === 'queued' || j.status === 'running'));
  const busy = running(scanJob) || running(applyJob) || running(rbJob);
  const errs = w.errors as Record<string, string>;
  const df = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const fill = (tpl: string, o: Record<string, unknown>) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(o[k] ?? ''));
  const reasons = w.reasons as Record<string, string>;
  const fields = w.fields as Record<string, string>;
  const okMsg: Record<string, string> = { connected: w.okConnected, queued: w.okQueued, applying: w.applying, rejected: w.okRejected };
  const failedJob = [scanJob, applyJob, rbJob].find((j) => j?.status === 'failed' && j.error);

  return (
    <>
      {busy && <AutoRefresh everyMs={3000} />}
      {head}
      <div className="toolbar">
        <SiteSwitch sites={sites} value={site.id} label={w.site} />
        {st && (
          <div className="row-actions">
            <form action={wpScanAction}><input type="hidden" name="siteId" value={site.id} /><button className="btn btn-ghost" disabled={busy}>{running(scanJob) ? w.scanning : w.scanNow}</button></form>
            <form action={wpDisconnectAction}><input type="hidden" name="siteId" value={site.id} /><ConfirmButton label={w.disconnect} confirm={w.disconnectConfirm} /></form>
          </div>
        )}
      </div>
      {sp.error && <div className="alert alert-err">{errs[sp.error] ?? errs.invalid}</div>}
      {sp.ok && okMsg[sp.ok] && !sp.error && <div className="alert alert-ok">{okMsg[sp.ok]}</div>}
      {failedJob && !sp.error && <div className="alert alert-err">{errs[failedJob.error!.replace(/^wp_/, '')] ?? failedJob.error}</div>}

      {!st ? (
        <section className="card" style={{ maxWidth: 820 }}>
          <h2>{w.connectTitle}</h2>
          <p className="hint" style={{ margin: '6px 0 14px' }}>{w.connectBody}</p>
          <form action={wpConnectAction} className="grid" style={{ gap: 10 }}>
            <input type="hidden" name="siteId" value={site.id} />
            <div className="sub">{site.url}</div>
            <div className="field"><label>{w.username}</label><input className="input" name="username" required autoComplete="off" /></div>
            <div className="field"><label>{w.appPassword}</label><input className="input" name="appPassword" type="password" required autoComplete="new-password" placeholder="xxxx xxxx xxxx xxxx xxxx xxxx" /></div>
            <div><button className="btn btn-gold">{w.connectBtn}</button></div>
          </form>
        </section>
      ) : (
        <>
          <section className="card" style={{ marginBottom: 14 }}>
            <div className="gsc-head">
              <div>
                <span className={`badge ${st.status === 'connected' ? 'b-live' : 'b-err'}`}>{st.status === 'connected' ? w.connected : errs[st.lastError ?? 'network'] ?? st.lastError}</span>
                <div className="sub" style={{ marginTop: 6 }}>{w.user}: <b>{st.user}</b> ({st.username}) · {st.apiRoot.replace(/^https?:\/\//, '')}</div>
                <div className="sub">{w.lastScan}: {st.lastScanAt ? df.format(new Date(st.lastScanAt)) : w.never}{st.stats ? ` · ${fill(w.stats, st.stats)}` : ''}</div>
              </div>
              <div style={{ maxWidth: 420 }}>
                <div className="sub"><b>{w.connector}</b>: {st.connector ? `${w.connectorOk} v${st.connector.version} – ${(w.seoPlugins as Record<string, string>)[st.connector.seoPlugin]}` : w.connectorMissing}</div>
                {!st.connector && <><a className="btn btn-ghost" style={{ marginTop: 8 }} href="/api/wordpress/plugin">{w.downloadPlugin}</a><p className="hint" style={{ marginTop: 6 }}>{w.pluginSteps}</p></>}
              </div>
            </div>
            {!aiConfig().configured && <p className="hint" style={{ marginTop: 10 }}>{w.aiOff}</p>}
          </section>

          <section className="card" style={{ marginBottom: 14 }}>
            <h2>{w.proposals} <span className="sub">{proposals.length}</span></h2>
            {proposals.length ? (
              <form id="wp-proposals" action={wpDecideAction}>
                <input type="hidden" name="siteId" value={site.id} />
                <p className="hint" style={{ margin: '4px 0 10px' }}>{w.approveNote}</p>
                <CheckAll form="wp-proposals" label={w.selectAll} />
                <div style={{ overflowX: 'auto' }}>
                  <table className="table compact proposals">
                    <thead><tr><th /><th>{w.colPage}</th><th>{w.colField}</th><th>{w.colOld}</th><th style={{ minWidth: 280 }}>{w.colNew}</th><th className="hide-sm">{w.colWhy}</th></tr></thead>
                    <tbody>{proposals.map((p) => (
                      <tr key={p.id}>
                        <td><input type="checkbox" name="ids" value={p.id} /></td>
                        <td className="url-cell">{p.targetType === 'media' && p.targetUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <a href={p.targetUrl} target="_blank" rel="noreferrer noopener"><img src={p.targetUrl} alt="" className="thumb" loading="lazy" /> {p.targetLabel}</a>
                        ) : p.targetUrl ? <a href={p.targetUrl} target="_blank" rel="noreferrer noopener">{p.targetLabel}</a> : p.targetLabel}</td>
                        <td>{fields[p.field] ?? p.field} <span className={`pill ${p.source === 'ai' ? 'pill-ai' : ''}`}>{(w.src as Record<string, string>)[p.source] ?? p.source}</span></td>
                        <td className="sub old-val">{p.oldValue || w.empty}</td>
                        <td><textarea name={`v_${p.id}`} defaultValue={p.newValue} rows={p.field === 'seo_title' ? 1 : 2} maxLength={400} className="input inline-edit" />
                          <div className="sub">{p.newValue.length}</div></td>
                        <td className="hide-sm sub">{reasons[p.reason ?? ''] ?? p.reason}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                <div className="row-actions" style={{ marginTop: 12 }}>
                  <button className="btn btn-gold" name="decision" value="approve" disabled={busy}>{w.approveSel}</button>
                  <button className="btn btn-ghost" name="decision" value="reject" disabled={busy}>{w.rejectSel}</button>
                </div>
              </form>
            ) : <div className="empty">{running(scanJob) ? w.scanning : w.noProposals}</div>}
          </section>

          {history.length > 0 && (
            <section className="card">
              <h2>{w.history}</h2>
              <form id="wp-history" action={wpRollbackAction}>
                <input type="hidden" name="siteId" value={site.id} />
                <div style={{ overflowX: 'auto' }}>
                  <table className="table compact">
                    <thead><tr><th /><th>{w.colPage}</th><th>{w.colField}</th><th>{w.colOld}</th><th>{w.colNew}</th><th>{w.colStatus}</th><th className="hide-sm">{w.colDate}</th></tr></thead>
                    <tbody>{history.map((h) => (
                      <tr key={h.id}>
                        <td>{h.status === 'applied' && <input type="checkbox" name="ids" value={h.id} />}</td>
                        <td className="url-cell">{h.targetUrl ? <a href={h.targetUrl} target="_blank" rel="noreferrer noopener">{h.targetLabel}</a> : h.targetLabel}</td>
                        <td>{fields[h.field] ?? h.field}</td>
                        <td className="sub old-val">{h.oldValue || w.empty}</td>
                        <td className="old-val">{h.newValue}</td>
                        <td><span className={`badge ${h.status === 'applied' ? 'b-live' : h.status === 'failed' ? 'b-err' : 'b-empty'}`}>{(w.status as Record<string, string>)[h.status]}</span>
                          {h.error && <div className="sub" style={{ color: 'var(--err)' }}>{errs[h.error.replace(/^rollback: /, '').replace(/^changed_.*/, 'conflict')] ?? h.error}</div>}</td>
                        <td className="hide-sm sub">{df.format(h.appliedAt ?? h.createdAt)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                {history.some((h) => h.status === 'applied') && <button className="btn btn-ghost" style={{ marginTop: 12 }} disabled={busy}>{w.rollbackSel}</button>}
              </form>
            </section>
          )}
          <p className="hint" style={{ marginTop: 10 }}>{w.disconnectNote}</p>
        </>
      )}
    </>
  );
}
