/**
 * Stripe abonelikleri: Checkout (ödeme sayfası Stripe'ta), müşteri portalı (kart, fatura, iptal) ve webhook.
 * Kart bilgisi bu sisteme hiç gelmez. Abonelik durumu sadece imzası doğrulanmış webhook ile değişir.
 */
import Stripe from 'stripe';
import { eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as s from '../../db/schema';

type DB = PostgresJsDatabase<typeof s>;
type Env = Record<string, string | undefined>;

export const PLAN_CODES = ['basic', 'pro', 'business'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export function priceIds(env: Env = process.env): Record<PlanCode, string | undefined> {
  return { basic: env.STRIPE_PRICE_BASIC?.trim(), pro: env.STRIPE_PRICE_PRO?.trim(), business: env.STRIPE_PRICE_BUSINESS?.trim() };
}

export function stripeConfigured(env: Env = process.env) {
  const p = priceIds(env);
  return Boolean(env.STRIPE_SECRET_KEY?.trim() && env.STRIPE_WEBHOOK_SECRET?.trim() && p.basic && p.pro && p.business);
}

export function planForPrice(priceId: string | null | undefined, env: Env = process.env): PlanCode | null {
  const p = priceIds(env);
  return (PLAN_CODES.find((c) => p[c] && p[c] === priceId) ?? null);
}

let client: Stripe | null = null;
export function stripe(env: Env = process.env) {
  if (!client) client = new Stripe(env.STRIPE_SECRET_KEY!.trim(), { maxNetworkRetries: 2, timeout: 30_000 });
  return client;
}

export function mapStatus(st: Stripe.Subscription.Status): 'trialing' | 'active' | 'past_due' | 'canceled' {
  switch (st) {
    case 'trialing': return 'trialing';
    case 'active': return 'active';
    case 'past_due': case 'unpaid': case 'incomplete': case 'paused': return 'past_due';
    default: return 'canceled';
  }
}

/** Stripe aboneliğini organizasyonun aboneliğine yazar. Organizasyon metadata.orgId veya müşteri ID ile bulunur. */
export async function syncSubscription(db: DB, sub: Stripe.Subscription, env: Env = process.env) {
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  let orgId = sub.metadata?.orgId ?? null;
  if (!orgId) {
    const [row] = await db.select({ org: s.subscriptions.organizationId }).from(s.subscriptions).where(eq(s.subscriptions.stripeCustomerId, customerId)).limit(1);
    orgId = row?.org ?? null;
  }
  if (!orgId) return { ok: false as const, reason: 'org_not_found' };
  const item = sub.items?.data?.[0];
  const plan = planForPrice(item?.price?.id, env);
  // Yeni API'de dönem sonu kalem üzerinde; eski API'de abonelik üzerinde
  const periodEnd = (item as unknown as { current_period_end?: number })?.current_period_end ?? (sub as unknown as { current_period_end?: number }).current_period_end ?? null;
  const values = {
    status: mapStatus(sub.status), stripeCustomerId: customerId, stripeSubscriptionId: sub.id,
    currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null, cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end), updatedAt: new Date(),
    ...(plan ? { planCode: plan } : {}),
  };
  const [org] = await db.select({ admin: s.organizations.isPlatformAdmin }).from(s.organizations).where(eq(s.organizations.id, orgId)).limit(1);
  if (!org) return { ok: false as const, reason: 'org_not_found' };
  if (org.admin) return { ok: false as const, reason: 'platform_admin' }; // yönetici hesabı Stripe'tan etkilenmez
  await db.insert(s.subscriptions).values({ organizationId: orgId, planCode: plan ?? 'basic', ...values })
    .onConflictDoUpdate({ target: s.subscriptions.organizationId, set: values });
  await db.insert(s.auditLogs).values({ organizationId: orgId, action: 'billing.subscription_synced', target: sub.id, meta: { status: sub.status, plan } });
  return { ok: true as const, orgId, plan, status: values.status };
}

/** İmzası doğrulanmış olayı işler; aynı olay ikinci kez gelirse atlanır. */
export async function handleEvent(db: DB, event: Stripe.Event, fetchSub: (id: string) => Promise<Stripe.Subscription>, env: Env = process.env) {
  const fresh = await db.insert(s.stripeEvents).values({ id: event.id, type: event.type }).onConflictDoNothing().returning({ id: s.stripeEvents.id });
  if (!fresh.length) return { skipped: true };
  try {
    return await process_(db, event, fetchSub, env);
  } catch (e) {
    // İşlenemediyse kaydı sil: Stripe tekrar gönderdiğinde yeniden denenir
    await db.delete(s.stripeEvents).where(eq(s.stripeEvents.id, event.id));
    throw e;
  }
}

async function process_(db: DB, event: Stripe.Event, fetchSub: (id: string) => Promise<Stripe.Subscription>, env: Env) {
  switch (event.type) {
    case 'checkout.session.completed': {
      const cs = event.data.object as Stripe.Checkout.Session;
      if (cs.mode !== 'subscription' || !cs.subscription) return { ignored: true };
      const sub = await fetchSub(typeof cs.subscription === 'string' ? cs.subscription : cs.subscription.id);
      if (!sub.metadata?.orgId && cs.client_reference_id) sub.metadata = { ...sub.metadata, orgId: cs.client_reference_id };
      return syncSubscription(db, sub, env);
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return syncSubscription(db, event.data.object as Stripe.Subscription, env);
    case 'invoice.payment_failed': {
      const inv = event.data.object as Stripe.Invoice & { subscription?: string | null; parent?: { subscription_details?: { subscription?: string } } };
      const subId = inv.parent?.subscription_details?.subscription ?? inv.subscription;
      if (subId) return syncSubscription(db, await fetchSub(String(subId)), env);
      return { ignored: true };
    }
    default:
      return { ignored: true };
  }
}
