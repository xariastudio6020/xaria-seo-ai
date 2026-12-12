import Link from 'next/link';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { aiConfig } from '@/lib/ai/provider';
import { ContentForm } from '@/components/ContentForm';

export const metadata = { title: 'Content' };

export default async function ContentPage() {
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const c = t.content;
  const repo = tenantRepo(db, ctx);
  const [sites, items, used, kws] = await Promise.all([repo.sites.list(), repo.content.list(), repo.content.aiThisMonth(), repo.keywords.list()]);
  const ai = aiConfig();
  const limit = ctx.isPlatformAdmin ? null : ctx.limits.aiArticlesPerMonth;
  const limitReached = limit !== null && used >= limit;
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const badge = { draft: 'b-wait', approved: 'b-live', published: 'b-live', archived: 'b-empty' } as const;

  return (
    <>
      <div className="page-head">
        <div><h1>{c.title}</h1><p>{c.subtitle}</p></div>
        <span className="badge b-empty">{c.limit}: {used} / {limit ?? '∞'}</span>
      </div>

      <section className="card" style={{ marginBottom: 14 }}>
        <h2>{c.new}{ai.configured && <span className="sub">{ai.provider} · {ai.model}</span>}</h2>
        {!ai.configured && <div className="alert alert-warn">{c.aiMissing}</div>}
        {limitReached && <div className="alert alert-err">{c.limitReached}</div>}
        {sites.length ? (
          <ContentForm t={c} sites={sites} keywords={[...new Set(kws.map((k) => k.keyword))]} disabled={!ai.configured || limitReached} />
        ) : <div className="empty">{c.noSites} <Link href="/sites" style={{ color: 'var(--gold)' }}>{t.analyzer.addSite}</Link></div>}
      </section>

      <section className="card">
        <h2>{c.list}</h2>
        {items.length ? (
          <table className="table">
            <thead><tr><th>{c.fTitle}</th><th className="hide-sm">{c.keyword}</th><th className="hide-sm">{c.language}</th><th>{t.analyzer.colStatus}</th><th /></tr></thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id}>
                  <td><div className="domain">{it.title}</div><span className="sub">{it.siteName} · {fmt.format(it.updatedAt)}{it.wordCount ? ` · ${it.wordCount} ${c.words}` : ''}</span></td>
                  <td className="hide-sm">{it.targetKeyword ?? '—'}</td>
                  <td className="hide-sm">{it.language.toUpperCase()}</td>
                  <td><span className={`badge ${badge[it.status]}`}>{c.status[it.status]}</span></td>
                  <td style={{ textAlign: 'right' }}><Link className="btn btn-ghost" href={`/content/${it.id}`}>{c.open}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="empty">{c.empty}</div>}
      </section>
    </>
  );
}
