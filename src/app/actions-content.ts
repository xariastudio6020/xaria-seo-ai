'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { AiError, aiConfig } from '@/lib/ai/provider';
import { generateArticle } from '@/lib/content/generate';

export type GenState = { error?: string } | null;

const genInput = z.object({
  siteId: z.string().uuid(),
  topic: z.string().trim().min(3).max(200),
  targetKeyword: z.string().trim().min(2).max(80),
  language: z.enum(['de', 'tr', 'en', 'fr', 'it', 'es']),
  tone: z.enum(['professional', 'friendly', 'premium']),
  words: z.coerce.number().int().refine((n) => [600, 1000, 1500].includes(n)),
  facts: z.string().max(2000).optional().default(''),
});

export async function generateContent(_prev: GenState, formData: FormData): Promise<GenState> {
  const { ctx } = await requireUser();
  const p = genInput.safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: 'invalid' };
  if (!aiConfig().configured) return { error: 'not_configured' };
  const repo = tenantRepo(db, ctx);
  const site = await repo.sites.get(p.data.siteId);
  if (!site) return { error: 'not_found' };
  if (!ctx.isPlatformAdmin && (await repo.content.aiThisMonth()) >= ctx.limits.aiArticlesPerMonth) return { error: 'limit' };

  // İlgili kelimeler: aynı sitenin kayıtlı kelimelerinden, hedef kelimeyle aynı gruptakiler önce
  const saved = await repo.keywords.list(site.id);
  const target = p.data.targetKeyword.toLowerCase();
  const group = saved.find((k) => k.keyword === target)?.groupName;
  const related = saved
    .filter((k) => k.keyword !== target && (k.language === p.data.language))
    .sort((a, b) => Number(b.groupName === group) - Number(a.groupName === group) || (b.searchVolume ?? 0) - (a.searchVolume ?? 0))
    .slice(0, 15).map((k) => k.keyword);
  const pages = await repo.latestPages(site.id);

  let id: string | null;
  try {
    const { article, usage } = await generateArticle({
      siteName: site.name, siteUrl: site.url, topic: p.data.topic, targetKeyword: p.data.targetKeyword, language: p.data.language,
      tone: p.data.tone, words: p.data.words, relatedKeywords: related, internalPages: pages, businessFacts: p.data.facts || undefined,
    });
    await repo.logUsage('ai_tokens', usage.inputTokens + usage.outputTokens, { purpose: 'article', model: usage.model, input: usage.inputTokens, output: usage.outputTokens });
    id = await repo.content.create({
      siteId: site.id, title: article.title, metaTitle: article.metaTitle, metaDescription: article.metaDescription, slug: article.slug,
      language: p.data.language, targetKeyword: p.data.targetKeyword, topic: p.data.topic, tone: p.data.tone,
      bodyMarkdown: article.bodyMarkdown, faq: article.faq, internalLinks: article.internalLinks, relatedKeywords: article.relatedKeywords,
      warnings: article.warnings, wordCount: article.wordCount, aiProvider: `${usage.provider}:${usage.model}`,
    });
  } catch (e) {
    if (e instanceof AiError) return { error: e.code };
    console.error('[content]', e);
    return { error: 'provider_error' };
  }
  if (!id) return { error: 'not_found' };
  revalidatePath('/content');
  revalidatePath('/dashboard');
  redirect(`/content/${id}`);
}

export type SaveContentState = { ok?: boolean; error?: string } | null;

const saveInput = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(3).max(200),
  metaTitle: z.string().trim().max(120),
  metaDescription: z.string().trim().max(320),
  slug: z.string().trim().max(120).regex(/^[a-z0-9-]*$/),
  bodyMarkdown: z.string().max(100_000),
  reviewNotes: z.string().max(4000).optional().default(''),
});

export async function saveContent(_prev: SaveContentState, formData: FormData): Promise<SaveContentState> {
  const { ctx } = await requireUser();
  const p = saveInput.safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: 'invalid' };
  const { id, ...patch } = p.data;
  const ok = await tenantRepo(db, ctx).content.update(id, { ...patch, reviewNotes: patch.reviewNotes || null });
  revalidatePath(`/content/${id}`);
  revalidatePath('/content');
  return ok ? { ok: true } : { error: 'not_found' };
}

export async function setContentStatus(formData: FormData) {
  const { ctx } = await requireUser();
  const id = z.string().uuid().safeParse(formData.get('id'));
  const status = z.enum(['draft', 'approved', 'archived']).safeParse(formData.get('status'));
  if (!id.success || !status.success) return;
  await tenantRepo(db, ctx).content.setStatus(id.data, status.data);
  revalidatePath(`/content/${id.data}`);
  revalidatePath('/content');
  if (status.data === 'archived') redirect('/content');
}
