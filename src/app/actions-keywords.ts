'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { DfsError, groupKeywords, isLongTail, LOCATIONS, researchKeyword, dfsConfigured } from '@/lib/keywords/dataforseo';
import { keywordIdeas } from '@/lib/keywords/ideas';
import { AiError, aiConfig } from '@/lib/ai/provider';

export type ResearchRow = {
  keyword: string; searchVolume: number | null; difficulty: number | null; intent: string | null;
  cpc: number | null; competition: number | null; group: string; longTail: boolean;
};
export type ResearchState = {
  error?: string; mode?: 'data' | 'ideas'; rows?: ResearchRow[]; siteId?: string; location?: string; language?: string; costUsd?: number;
} | null;

const input = z.object({
  siteId: z.string().uuid(),
  seed: z.string().trim().min(2).max(80),
  location: z.enum(LOCATIONS.map((l) => l.name) as [string, ...string[]]),
  language: z.enum(['de', 'tr', 'en']),
  mode: z.enum(['data', 'ideas']),
});

export async function researchKeywords(_prev: ResearchState, formData: FormData): Promise<ResearchState> {
  const { ctx } = await requireUser();
  const p = input.safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: 'invalid' };
  if (!ctx.isPlatformAdmin && !ctx.limits.keywordResearch) return { error: 'plan' };
  const repo = tenantRepo(db, ctx);
  const site = await repo.sites.get(p.data.siteId);
  if (!site) return { error: 'invalid' };
  const base = { siteId: site.id, location: p.data.location, language: p.data.language };

  try {
    if (p.data.mode === 'data') {
      if (!dfsConfigured()) return { error: 'not_configured' };
      const { items, cost } = await researchKeyword(p.data.seed, p.data.location, p.data.language);
      await repo.logUsage('dataforseo_call', 3, { seed: p.data.seed, location: p.data.location }, Math.round(cost * 100 * 100) / 100);
      const rows = groupKeywords(items, p.data.seed).map((k) => ({
        keyword: k.keyword, searchVolume: k.searchVolume, difficulty: k.difficulty, intent: k.intent,
        cpc: k.cpc, competition: k.competition, group: k.group, longTail: isLongTail(k.keyword),
      }));
      return { ...base, mode: 'data', rows, costUsd: cost };
    }
    if (!aiConfig().configured) return { error: 'not_configured' };
    const { items, usage } = await keywordIdeas(p.data.seed, p.data.language, p.data.location, site.name);
    await repo.logUsage('ai_tokens', usage.inputTokens + usage.outputTokens, { purpose: 'keyword_ideas', model: usage.model, input: usage.inputTokens, output: usage.outputTokens });
    const rows = groupKeywords(items.map((i) => ({ ...i, searchVolume: null })), p.data.seed).map((k) => ({
      keyword: k.keyword, searchVolume: null, difficulty: null, intent: k.intent, cpc: null, competition: null, group: k.group, longTail: isLongTail(k.keyword),
    }));
    return { ...base, mode: 'ideas', rows };
  } catch (e) {
    if (e instanceof DfsError || e instanceof AiError) return { error: e.code };
    console.error('[keywords]', e);
    return { error: 'provider_error' };
  }
}

export type SaveState = { saved?: number; error?: string } | null;

const saveInput = z.object({
  siteId: z.string().uuid(),
  location: z.string().max(60),
  language: z.enum(['de', 'tr', 'en']),
  mode: z.enum(['data', 'ideas']),
  rows: z.array(z.object({
    keyword: z.string().min(1).max(120), searchVolume: z.number().nullable(), difficulty: z.number().nullable(), intent: z.string().nullable(),
    cpc: z.number().nullable(), competition: z.number().nullable(), group: z.string().max(120),
  })).max(300),
});

export async function saveKeywords(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const { ctx } = await requireUser();
  let payload: unknown;
  try { payload = JSON.parse(String(formData.get('payload') ?? '')); } catch { return { error: 'invalid' }; }
  const p = saveInput.safeParse(payload);
  if (!p.success) return { error: 'invalid' };
  const ideas = p.data.mode === 'ideas';
  const n = await tenantRepo(db, ctx).keywords.save(p.data.siteId, p.data.location, p.data.language, p.data.rows.map((r) => ({
    keyword: r.keyword,
    // AI fikirlerinde sayı kabul edilmez – istemci ne gönderirse göndersin
    searchVolume: ideas ? null : r.searchVolume, difficulty: ideas ? null : r.difficulty, intent: r.intent,
    cpc: ideas ? null : r.cpc, competition: ideas ? null : r.competition, groupName: r.group, dataSource: ideas ? null : 'dataforseo',
  })));
  revalidatePath('/keywords');
  revalidatePath('/dashboard');
  return { saved: n };
}

export async function removeKeyword(formData: FormData) {
  const { ctx } = await requireUser();
  const id = z.string().uuid().safeParse(formData.get('id'));
  if (id.success) await tenantRepo(db, ctx).keywords.remove(id.data);
  revalidatePath('/keywords');
}

export async function toggleTrackKeyword(formData: FormData) {
  const { ctx } = await requireUser();
  const id = z.string().uuid().safeParse(formData.get('id'));
  if (id.success) await tenantRepo(db, ctx).keywords.toggleTrack(id.data);
  revalidatePath('/keywords');
  revalidatePath('/dashboard');
}
