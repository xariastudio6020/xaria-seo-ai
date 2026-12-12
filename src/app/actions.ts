'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { LOCALES, type Locale } from '@/i18n/dictionaries';

export async function setLocale(formData: FormData) {
  const lang = String(formData.get('lang')) as Locale;
  if (!LOCALES.includes(lang)) return;
  (await cookies()).set('lang', lang, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', httpOnly: true });
  revalidatePath('/', 'layout');
}

export type SiteFormState = { ok?: boolean; error?: string } | null;

const siteSchema = z.object({
  url: z.string().max(300),
  name: z.string().max(120).optional(),
  language: z.enum(['de', 'tr', 'en']).default('de'),
});

export async function addSite(_prev: SiteFormState, formData: FormData): Promise<SiteFormState> {
  const { ctx } = await requireUser();
  const parsed = siteSchema.safeParse({
    url: formData.get('url') ?? '',
    name: formData.get('name') || undefined,
    language: formData.get('language') || 'de',
  });
  if (!parsed.success) return { error: 'invalid' };
  const res = await tenantRepo(db, ctx).sites.add(parsed.data);
  if (!res.ok) return { error: res.error };
  revalidatePath('/sites');
  revalidatePath('/dashboard');
  return { ok: true };
}

export async function removeSite(formData: FormData) {
  const { ctx } = await requireUser();
  const id = z.string().uuid().safeParse(formData.get('id'));
  if (!id.success) return;
  await tenantRepo(db, ctx).sites.remove(id.data);
  revalidatePath('/sites');
  revalidatePath('/dashboard');
}

export type CrawlFormState = { error?: string } | null;

export async function startCrawl(_prev: CrawlFormState, formData: FormData): Promise<CrawlFormState> {
  const { ctx } = await requireUser();
  const siteId = z.string().uuid().safeParse(formData.get('siteId'));
  if (!siteId.success) return { error: 'invalid' };
  const res = await tenantRepo(db, ctx).crawls.start(siteId.data);
  if (!res.ok) return { error: res.error };
  revalidatePath('/analyzer');
  revalidatePath('/dashboard');
  redirect(`/analyzer/${res.crawlId}`);
}
