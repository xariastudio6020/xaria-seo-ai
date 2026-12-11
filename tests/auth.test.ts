/**
 * Giriş/kayıt kuralları – gerçek PostgreSQL ve gerçek Better Auth ile.
 * TEST_DATABASE_URL yoksa atlanır.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { sql as dsql } from 'drizzle-orm';
import postgres from 'postgres';
import * as schema from '../src/db/schema';
import { seedPlans } from '../src/db/seed';

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d('auth', () => {
  const client = postgres(url ?? 'postgres://invalid', { max: 2, onnotice: () => {} });
  const db = drizzle(client, { schema });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let auth: any;
  let signupOpen: () => Promise<boolean>;
  let setSignup: (v: 'true' | 'false') => void;

  const signUp = (email: string, password = 'Test-Passwort-123') =>
    auth.api.signUpEmail({ body: { email, password, name: email.split('@')[0] } });
  const reason = async (p: Promise<unknown>) => {
    try { await p; return 'ok'; } catch (e) { return (e as { body?: { message?: string } }).body?.message ?? String(e); }
  };

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: url, APP_URL: 'http://localhost:3000', ALLOW_SIGNUP: 'false',
      BETTER_AUTH_SECRET: 'test-secret-0123456789-0123456789-xyz', ENCRYPTION_KEY: 'test-key-0123456789-0123456789-abcdefg',
    });
    await db.execute(dsql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;`);
    await migrate(db, { migrationsFolder: './drizzle' });
    await seedPlans(db);
    const mod = await import('../src/lib/auth');
    auth = mod.getAuth();
    signupOpen = mod.signupOpen;
    const envMod = await import('../src/lib/env');
    setSignup = (v) => { process.env.ALLOW_SIGNUP = v; envMod.resetEnvCacheForTests(); };
  });

  afterAll(async () => { await client.end(); });

  it('boş sistemde kayıt açık; ilk kullanıcı yönetici organizasyonu alır', async () => {
    expect(await signupOpen()).toBe(true);
    expect(await reason(signUp('Cakar@Xaria.at'))).toBe('ok');
    const [u] = await db.select().from(schema.user);
    expect(u.email).toBe('cakar@xaria.at');
    const orgs = await db.select().from(schema.organizations);
    expect(orgs).toHaveLength(1);
    expect(orgs[0].isPlatformAdmin).toBe(true);
  });

  it('ikinci kayıt reddedilir ve kayıt sayfası kapanır (ALLOW_SIGNUP=false)', async () => {
    expect(await signupOpen()).toBe(false);
    expect(await reason(signUp('fremd@test.at'))).toBe('SIGNUP_CLOSED');
    expect(await db.select().from(schema.user)).toHaveLength(1);
  });

  it('kısa şifre kabul edilmez', async () => {
    setSignup('true');
    const r = await reason(signUp('kurz@test.at', 'kurz'));
    expect(r).not.toBe('ok');
    expect(r).not.toBe('SIGNUP_CLOSED');
  });

  it('ALLOW_SIGNUP=true iken yeni müşteri kayıt olur ama yönetici olmaz', async () => {
    expect(await signupOpen()).toBe(true);
    expect(await reason(signUp('kunde@test.at'))).toBe('ok');
    const orgs = await db.select().from(schema.organizations);
    expect(orgs.filter((o) => o.isPlatformAdmin)).toHaveLength(1);
    setSignup('false');
  });

  it('yanlış şifreyle giriş yapılamaz, doğru şifreyle yapılır', async () => {
    expect(await reason(auth.api.signInEmail({ body: { email: 'cakar@xaria.at', password: 'falsch-falsch-1' } }))).not.toBe('ok');
    expect(await reason(auth.api.signInEmail({ body: { email: 'cakar@xaria.at', password: 'Test-Passwort-123' } }))).toBe('ok');
  });

  it('veritabanı ikinci bir platform yöneticisine izin vermez', async () => {
    await expect(db.insert(schema.organizations).values({ name: 'X', isPlatformAdmin: true })).rejects.toThrow();
  });
});
