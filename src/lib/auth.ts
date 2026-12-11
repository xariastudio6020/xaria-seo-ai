import 'server-only';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { APIError } from 'better-auth/api';
import { count } from 'drizzle-orm';
import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { db } from '@/db/client';
import * as schema from '@/db/schema';
import { ensureOrganizationForUser, getUserContext, type UserContext } from '@/db/tenant';
import { env } from './env';

function createAuth() {
  const e = env();
  return betterAuth({
    appName: 'XARIA SEO AI',
    baseURL: e.APP_URL,
    secret: e.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
    }),
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128, autoSignIn: true },
    session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 },
    rateLimit: { enabled: true, window: 60, max: 30, customRules: { '/sign-in/email': { window: 60, max: 8 }, '/sign-up/email': { window: 60, max: 5 } } },
    advanced: { useSecureCookies: e.APP_URL.startsWith('https://') },
    databaseHooks: {
      user: {
        create: {
          // İlk kullanıcı her zaman kayıt olabilir; sonrası ALLOW_SIGNUP=true ise.
          before: async (user) => {
            if (env().ALLOW_SIGNUP !== 'true') {
              const [{ n }] = await db.select({ n: count() }).from(schema.user);
              if (Number(n) > 0) throw new APIError('FORBIDDEN', { message: 'SIGNUP_CLOSED' });
            }
            return { data: { ...user, email: String(user.email).toLowerCase() } };
          },
          after: async (user) => {
            await ensureOrganizationForUser(db, { id: user.id, name: user.name, email: user.email });
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

let instance: ReturnType<typeof createAuth> | null = null;
export function getAuth() {
  if (!instance) instance = createAuth();
  return instance;
}

/** Kayıt açık mı? İlk kullanıcı her zaman kayıt olabilir; sonrası ALLOW_SIGNUP=true ise. */
export async function signupOpen(): Promise<boolean> {
  if (env().ALLOW_SIGNUP === 'true') return true;
  const [{ n }] = await db.select({ n: count() }).from(schema.user);
  return Number(n) === 0;
}

/**
 * Oturumu açık kullanıcı ve organizasyonu. Yoksa giriş sayfasına yönlendirir.
 * React cache: aynı istekte layout ve sayfa çağırsa da veritabanına bir kez gidilir.
 * İstekler arası önbellek yok; paket veya yetki değişikliği hemen geçerli olur.
 */
export const requireUser = cache(async (): Promise<{ user: { id: string; name: string; email: string }; ctx: UserContext }> => {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect('/login');
  let ctx = await getUserContext(db, session.user.id);
  if (!ctx) {
    await ensureOrganizationForUser(db, session.user);
    ctx = await getUserContext(db, session.user.id);
  }
  if (!ctx) redirect('/login');
  return { user: session.user, ctx };
});
