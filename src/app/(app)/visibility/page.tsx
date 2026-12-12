import Link from 'next/link';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { opsRepo } from '@/db/tenant-ops';
import { growthRepo } from '@/db/tenant-growth';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { engines } from '@/lib/visibility/engines';
import { SiteSwitch } from '@/components/SiteSwitch';
import { AutoRefresh } from '@/components/AutoRefresh';
import { ConfirmButton } from '@/components/ConfirmButton';
import { visAddAction, visRemoveAction, visRunAction, visToggleAction } from '@/app/actions-ops';

export const metadata = { title: 'AI visibility' };
type SP = Promise<Record<string, string | undefined>>;

export default async function VisibilityPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const v = t.vis;
  const sites = await tenantRepo(db, ctx).sites.list();
  const head = <div className="page-head"><div><h1>{v.title}</h1><p>{v.subtitle}</p></div></div>;
  if (!sites.length) return <>{head}<section className="card"><div className="empty">{t.analyzer.noSites} <Link href="/sites" style={{ color: 'var(--gold)' }}>{t.analyzer.addSite}</Link></div></section></>;
  const site = sites.find((x) => x.id === sp.site) ?? sites[0];
  const repo = opsRepo(db, ctx);
  const [prompts, results, job, comps] = await Promise.all([
    repo.vis.prompts(site.id), repo.vis.results(site.id), growthRepo(db, ctx).lastJob(site.id, 'visibility_check'), growthRepo(db, ctx).competitors.list(site.id),
  ]);
  const list = engines();
  const allowed = ctx.isPlatformAdmin || ctx.limits.aiVisibility;
  const busy = job && (job.status === 'queued' || job.status === 'running');
  const errs = v.errors as Record<string, string>;
  const df = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const pf = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
  // Her soru × servis için en son sonuç
  const latest = new Map<string, (typeof results)[number]>();
  for (const r of results) { const k = `${r.promptId}|${r.engine}`; if (!latest.has(k)) latest.set(k, r); }
  const engIds = [...new Set([...list.map((e) => e.id), ...results.map((r) => r.engine)])];
  const label = (id: string) => list.find((e) => e.id === id)?.label ?? id;
  const lastRun = results[0]?.checkedAt;
  const defBrand = [site.name, site.domain.replace(/^www\./, '')].filter((x, i, a) => a.indexOf(x) === i).join(', ');
  const defComps = comps.filter((c) => !c.isOwn).map((c) => c.name || c.domain.replace(/^www\./, '')).join(', ');

  return (
    <>
      {busy && <AutoRefresh everyMs={4000} />}
      {head}
      <div className="toolbar">
        <SiteSwitch sites={sites} value={site.id} label={v.site} />
        {allowed && list.length > 0 && prompts.length > 0 && (
          <form action={visRunAction}><input type="hidden" name="siteId" value={site.id} /><button className="btn btn-gold" disabled={Boolean(busy)}>{busy ? v.running : v.run}</button></form>
        )}
      </div>
      {sp.error && <div className="alert alert-err">{errs[sp.error] ?? errs.invalid}</div>}
      {job?.status === 'failed' && job.error && !sp.error && <div className="alert alert-err">{errs[job.error] ?? job.error}</div>}
      {!allowed ? <section className="card"><p>{v.plan}</p></section> : (
        <>
          <div className="notes" style={{ marginBottom: 14 }}>
            {list.length ? <p>{v.engines}: {list.map((e) => `${e.label} (${e.model}, ${e.web ? v.web : v.noWeb})`).join(' · ')}</p> : <p>{v.noEngines}</p>}
            <p>{v.note}</p>
          </div>

          {engIds.length > 0 && results.length > 0 && (
            <div className="grid4" style={{ marginBottom: 14 }}>
              {engIds.map((id) => {
                const rows = prompts.map((p) => latest.get(`${p.id}|${id}`)).filter(Boolean) as (typeof results)[number][];
                const m = rows.filter((r) => r.mentioned).length;
                return (
                  <div className="card" key={id}>
                    <div className="stat-label">{label(id)} · {v.rate}</div>
                    <div className="stat-value">{rows.length ? pf.format(m / rows.length) : '—'}</div>
                    <div className="stat-note">{m}/{rows.length}{lastRun ? ` · ${v.lastRun}: ${df.format(lastRun)}` : ''}</div>
                  </div>
                );
              })}
            </div>
          )}

          <section className="card" style={{ marginBottom: 14 }}>
            <h2>{v.addTitle} <span className="sub">{prompts.length}/20</span></h2>
            <form action={visAddAction} className="grid" style={{ gap: 10, marginTop: 10 }}>
              <input type="hidden" name="siteId" value={site.id} />
              <input className="input" name="prompt" placeholder={v.promptPh} required minLength={8} maxLength={400} />
              <div className="inline-form">
                <input name="brands" defaultValue={defBrand} placeholder={v.brand} required />
                <input name="competitors" defaultValue={defComps} placeholder={v.comps} />
                <button className="btn btn-gold" disabled={prompts.length >= 20}>{v.add}</button>
              </div>
              <span className="hint">{v.brand} · {v.comps}</span>
            </form>
          </section>

          <section className="card">
            {prompts.length ? (
              <div style={{ overflowX: 'auto' }}>
                <table className="table compact">
                  <thead><tr><th>{v.colPrompt}</th>{engIds.map((id) => <th key={id}>{label(id)}</th>)}<th /></tr></thead>
                  <tbody>{prompts.map((p) => (
                    <tr key={p.id} style={{ opacity: p.active ? 1 : 0.55 }}>
                      <td style={{ maxWidth: 340 }}><b>{p.prompt}</b>{!p.active && <span className="pill">{v.paused}</span>}
                        <div className="sub">{p.brandTerms.join(', ')}{p.competitorTerms?.length ? ` · ${p.competitorTerms.join(', ')}` : ''}</div></td>
                      {engIds.map((id) => {
                        const r = latest.get(`${p.id}|${id}`);
                        const cited = r?.sources?.some((u) => { try { return new URL(u).hostname.replace(/^www\./, '') === site.domain.replace(/^www\./, ''); } catch { return false; } });
                        return (
                          <td key={id} style={{ minWidth: 150 }}>
                            {r ? <>
                              <span className={`badge ${r.mentioned ? 'b-live' : 'b-empty'}`}>{r.mentioned ? `${v.yes}${r.position ? ` · ${r.position}. ${v.pos}` : ''}` : v.no}</span>
                              {cited && <span className="pill pill-ai">{v.cited}</span>}
                              {r.competitorMentions?.length ? <div className="sub">{v.competitorsSeen}: {r.competitorMentions.join(', ')}</div> : null}
                              <details><summary className="sub">{v.answer}</summary><div className="answer">{r.rawExcerpt}</div>
                                {r.sources?.length ? <ul className="sub">{r.sources.slice(0, 6).map((u) => <li key={u} className="url-cell">{u}</li>)}</ul> : null}</details>
                            </> : <span className="sub">—</span>}
                          </td>
                        );
                      })}
                      <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        <form action={visToggleAction} style={{ display: 'inline' }}><input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="id" value={p.id} />
                          <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12.5 }}>{p.active ? v.pause : v.resume}</button></form>{' '}
                        <form action={visRemoveAction} style={{ display: 'inline' }}><input type="hidden" name="siteId" value={site.id} /><input type="hidden" name="id" value={p.id} />
                          <ConfirmButton label={v.remove} confirm={v.removeConfirm} /></form>
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <div className="empty">{v.empty}</div>}
          </section>
        </>
      )}
    </>
  );
}
