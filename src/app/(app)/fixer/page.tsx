import Link from 'next/link';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { aiConfig } from '@/lib/ai/provider';
import { FixerForm } from '@/components/FixerForm';

export const metadata = { title: 'Fix package' };

export default async function FixerPage() {
  const { ctx } = await requireUser();
  const { t } = await getDict();
  const f = t.fixer;
  const sites = await tenantRepo(db, ctx).sites.list();
  return (
    <>
      <div className="page-head"><div><h1>{f.title}</h1><p>{f.subtitle}</p></div></div>
      <div className="editor">
        <section className="card">
          {sites.length
            ? <FixerForm t={f} ft={t.ftp} aiReady={aiConfig().configured} sites={sites.map((s) => ({ id: s.id, name: s.name, url: s.url, defaultLanguage: s.defaultLanguage }))} />
            : <div className="empty">{t.analyzer.noSites} <Link href="/sites" style={{ color: 'var(--gold)' }}>{t.analyzer.addSite}</Link></div>}
        </section>
        <aside style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="card">
            <ol className="steps">{f.how.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </section>
          <section className="card"><p className="hint" style={{ lineHeight: 1.7 }}>🛡 {f.safe}</p></section>
        </aside>
      </div>
    </>
  );
}
