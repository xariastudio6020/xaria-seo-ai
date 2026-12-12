import { redirect } from 'next/navigation';
import { db } from '@/db/client';
import { adminRepo } from '@/db/admin';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { signupOpen } from '@/lib/auth';
import { adminSetSubscriptionAction } from '@/app/actions-ops';

export const metadata = { title: 'Admin' };
type SP = Promise<Record<string, string | undefined>>;

export default async function AdminPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { ctx } = await requireUser();
  if (!ctx.isPlatformAdmin) redirect('/dashboard');
  const { t, locale } = await getDict();
  const a = t.admin;
  const repo = adminRepo(db, ctx);
  const [{ orgs, stats }, plans, audit, open] = await Promise.all([repo.overview(), repo.plans(), repo.audit(), signupOpen()]);
  const df = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const dtf = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const money = (c: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(c / 100);
  const nf = new Intl.NumberFormat(locale);
  const statusTxt = t.billing.status as Record<string, string>;

  return (
    <>
      <div className="page-head"><div><h1>{a.title}</h1><p>{a.subtitle}</p></div></div>
      {sp.ok && <div className="alert alert-ok">{a.saved}</div>}
      <div className="grid4" style={{ marginBottom: 14 }}>
        <div className="card"><div className="stat-label">{a.orgs}</div><div className="stat-value">{stats.customers}</div></div>
        <div className="card"><div className="stat-label">{a.active} / {a.trials}</div><div className="stat-value">{stats.active} / {stats.trials}</div></div>
        <div className="card"><div className="stat-label">{a.mrr}</div><div className="stat-value">{money(stats.mrrCents)}</div></div>
        <div className="card"><div className="stat-label">{a.cost}</div><div className="stat-value">{money(stats.costCents)}</div></div>
      </div>
      <p className="hint" style={{ marginBottom: 14 }}>{a.signup}: <b>{open ? a.open : a.closed}</b> · {a.signupHint}</p>
      <section className="card" style={{ marginBottom: 14 }}>
        <div style={{ overflowX: 'auto' }}>
          <table className="table compact admin-table">
            <thead><tr><th>{a.colOrg}</th><th>{a.colPlan} · {a.colStatus}</th><th>{a.colEnd}</th><th>{a.colSites}</th><th>{a.colUsage}</th><th className="hide-sm">{a.colCreated}</th><th style={{ minWidth: 330 }} /></tr></thead>
            <tbody>{orgs.map((o) => (
              <tr key={o.id}>
                <td><b>{o.name}</b>{o.is_platform_admin && <span className="pill pill-you">{a.you}</span>}<div className="sub">{o.owner}</div></td>
                <td>{o.plan_name ?? '—'} · <span className="sub">{statusTxt[o.status ?? 'canceled']}</span>{o.stripe && <span className="pill">{a.stripe}</span>}</td>
                <td className="sub">{o.period_end ? df.format(new Date(o.period_end)) : '—'}</td>
                <td>{o.sites}</td>
                <td className="sub">{nf.format(Math.round(o.tokens))} · {money(o.cost_cents)}</td>
                <td className="hide-sm sub">{df.format(new Date(o.created_at))}</td>
                <td>{!o.is_platform_admin && (
                  <form action={adminSetSubscriptionAction} className="inline-form admin-form">
                    <input type="hidden" name="orgId" value={o.id} />
                    <select name="planCode" defaultValue={o.plan ?? 'basic'}>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select>
                    <select name="status" defaultValue={o.status ?? 'trialing'}>{Object.entries(statusTxt).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                    <input name="addDays" type="number" min={0} max={3650} defaultValue={0} title={a.days} style={{ width: 70, flex: 'none', minWidth: 0 }} />
                    <button className="btn btn-ghost" style={{ padding: '7px 11px' }}>{a.save}</button>
                  </form>
                )}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="hint" style={{ marginTop: 10 }}>{a.manualNote}</p>
      </section>
      <section className="card">
        <h2>{a.audit}</h2>
        <table className="table compact">
          <tbody>{audit.map((l) => (
            <tr key={l.id}><td className="sub" style={{ whiteSpace: 'nowrap' }}>{dtf.format(l.createdAt)}</td><td>{l.org ?? '—'}</td><td><code>{l.action}</code></td><td className="sub url-cell">{l.target}</td></tr>
          ))}</tbody>
        </table>
      </section>
    </>
  );
}
