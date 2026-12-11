import { requireUser } from '@/lib/auth';
import { providerStatus } from '@/lib/env';
import { getDict } from '@/i18n/server';

export const metadata = { title: 'Integrations' };

export default async function IntegrationsPage() {
  await requireUser();
  const { t } = await getDict();
  const st = providerStatus();
  const rows: { key: keyof typeof st; stage: number }[] = [
    { key: 'pagespeed', stage: 2 }, { key: 'redis', stage: 2 }, { key: 'ai', stage: 3 },
    { key: 'dataforseo', stage: 3 }, { key: 'google', stage: 4 }, { key: 'stripe', stage: 6 },
  ];
  return (
    <>
      <div className="page-head"><div><h1>{t.integrations.title}</h1><p>{t.integrations.subtitle}</p></div></div>
      <section className="card" style={{ maxWidth: 820 }}>
        {rows.map((r) => (
          <div className="svc" key={r.key}>
            <div>{t.integrations.services[r.key]}<small>{t.integrations.stage} {r.stage}</small></div>
            <span className={`badge ${st[r.key] ? 'b-live' : 'b-wait'}`}>{st[r.key] ? t.integrations.configured : t.integrations.missing}</span>
          </div>
        ))}
        <p className="hint" style={{ marginTop: 16 }}>{t.integrations.howto}</p>
      </section>
    </>
  );
}
