/**
 * Platform yönetimi (sadece XARIA yönetici organizasyonu). Her fonksiyon önce yetkiyi kontrol eder.
 */
import { desc, eq, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as s from './schema';
import type { UserContext } from './tenant';

type DB = PostgresJsDatabase<typeof s>;

export class AdminError extends Error {}

export function adminRepo(db: DB, ctx: Pick<UserContext, 'isPlatformAdmin' | 'userId' | 'organizationId'>) {
  if (!ctx.isPlatformAdmin) throw new AdminError('forbidden');
  const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); };

  return {
    overview: async () => {
      const ms = monthStart().toISOString();
      const orgs = await db.execute<{
        id: string; name: string; is_platform_admin: boolean; created_at: Date; owner: string | null; plan: string | null; plan_name: string | null; price_cents: number | null;
        status: string | null; period_end: Date | null; cancel_at_end: boolean | null; stripe: string | null; sites: number; tokens: number; cost_cents: number;
      }>(sql`
        select o.id, o.name, o.is_platform_admin, o.created_at,
          (select u.email from memberships m join "user" u on u.id = m.user_id where m.organization_id = o.id and m.role = 'owner' limit 1) as owner,
          sub.plan_code as plan, p.name as plan_name, p.price_cents, sub.status, sub.current_period_end as period_end, sub.cancel_at_period_end as cancel_at_end, sub.stripe_subscription_id as stripe,
          (select count(*)::int from sites st where st.organization_id = o.id) as sites,
          (select coalesce(sum(amount), 0)::float from usage_events ue where ue.organization_id = o.id and ue.kind = 'ai_tokens' and ue.created_at >= ${ms}) as tokens,
          (select coalesce(sum(cost_cents), 0)::float from usage_events ue where ue.organization_id = o.id and ue.created_at >= ${ms}) as cost_cents
        from organizations o
        left join subscriptions sub on sub.organization_id = o.id
        left join plans p on p.code = sub.plan_code
        order by o.is_platform_admin desc, o.created_at desc`);
      const list = [...orgs];
      const customers = list.filter((o) => !o.is_platform_admin);
      const active = customers.filter((o) => o.status === 'active');
      return {
        orgs: list,
        stats: {
          customers: customers.length,
          active: active.length,
          trials: customers.filter((o) => o.status === 'trialing' && o.period_end && new Date(o.period_end).getTime() > Date.now()).length,
          // MRR: sadece Stripe'ta "active" olan aboneliklerin paket fiyatı (tahmin değil, mevcut aboneliklerin toplamı)
          mrrCents: active.reduce((a, o) => a + Number(o.price_cents ?? 0), 0),
          costCents: list.reduce((a, o) => a + Number(o.cost_cents ?? 0), 0),
        },
      };
    },
    plans: () => db.select().from(s.plans).orderBy(s.plans.sortOrder),
    /** Elle paket/durum değişikliği (ör. fatura ile ödeyen müşteri, deneme uzatma). */
    setSubscription: async (orgId: string, v: { planCode: string; status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'manual'; addDays: number }) => {
      const [org] = await db.select().from(s.organizations).where(eq(s.organizations.id, orgId)).limit(1);
      if (!org || org.isPlatformAdmin) throw new AdminError('invalid');
      const [plan] = await db.select().from(s.plans).where(eq(s.plans.code, v.planCode)).limit(1);
      if (!plan) throw new AdminError('invalid');
      const [cur] = await db.select().from(s.subscriptions).where(eq(s.subscriptions.organizationId, orgId)).limit(1);
      const base = cur?.currentPeriodEnd && cur.currentPeriodEnd.getTime() > Date.now() ? cur.currentPeriodEnd : new Date();
      const periodEnd = v.addDays > 0 ? new Date(base.getTime() + v.addDays * 86_400_000) : cur?.currentPeriodEnd ?? null;
      const values = { planCode: v.planCode, status: v.status, currentPeriodEnd: periodEnd, updatedAt: new Date() };
      await db.insert(s.subscriptions).values({ organizationId: orgId, ...values }).onConflictDoUpdate({ target: s.subscriptions.organizationId, set: values });
      await db.insert(s.auditLogs).values({ organizationId: ctx.organizationId, userId: ctx.userId, action: 'admin.subscription_set', target: orgId, meta: { ...v } });
    },
    audit: () => db.select({ id: s.auditLogs.id, action: s.auditLogs.action, target: s.auditLogs.target, createdAt: s.auditLogs.createdAt, org: s.organizations.name })
      .from(s.auditLogs).leftJoin(s.organizations, eq(s.organizations.id, s.auditLogs.organizationId)).orderBy(desc(s.auditLogs.createdAt)).limit(60),
  };
}
