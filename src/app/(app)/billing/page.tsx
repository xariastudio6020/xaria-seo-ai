import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import * as s from '@/db/schema';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { stripeConfigured } from '@/lib/billing/stripe';
import { checkoutAction, portalAction } from '@/app/actions-ops';

export const metadata = { title: 'Billing' };
type SP = Promise<Record<string, string | undefined>>;

export default async function BillingPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const b = t.billing;
  const [plans, [sub]] = await Promise.all([
    db.select().from(s.plans).where(eq(s.plans.active, true)).orderBy(s.plans.sortOrder),
    db.select().from(s.subscriptions).where(eq(s.subscriptions.organizationId, ctx.organizationId)).limit(1),
  ]);
  const df = new Intl.DateTimeFormat(locale, { dateStyle: 'long' });
  const money = (c: number, cur: string) => new Intl.NumberFormat(locale, { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(c / 100);
  const online = stripeConfigured();
  const st = sub?.status ?? 'canceled';
  const fill = (tpl: string, n: number) => tpl.replace('{n}', String(n));
  const errs = b.errors as Record<string, string>;

  return (
    <>
      <div className="page-head"><div><h1>{b.title}</h1><p>{b.subtitle}</p></div></div>
      {sp.ok && <div className="alert alert-ok">{b.ok}</div>}
      {sp.canceled && <div className="alert alert-warn">{b.canceled}</div>}
      {sp.error && <div className="alert alert-err">{errs[sp.error] ?? errs.provider_error}</div>}
      {ctx.isPlatformAdmin ? <section className="card"><p>{b.admin}</p></section> : (
        <>
          {ctx.locked && <div className="alert alert-err">{b.locked}</div>}
          {st === 'past_due' && <div className="alert alert-warn">{b.pastDue}</div>}
          <section className="card" style={{ marginBottom: 14 }}>
            <div className="gsc-head">
              <div>
                <div className="stat-label">{b.current}</div>
                <div className="stat-value">{plans.find((p) => p.code === sub?.planCode)?.name ?? '—'}</div>
                <span className={`badge ${ctx.locked ? 'b-err' : st === 'active' || st === 'manual' ? 'b-live' : 'b-wait'}`}>{(b.status as Record<string, string>)[st]}</span>
                {sub?.currentPeriodEnd && <div className="sub" style={{ marginTop: 8 }}>{st === 'trialing' ? b.trialEnds : sub.cancelAtPeriodEnd ? b.endsAt : b.renews}: {df.format(sub.currentPeriodEnd)}{sub.cancelAtPeriodEnd ? ` · ${b.cancelAtEnd}` : ''}</div>}
              </div>
              {online && sub?.stripeCustomerId && <form action={portalAction}><button className="btn btn-ghost">{b.manage}</button></form>}
            </div>
          </section>
          {!online && <div className="notes" style={{ marginBottom: 14 }}><p>{b.notConfigured}</p></div>}
          <div className="plans">
            {plans.map((p) => {
              const isCur = p.code === sub?.planCode && (st === 'active' || st === 'manual');
              const L = p.limits;
              const feats = [fill(b.features.sites, L.sites), fill(b.features.ai, L.aiArticlesPerMonth),
                ...(L.keywordResearch ? [b.features.kw] : []), ...(L.competitors ? [b.features.comp] : []), ...(L.searchConsole ? [b.features.gsc] : []),
                ...(L.pdfReports ? [b.features.pdf] : []), ...(L.aiVisibility ? [b.features.vis] : []), ...(L.prioritySupport ? [b.features.support] : [])];
              return (
                <section key={p.code} className={`card plan${isCur ? ' plan-cur' : ''}`}>
                  <h2>{p.name}</h2>
                  <div className="price">{money(p.priceCents, p.currency)}<span className="sub">{b.perMonth}</span></div>
                  <ul>{feats.map((f) => <li key={f}>{f}</li>)}</ul>
                  {isCur ? <span className="badge b-live">{b.currentPlan}</span>
                    : online && <form action={checkoutAction}><input type="hidden" name="plan" value={p.code} /><button className="btn btn-gold" style={{ width: '100%' }}>{b.choose}</button></form>}
                </section>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
