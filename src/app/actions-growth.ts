'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { db } from '@/db/client';
import { growthRepo } from '@/db/tenant-growth';
import { requireUser } from '@/lib/auth';
import { dfsConfigured, LOCATIONS } from '@/lib/keywords/dataforseo';

const uuid = z.string().uuid();
const back = (path: string, site: string, q: string): never => redirect(`${path}?site=${site}&${q}`);

async function ctxAndSite(formData: FormData) {
  const { ctx } = await requireUser();
  const site = uuid.safeParse(formData.get('siteId'));
  if (!site.success) redirect('/dashboard');
  return { repo: growthRepo(db, ctx), site: site.data, ctx };
}
const res = (r: { ok?: true; error?: string }, ok = 'ok=queued') => (r.error ? `error=${r.error}` : ok);

/* Search Console */
export async function gscSyncNow(formData: FormData) {
  const { repo, site } = await ctxAndSite(formData);
  back('/search-console', site, res(await repo.gsc.sync(site)));
}
export async function gscChooseProperty(formData: FormData) {
  const { repo, site } = await ctxAndSite(formData);
  const p = z.string().min(3).max(300).safeParse(formData.get('property'));
  if (!p.success) back('/search-console', site, 'error=invalid');
  back('/search-console', site, res(await repo.gsc.setProperty(site, p.data!)));
}
export async function gscDisconnect(formData: FormData) {
  const { repo, site } = await ctxAndSite(formData);
  await repo.gsc.disconnect(site);
  back('/search-console', site, 'ok=disconnected');
}

/* Sıralama */
export async function rankCheckNow(formData: FormData) {
  const { repo, site } = await ctxAndSite(formData);
  if (!dfsConfigured()) back('/rankings', site, 'error=dfs_not_configured');
  back('/rankings', site, res(await repo.rankings.checkNow(site)));
}

/* Rakipler */
export async function addCompetitor(formData: FormData) {
  const { repo, site } = await ctxAndSite(formData);
  const url = z.string().trim().min(3).max(200).safeParse(formData.get('url'));
  if (!url.success) back('/competitors', site, 'error=invalid');
  const name = z.string().trim().max(80).safeParse(formData.get('name') ?? '');
  back('/competitors', site, res(await repo.competitors.add(site, url.data!, name.success ? name.data : undefined)));
}
export async function removeCompetitor(formData: FormData) {
  const { repo, site } = await ctxAndSite(formData);
  const id = uuid.safeParse(formData.get('id'));
  if (id.success) await repo.competitors.remove(id.data);
  back('/competitors', site, 'ok=removed');
}
export async function analyzeCompetitors(formData: FormData) {
  const { repo, site, ctx } = await ctxAndSite(formData);
  if (!ctx.limits.competitors && !ctx.isPlatformAdmin) back('/competitors', site, 'error=plan');
  back('/competitors', site, res(await repo.competitors.checkNow(site)));
}
export async function competitorKeywordsNow(formData: FormData) {
  const { repo, site, ctx } = await ctxAndSite(formData);
  if (!ctx.limits.competitors && !ctx.isPlatformAdmin) back('/competitors', site, 'error=plan');
  if (!dfsConfigured()) back('/competitors', site, 'error=dfs_not_configured');
  const loc = z.enum(LOCATIONS.map((l) => l.name) as [string, ...string[]]).safeParse(formData.get('location'));
  const lang = z.enum(['de', 'tr', 'en']).safeParse(formData.get('language'));
  if (!loc.success || !lang.success) back('/competitors', site, 'error=invalid');
  back('/competitors', site, res(await repo.competitors.keywordsNow(site, loc.data!, lang.data!), 'ok=kw'));
}
