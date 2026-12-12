import Link from 'next/link';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { opsRepo } from '@/db/tenant-ops';
import { growthRepo } from '@/db/tenant-growth';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { SiteSwitch } from '@/components/SiteSwitch';
import { AutoRefresh } from '@/components/AutoRefresh';
import { generateReportAction } from '@/app/actions-ops';

export const metadata = { title: 'Reports' };
type SP = Promise<Record<string, string | undefined>>;

export default async function ReportsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const r = t.reports;
  const sites = await tenantRepo(db, ctx).sites.list();
  const head = <div className="page-head"><div><h1>{r.title}</h1><p>{r.subtitle}</p></div></div>;
  if (!sites.length) return <>{head}<section className="card"><div className="empty">{t.analyzer.noSites} <Link href="/sites" style={{ color: 'var(--gold)' }}>{t.analyzer.addSite}</Link></div></section></>;
  const site = sites.find((x) => x.id === sp.site) ?? sites[0];
  const [list, job] = await Promise.all([opsRepo(db, ctx).reports.list(site.id), growthRepo(db, ctx).lastJob(site.id, 'report')]);
  const busy = job && (job.status === 'queued' || job.status === 'running');
  const allowed = ctx.isPlatformAdmin || ctx.limits.pdfReports;
  const errs = r.errors as Record<string, string>;
  const df = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const mf = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const now = new Date();
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
  const defLang = ['tr', 'de', 'en'].includes(site.defaultLanguage) ? site.defaultLanguage : locale;

  return (
    <>
      {busy && <AutoRefresh everyMs={3000} />}
      {head}
      <div className="toolbar"><SiteSwitch sites={sites} value={site.id} label={r.site} /></div>
      {sp.error && <div className="alert alert-err">{errs[sp.error] ?? errs.invalid}</div>}
      {job?.status === 'failed' && <div className="alert alert-err">{job.error}</div>}
      {!allowed ? <section className="card"><p>{r.plan}</p></section> : (
        <section className="card" style={{ marginBottom: 14 }}>
          <form action={generateReportAction} className="inline-form">
            <input type="hidden" name="siteId" value={site.id} />
            <label className="sub">{r.period} <select name="period" defaultValue={months[1]}>{months.map((m) => <option key={m} value={m}>{mf.format(new Date(`${m}-01T00:00:00Z`))}</option>)}</select></label>
            <label className="sub">{r.language} <select name="language" defaultValue={defLang}>{['de', 'tr', 'en'].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}</select></label>
            <button className="btn btn-gold" disabled={Boolean(busy)}>{busy ? r.generating : r.generate}</button>
          </form>
          <p className="hint" style={{ marginTop: 10 }}>{r.auto}</p>
        </section>
      )}
      <section className="card">
        {list.length ? (
          <table className="table">
            <thead><tr><th>{r.colPeriod}</th><th>{r.colLang}</th><th className="hide-sm">{r.colCreated}</th><th /></tr></thead>
            <tbody>{list.map((x) => (
              <tr key={x.id}>
                <td><b>{mf.format(new Date(`${x.period}-01T00:00:00Z`))}</b></td>
                <td>{x.language.toUpperCase()}</td>
                <td className="hide-sm sub">{df.format(x.createdAt)}{x.size ? ` · ${Math.round(Number(x.size) / 1024)} KB` : ''}</td>
                <td style={{ textAlign: 'right' }}><a className="btn btn-ghost" href={`/api/reports/${x.id}/pdf`}>{r.download}</a></td>
              </tr>
            ))}</tbody>
          </table>
        ) : <div className="empty">{r.empty}</div>}
      </section>
    </>
  );
}
