import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/db/client';
import { getUserContext, tenantRepo } from '@/db/tenant';
import { getAuth } from '@/lib/auth';
import { authUrl, googleConfigured, pkcePair } from '@/lib/google/gsc';
import { newState, STATE_COOKIE } from '@/lib/google/state';

export const dynamic = 'force-dynamic';

/** Google'a yönlendirir. Sadece giriş yapmış, planı Search Console içeren kullanıcı, kendi sitesi için. */
export async function GET(req: Request) {
  const app = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  const back = (q: string) => NextResponse.redirect(`${app}/search-console${q}`);
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return NextResponse.redirect(`${app}/login`);
  const ctx = await getUserContext(db, session.user.id);
  if (!ctx) return NextResponse.redirect(`${app}/login`);
  const siteId = z.string().uuid().safeParse(new URL(req.url).searchParams.get('site'));
  if (!siteId.success) return back('?error=invalid');
  if (!googleConfigured()) return back(`?site=${siteId.data}&error=not_configured`);
  if (!ctx.limits.searchConsole && !ctx.isPlatformAdmin) return back(`?site=${siteId.data}&error=plan`);
  const site = await tenantRepo(db, ctx).sites.get(siteId.data);
  if (!site) return back('?error=invalid');

  const { verifier, challenge } = pkcePair();
  const { state, cookie } = newState({ v: verifier, uid: session.user.id, org: ctx.organizationId, site: site.id }, process.env.BETTER_AUTH_SECRET ?? '');
  const res = NextResponse.redirect(authUrl(state.n, challenge));
  res.cookies.set(STATE_COOKIE, cookie, {
    httpOnly: true, sameSite: 'lax', secure: app.startsWith('https://'), path: '/api/google/callback', maxAge: 600,
  });
  return res;
}
