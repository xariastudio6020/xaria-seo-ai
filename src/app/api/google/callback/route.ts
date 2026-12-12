import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { getUserContext } from '@/db/tenant';
import * as s from '@/db/schema';
import { getAuth } from '@/lib/auth';
import { encryptJson } from '@/lib/crypto';
import { exchangeCode, GoogleError, listProperties, matchProperty, revokeToken } from '@/lib/google/gsc';
import { readState, STATE_COOKIE } from '@/lib/google/state';
import { enqueue } from '@/lib/jobs/queue';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const app = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  const url = new URL(req.url);
  const jar = await cookies();
  const raw = jar.get(STATE_COOKIE)?.value;
  const done = (q: string) => {
    const res = NextResponse.redirect(`${app}/search-console${q}`);
    res.cookies.set(STATE_COOKIE, '', { path: '/api/google/callback', maxAge: 0 });
    return res;
  };

  const st = readState(raw, url.searchParams.get('state'), process.env.BETTER_AUTH_SECRET ?? '');
  if (!st) return done('?error=state');
  const siteQ = `?site=${st.site}`;
  if (url.searchParams.get('error')) return done(`${siteQ}&error=denied`);
  const code = url.searchParams.get('code');
  if (!code) return done(`${siteQ}&error=denied`);

  // Aynı kullanıcı ve aynı firma mı?
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session || session.user.id !== st.uid) return done('?error=state');
  const ctx = await getUserContext(db, session.user.id);
  if (!ctx || ctx.organizationId !== st.org) return done('?error=state');
  const [site] = await db.select().from(s.sites).where(and(eq(s.sites.id, st.site), eq(s.sites.organizationId, ctx.organizationId))).limit(1);
  if (!site) return done('?error=invalid');

  try {
    const tok = await exchangeCode(code, st.v);
    const props = await listProperties(tok.accessToken);
    if (!props.length) { await revokeToken(tok.refreshToken); return done(`${siteQ}&error=no_properties`); }
    const property = matchProperty(props, site.url);
    const values = {
      organizationId: ctx.organizationId, siteId: site.id, provider: 'google_search_console' as const, status: 'connected' as const,
      encryptedCredentials: encryptJson({ refreshToken: tok.refreshToken }, process.env.ENCRYPTION_KEY ?? ''),
      meta: { property, properties: props.slice(0, 100).map((p) => p.siteUrl), connectedBy: session.user.email, connectedAt: new Date().toISOString() },
      updatedAt: new Date(),
    };
    const [old] = await db.select().from(s.integrations).where(and(eq(s.integrations.siteId, site.id), eq(s.integrations.provider, 'google_search_console'))).limit(1);
    if (old) await db.update(s.integrations).set(values).where(eq(s.integrations.id, old.id));
    else await db.insert(s.integrations).values(values);
    await db.insert(s.auditLogs).values({ organizationId: ctx.organizationId, userId: session.user.id, action: 'gsc.connected', target: site.domain, meta: { property } });
    if (property) await enqueue(db, { organizationId: ctx.organizationId, siteId: site.id, type: 'gsc_sync' });
    return done(`${siteQ}&${property ? 'connected=1' : 'choose=1'}`);
  } catch (e) {
    const c = e instanceof GoogleError ? e.code : 'provider_error';
    if (!(e instanceof GoogleError)) console.error('[google]', e);
    return done(`${siteQ}&error=${c}`);
  }
}
