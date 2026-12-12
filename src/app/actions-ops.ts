'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/db/client';
import { opsRepo } from '@/db/tenant-ops';
import { adminRepo } from '@/db/admin';
import { requireUser } from '@/lib/auth';
import { PLAN_CODES, priceIds, stripe, stripeConfigured } from '@/lib/billing/stripe';
import { eq } from 'drizzle-orm';
import * as s from '@/db/schema';

const uuid = z.string().uuid();
const go = (path: string, site: string, q: string): never => redirect(`${path}?site=${site}&${q}`);
const res = (r: { ok?: true; error?: string }, ok = 'ok=queued') => (r.error ? `error=${r.error}` : ok);

async function base(formData: FormData) {
  const { ctx, user } = await requireUser();
  const site = uuid.safeParse(formData.get('siteId'));
  if (!site.success) redirect('/dashboard');
  return { repo: opsRepo(db, ctx), site: site.data, ctx, user };
}
const ids = (formData: FormData) => formData.getAll('ids').map(String).filter((x) => uuid.safeParse(x).success).slice(0, 300);

/* WordPress */
export async function wpConnectAction(formData: FormData) {
  const { repo, site } = await base(formData);
  const p = z.object({ username: z.string().trim().min(1).max(120), appPassword: z.string().trim().min(8).max(200) }).safeParse(Object.fromEntries(formData));
  if (!p.success) go('/wordpress', site, 'error=invalid');
  go('/wordpress', site, res(await repo.wp.connect(site, p.data!), 'ok=connected'));
}
export async function wpDisconnectAction(formData: FormData) {
  const { repo, site } = await base(formData);
  await repo.wp.disconnect(site);
  go('/wordpress', site, 'ok=disconnected');
}
export async function wpScanAction(formData: FormData) {
  const { repo, site } = await base(formData);
  go('/wordpress', site, res(await repo.wp.scan(site)));
}
export async function wpDecideAction(formData: FormData) {
  const { repo, site } = await base(formData);
  const sel = ids(formData);
  if (formData.get('decision') === 'reject') go('/wordpress', site, res(await repo.wp.reject(site, sel), 'ok=rejected'));
  const edits = sel.map((id) => ({ id, value: String(formData.get(`v_${id}`) ?? '') }));
  go('/wordpress', site, res(await repo.wp.approve(site, edits), 'ok=applying'));
}
export async function wpRollbackAction(formData: FormData) {
  const { repo, site } = await base(formData);
  go('/wordpress', site, res(await repo.wp.rollback(site, ids(formData))));
}
export async function wpPublishAction(formData: FormData) {
  const { ctx } = await requireUser();
  const id = uuid.safeParse(formData.get('id'));
  if (!id.success) redirect('/content');
  const status = formData.get('status') === 'publish' ? 'publish' : 'draft';
  const r = await opsRepo(db, ctx).wp.publish(id.data, status);
  revalidatePath(`/content/${id.data}`);
  redirect(`/content/${id.data}?${r.error ? `wpError=${r.error}` : 'wp=sent'}`);
}

/* Raporlar */
export async function generateReportAction(formData: FormData) {
  const { repo, site } = await base(formData);
  go('/reports', site, res(await repo.reports.generate(site, String(formData.get('period') ?? ''), String(formData.get('language') ?? 'tr'))));
}

/* AI görünürlük */
const csv = (v: FormDataEntryValue | null) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
export async function visAddAction(formData: FormData) {
  const { repo, site } = await base(formData);
  go('/visibility', site, res(await repo.vis.add(site, String(formData.get('prompt') ?? ''), csv(formData.get('brands')), csv(formData.get('competitors'))), 'ok=added'));
}
export async function visRemoveAction(formData: FormData) {
  const { repo, site } = await base(formData);
  const id = uuid.safeParse(formData.get('id'));
  if (id.success) await repo.vis.remove(id.data);
  go('/visibility', site, 'ok=removed');
}
export async function visToggleAction(formData: FormData) {
  const { repo, site } = await base(formData);
  const id = uuid.safeParse(formData.get('id'));
  if (id.success) await repo.vis.toggle(id.data);
  go('/visibility', site, 'ok=saved');
}
export async function visRunAction(formData: FormData) {
  const { repo, site } = await base(formData);
  go('/visibility', site, res(await repo.vis.run(site)));
}

/* Abonelik (Stripe) */
export async function checkoutAction(formData: FormData) {
  const { ctx, user } = await requireUser();
  if (!stripeConfigured()) redirect('/billing?error=not_configured');
  if (ctx.isPlatformAdmin) redirect('/billing');
  const plan = z.enum(PLAN_CODES).safeParse(formData.get('plan'));
  if (!plan.success) redirect('/billing?error=invalid');
  const [sub] = await db.select().from(s.subscriptions).where(eq(s.subscriptions.organizationId, ctx.organizationId)).limit(1);
  // Zaten aktif Stripe aboneliği varsa paket değişikliği portaldan yapılır (çift abonelik olmasın)
  if (sub?.stripeSubscriptionId && (sub.status === 'active' || sub.status === 'past_due') && sub.stripeCustomerId) {
    const portal = await stripe().billingPortal.sessions.create({ customer: sub.stripeCustomerId, return_url: `${process.env.APP_URL}/billing` });
    redirect(portal.url);
  }
  let url: string | null = null;
  try {
    const session = await stripe().checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceIds()[plan.data!]!, quantity: 1 }],
      client_reference_id: ctx.organizationId,
      ...(sub?.stripeCustomerId ? { customer: sub.stripeCustomerId } : { customer_email: user.email }),
      metadata: { orgId: ctx.organizationId, plan: plan.data! },
      subscription_data: { metadata: { orgId: ctx.organizationId } },
      allow_promotion_codes: true,
      success_url: `${process.env.APP_URL}/billing?ok=1`,
      cancel_url: `${process.env.APP_URL}/billing?canceled=1`,
    });
    url = session.url;
  } catch (e) {
    console.error('[stripe checkout]', e);
  }
  redirect(url ?? '/billing?error=provider_error');
}

export async function portalAction() {
  const { ctx } = await requireUser();
  if (!stripeConfigured()) redirect('/billing?error=not_configured');
  const [sub] = await db.select().from(s.subscriptions).where(eq(s.subscriptions.organizationId, ctx.organizationId)).limit(1);
  if (!sub?.stripeCustomerId) redirect('/billing?error=no_customer');
  let url: string | null = null;
  try {
    url = (await stripe().billingPortal.sessions.create({ customer: sub!.stripeCustomerId!, return_url: `${process.env.APP_URL}/billing` })).url;
  } catch (e) { console.error('[stripe portal]', e); }
  redirect(url ?? '/billing?error=provider_error');
}

/* Yönetim */
export async function adminSetSubscriptionAction(formData: FormData) {
  const { ctx } = await requireUser();
  if (!ctx.isPlatformAdmin) redirect('/dashboard');
  const p = z.object({
    orgId: uuid, planCode: z.enum(PLAN_CODES), status: z.enum(['trialing', 'active', 'past_due', 'canceled', 'manual']),
    addDays: z.coerce.number().int().min(0).max(3650).default(0),
  }).safeParse(Object.fromEntries(formData));
  if (!p.success) redirect('/admin?error=invalid');
  await adminRepo(db, ctx).setSubscription(p.data!.orgId, p.data!);
  revalidatePath('/admin');
  redirect('/admin?ok=saved');
}
