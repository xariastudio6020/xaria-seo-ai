import { db } from '@/db/client';
import { handleEvent, stripe, stripeConfigured } from '@/lib/billing/stripe';

export const dynamic = 'force-dynamic';

/** Stripe webhook. Oturum gerektirmez; imza STRIPE_WEBHOOK_SECRET ile doğrulanır. */
export async function POST(req: Request) {
  if (!stripeConfigured()) return new Response('not configured', { status: 404 });
  const sig = req.headers.get('stripe-signature');
  if (!sig) return new Response('missing signature', { status: 400 });
  const raw = await req.text();
  let event;
  try {
    event = stripe().webhooks.constructEvent(raw, sig, process.env.STRIPE_WEBHOOK_SECRET!.trim(), 300);
  } catch {
    return new Response('bad signature', { status: 400 });
  }
  try {
    const r = await handleEvent(db, event, (id) => stripe().subscriptions.retrieve(id));
    return Response.json({ received: true, ...r });
  } catch (e) {
    console.error('[stripe]', e);
    return new Response('error', { status: 500 }); // Stripe tekrar dener
  }
}
