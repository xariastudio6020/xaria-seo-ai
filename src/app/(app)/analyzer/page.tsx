import Link from 'next/link';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { StartCrawlForm } from '@/components/StartCrawlForm';
import { AutoRefresh } from '@/components/AutoRefresh';

export const metadata = { title: 'Analyzer' };

export default async function AnalyzerPage() {
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const repo = tenantRepo(db, ctx);
  const [sites, crawls] = await Promise.all([repo.sites.list(), repo.crawls.list()]);
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const a = t.analyzer;
  const active = crawls.some((c) => c.status === 'queued' || c.status === 'running');
  const badge = { queued: 'b-wait', running: 'b-wait', done: 'b-live', failed: 'b-err' } as const;

  return (
    <>
      {active && <AutoRefresh />}
      <div className="page-head"><div><h1>{a.title}</h1><p>{a.subtitle}</p></div></div>
      <section className="card" style={{ marginBottom: 14 }}>
        {sites.length ? <StartCrawlForm sites={sites} t={a} /> : (
          <div className="empty">{a.noSites} <Link href="/sites" style={{ color: 'var(--gold)' }}>{a.addSite}</Link></div>
        )}
      </section>
      <section className="card">
        <h2>{a.history}</h2>
        {crawls.length ? (
          <table className="table">
            <thead><tr><th>{a.site}</th><th>{a.score}</th><th className="hide-sm">{a.pages}</th><th className="hide-sm">{a.date}</th><th /></tr></thead>
            <tbody>
              {crawls.map((c) => (
                <tr key={c.id}>
                  <td><div className="domain">{c.siteName}</div><span className={`badge ${badge[c.status]}`}>{a.status[c.status]}</span></td>
                  <td style={{ fontSize: 20, fontWeight: 700 }}>{c.score ?? '—'}</td>
                  <td className="hide-sm">{c.pagesCrawled}</td>
                  <td className="hide-sm sub">{fmt.format(c.createdAt)}</td>
                  <td style={{ textAlign: 'right' }}><Link className="btn btn-ghost" href={`/analyzer/${c.id}`}>{a.open}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="empty">{a.empty}</div>}
      </section>
    </>
  );
}
