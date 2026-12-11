import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';

const STAGES = { analyzer: 2, keywords: 3, content: 3, google: 4, competitors: 4, reports: 5, visibility: 6, admin: 6 } as const;
type ModuleKey = keyof typeof STAGES;

/** Henüz aktif olmayan modüller. Çalışıyormuş gibi gösterilmez; hangi aşamada geleceği yazılır. */
export default async function ModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  if (!(module in STAGES)) notFound();
  const key = module as ModuleKey;
  const { ctx } = await requireUser();
  if (key === 'admin' && !ctx.isPlatformAdmin) redirect('/dashboard');
  const { t } = await getDict();
  const navKey = key as keyof typeof t.nav;
  return (
    <>
      <div className="page-head"><div><h1>{t.nav[navKey]}</h1></div></div>
      <section className="card soon-card">
        <span className="stage">{t.status.stage} {STAGES[key]}</span>
        <h2>{t.modules.title}</h2>
        <p>{t.modules[key]}</p>
        <p>{t.modules.body}</p>
      </section>
    </>
  );
}
