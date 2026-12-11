import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { removeSite } from '@/app/actions';
import { SiteForm } from '@/components/SiteForm';
import { ConfirmButton } from '@/components/ConfirmButton';

export const metadata = { title: 'Websites' };

export default async function SitesPage() {
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const sites = await tenantRepo(db, ctx).sites.list();
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const limit = ctx.isPlatformAdmin ? '∞' : String(ctx.limits.sites);

  return (
    <>
      <div className="page-head">
        <div><h1>{t.sites.title}</h1><p>{t.sites.subtitle}</p></div>
        <span className="badge b-empty">{t.sites.limitInfo}: {sites.length} / {limit}</span>
      </div>
      <section className="card" style={{ marginBottom: 14 }}>
        <SiteForm t={t.sites} />
      </section>
      <section className="card">
        {sites.length ? (
          <table className="table">
            <thead><tr><th>{t.sites.url}</th><th className="hide-sm">{t.sites.language}</th><th className="hide-sm">{t.sites.addedOn}</th><th /></tr></thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.id}>
                  <td><div className="domain">{s.name}</div><a className="sub" href={s.url} target="_blank" rel="noopener noreferrer nofollow">{s.url}</a></td>
                  <td className="hide-sm">{s.defaultLanguage.toUpperCase()}</td>
                  <td className="hide-sm sub">{fmt.format(s.createdAt)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <form action={removeSite}>
                      <input type="hidden" name="id" value={s.id} />
                      <ConfirmButton label={t.sites.remove} confirm={t.sites.confirmRemove} />
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="empty">{t.sites.empty}</div>}
      </section>
    </>
  );
}
