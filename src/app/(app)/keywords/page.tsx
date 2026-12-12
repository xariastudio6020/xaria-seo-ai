import Link from 'next/link';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { KeywordResearch } from '@/components/KeywordResearch';
import { dfsConfigured, LOCATIONS } from '@/lib/keywords/dataforseo';
import { aiConfig } from '@/lib/ai/provider';
import { removeKeyword, toggleTrackKeyword } from '@/app/actions-keywords';

export const metadata = { title: 'Keywords' };

export default async function KeywordsPage() {
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const k = t.keywords;
  const repo = tenantRepo(db, ctx);
  const [sites, saved] = await Promise.all([repo.sites.list(), repo.keywords.list()]);
  const nf = new Intl.NumberFormat(locale);

  return (
    <>
      <div className="page-head"><div><h1>{k.title}</h1><p>{k.subtitle}</p></div></div>
      {sites.length ? (
        <KeywordResearch t={k} sites={sites} locations={LOCATIONS.map((l) => l.name)} dataReady={dfsConfigured()} aiReady={aiConfig().configured} locale={locale} />
      ) : (
        <section className="card" style={{ marginBottom: 14 }}><div className="empty">{t.analyzer.noSites} <Link href="/sites" style={{ color: 'var(--gold)' }}>{t.analyzer.addSite}</Link></div></section>
      )}

      <section className="card">
        <h2>{k.myKeywords} <span className="sub">{saved.length}</span></h2>
        <p className="hint" style={{ marginBottom: 12 }}>{k.trackNote}</p>
        {saved.length ? (
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>{k.colKeyword}</th><th>{k.colVolume}</th><th>{k.colKd}</th><th className="hide-sm">{k.colIntent}</th><th className="hide-sm">{k.colGroup}</th><th className="hide-sm">{k.site}</th><th /></tr></thead>
              <tbody>
                {saved.map((r) => (
                  <tr key={r.id}>
                    <td><span className="domain" style={{ fontWeight: 500 }}>{r.keyword}</span>{!r.dataSource && <span className="pill pill-ai">{k.aiBadge}</span>}<div className="sub">{r.location} · {r.language.toUpperCase()}</div></td>
                    <td>{r.searchVolume !== null ? nf.format(r.searchVolume) : <span className="sub">—</span>}</td>
                    <td>{r.difficulty !== null ? <span className={`kd ${r.difficulty >= 60 ? 'hi' : r.difficulty >= 30 ? 'mid' : 'lo'}`}>{r.difficulty}</span> : <span className="sub">—</span>}</td>
                    <td className="hide-sm">{r.intent ? (k.intent as Record<string, string>)[r.intent] ?? r.intent : '—'}</td>
                    <td className="hide-sm sub">{r.groupName ?? '—'}</td>
                    <td className="hide-sm sub">{r.siteName}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <form action={toggleTrackKeyword} style={{ display: 'inline' }}><input type="hidden" name="id" value={r.id} />
                        <button className={`btn ${r.tracked ? 'btn-gold' : 'btn-ghost'}`} style={{ padding: '6px 11px', fontSize: 12.5 }}>{r.tracked ? k.tracking : k.track}</button></form>{' '}
                      <form action={removeKeyword} style={{ display: 'inline' }}><input type="hidden" name="id" value={r.id} />
                        <button className="btn btn-danger">{k.remove}</button></form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty">{k.empty}</div>}
      </section>
    </>
  );
}
