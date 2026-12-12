/**
 * WordPress optimizasyonu: tara → öneri üret → (kullanıcı onaylar) → uygula → gerekirse geri al.
 * Kural: hiçbir değişiklik kullanıcı onayı olmadan sitede yapılmaz. Eski değer uygulamadan hemen önce
 * siteden okunur; uygulanan değer geri okunarak doğrulanır.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as cheerio from 'cheerio';
import { z } from 'zod';
import * as s from '../../db/schema';
import { decryptJson } from '../crypto';
import { createFetcher, type FetcherOptions } from '../crawler/safe-fetch';
import { parsePage } from '../crawler/parse';
import { cutAtWord, shortenTitle, TITLE_MAX, DESC_MAX } from '../fixer/fix';
import { aiFixHelpers } from '../fixer/ai';
import { aiConfig, complete, extractJson } from '../ai/provider';
import { listItems, listMediaWithoutAlt, readField, writeField, WpError, type Field, type WpConn, type WpItem, type WpMedia } from './wp';
import type { HttpClient } from '../net/safe-http';

type DB = PostgresJsDatabase<typeof s>;
type Job = typeof s.jobs.$inferSelect;

export type WpOptions = {
  env?: Record<string, string | undefined>;
  http?: HttpClient;
  allowPrivate?: boolean;
  fetcher?: FetcherOptions;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  aiFetch?: any;
};

export class WpJobError extends Error {
  constructor(public code: string, public retry = false) { super(code); }
}

export async function wpConnection(db: DB, orgId: string, siteId: string, o: WpOptions = {}) {
  const [i] = await db.select().from(s.integrations).where(and(
    eq(s.integrations.organizationId, orgId), eq(s.integrations.siteId, siteId), eq(s.integrations.provider, 'wordpress'),
  )).limit(1);
  if (!i?.encryptedCredentials) return null;
  const meta = (i.meta ?? {}) as Record<string, unknown>;
  const creds = decryptJson<{ username: string; appPassword: string }>(i.encryptedCredentials, (o.env ?? process.env).ENCRYPTION_KEY ?? '');
  const conn: WpConn = { apiRoot: String(meta.apiRoot), creds, http: o.http, allowPrivate: o.allowPrivate };
  return { integ: i, meta, conn };
}

export type PageLive = { item: WpItem; title: string | null; description: string | null; h1: string | null; lang: string; excerpt: string };

export type Proposal = {
  targetType: 'pages' | 'posts' | 'media'; targetId: string; targetUrl: string | null; targetLabel: string;
  field: Field; oldValue: string | null; newValue: string; source: 'rule' | 'ai'; reason: string;
};

/**
 * Saf fonksiyon: sayfaların canlı başlık/açıklamasından öneri üretir.
 * AI yoksa sadece kurallarla yapılabilenler (uzun başlık/açıklamayı kısaltma); eksik açıklama uydurulmaz.
 */
export function ruleProposals(pages: PageLive[], siteName: string, ai: Map<string, { title?: string; description?: string }> | null): Proposal[] {
  const out: Proposal[] = [];
  const titleCount = new Map<string, number>();
  for (const p of pages) if (p.title) titleCount.set(p.title.toLowerCase(), (titleCount.get(p.title.toLowerCase()) ?? 0) + 1);
  for (const p of pages) {
    if (!p.item.seo) continue; // eklenti yoksa yazılamaz
    const key = String(p.item.id) + p.item.type;
    const sug = ai?.get(key);
    const base = { targetType: p.item.type, targetId: String(p.item.id), targetUrl: p.item.link, targetLabel: p.item.title || p.item.link };
    // Başlık
    const t = p.title?.trim() ?? '';
    let reason: string | null = null;
    if (!t) reason = 'title_missing';
    else if (t.length > TITLE_MAX) reason = 'title_long';
    else if ((titleCount.get(t.toLowerCase()) ?? 0) > 1) reason = 'title_duplicate';
    if (reason) {
      let v: string | null = null; let src: 'rule' | 'ai' = 'rule';
      if (sug?.title && sug.title.trim().length >= 10 && sug.title.trim().length <= 65) { v = sug.title.trim(); src = 'ai'; }
      else if (reason === 'title_long') v = shortenTitle(t, TITLE_MAX, siteName);
      else if (reason === 'title_missing' && p.item.title) {
        const cand = `${p.item.title} | ${siteName}`;
        v = cand.length <= TITLE_MAX ? cand : shortenTitle(p.item.title, TITLE_MAX, siteName);
      }
      if (v && v !== t && v.length >= 10) out.push({ ...base, field: 'seo_title', oldValue: p.item.seo.title, newValue: v, source: src, reason });
    }
    // Açıklama
    const d = p.description?.trim() ?? '';
    reason = !d ? 'desc_missing' : d.length > 160 ? 'desc_long' : d.length < 70 ? 'desc_short' : null;
    if (reason) {
      let v: string | null = null; let src: 'rule' | 'ai' = 'rule';
      if (sug?.description && sug.description.trim().length >= 70 && sug.description.trim().length <= 165) { v = sug.description.trim(); src = 'ai'; }
      else if (reason === 'desc_long') v = cutAtWord(d, DESC_MAX);
      if (v && v !== d) out.push({ ...base, field: 'seo_description', oldValue: p.item.seo.description, newValue: v, source: src, reason });
    }
  }
  return out;
}

async function livePages(items: WpItem[], o: WpOptions): Promise<PageLive[]> {
  const fetcher = createFetcher(o.fetcher ?? { allowPrivate: o.allowPrivate });
  const out: PageLive[] = [];
  let i = 0;
  try {
    await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
      while (i < items.length) {
        const it = items[i++];
        const r = await fetcher(it.link);
        if (!r.body || !r.status || r.status >= 400) continue;
        const pp = parsePage(r.body, r.finalUrl);
        const $ = cheerio.load(r.body);
        const excerpt = [pp.h2.slice(0, 6).join(' · '), ...$('p').map((_, el) => $(el).text().replace(/\s+/g, ' ').trim()).get().filter((x) => x.length > 60).slice(0, 2)].join(' | ').slice(0, 600);
        out.push({ item: it, title: pp.title, description: pp.metaDescription, h1: pp.h1[0] ?? null, lang: (pp.lang ?? 'de').slice(0, 2), excerpt });
      }
    }));
  } finally {
    await fetcher.close();
  }
  return out;
}

const altSchema = z.object({ images: z.array(z.object({ id: z.number(), alt: z.string() })) });

/** AI resmi görerek ALT metni önerir (resim adresi herkese açık olmalı). */
async function altSuggestions(media: WpMedia[], siteName: string, lang: string, o: WpOptions, onUsage: (t: number) => Promise<unknown>) {
  const out = new Map<number, string>();
  for (let i = 0; i < media.length; i += 5) {
    const batch = media.slice(i, i + 5);
    try {
      const res = await complete({
        system: 'You write image ALT texts for accessibility and SEO. Answer only with JSON. Describe only what is visible; no invented brand names, places or numbers.',
        prompt: `Website: ${siteName}. Language for the ALT texts: ${lang}.
The ${batch.length} images are given in this order: ${batch.map((m) => m.id).join(', ')}.
For each image write one concise ALT text (max. 110 characters). If an image is purely decorative, return "".
JSON: {"images":[{"id":123,"alt":"..."}]}`,
        images: batch.map((m) => m.url), maxTokens: 800, json: true, temperature: 0.2,
      }, { env: o.env, fetchImpl: o.aiFetch });
      await onUsage(res.inputTokens + res.outputTokens);
      const parsed = altSchema.safeParse(extractJson(res.text));
      if (parsed.success) for (const a of parsed.data.images) if (batch.some((m) => m.id === a.id) && a.alt.trim()) out.set(a.id, a.alt.trim().slice(0, 125));
    } catch { /* bu grup atlanır */ }
  }
  return out;
}

export async function wpScan(db: DB, job: Job, o: WpOptions = {}) {
  const env = o.env ?? process.env;
  if (!job.siteId) throw new WpJobError('site_missing');
  const [site] = await db.select().from(s.sites).where(and(eq(s.sites.id, job.siteId), eq(s.sites.organizationId, job.organizationId))).limit(1);
  if (!site) throw new WpJobError('site_missing');
  const c = await wpConnection(db, job.organizationId, site.id, o);
  if (!c) throw new WpJobError('not_connected');
  try {
    const [pages, posts, media] = await Promise.all([listItems(c.conn, 'pages', 150), listItems(c.conn, 'posts', 150), listMediaWithoutAlt(c.conn, 100)]);
    const items = [...pages, ...posts].slice(0, 200);
    const live = await livePages(items, o);
    const usage = (purpose: string) => (tokens: number) => db.insert(s.usageEvents).values({ organizationId: job.organizationId, kind: 'ai_tokens', amount: tokens, meta: { purpose } });
    const ai = aiConfig(env).configured;
    let aiMeta: Map<string, { title?: string; description?: string }> | null = null;
    if (ai) {
      const need = live.filter((p) => p.item.seo).map((p) => {
        const t = p.title ?? ''; const d = p.description ?? '';
        return { p, needTitle: !t || t.length > TITLE_MAX, needDescription: !d || d.length > 160 || d.length < 70 };
      }).filter((x) => x.needTitle || x.needDescription);
      if (need.length) {
        const helpers = aiFixHelpers(site.name, (tokens) => usage('wp_meta')(tokens), { env, fetchImpl: o.aiFetch });
        const res = await helpers.meta!(need.map((x) => ({
          path: String(x.p.item.id) + x.p.item.type, url: x.p.item.link, lang: x.p.lang, title: x.p.title, description: x.p.description, h1: x.p.h1, excerpt: x.p.excerpt,
          needTitle: x.needTitle, needDescription: x.needDescription,
        }))).catch(() => null);
        aiMeta = res;
      }
    }
    const proposals = ruleProposals(live, site.name, aiMeta);
    if (ai && media.length) {
      const alts = await altSuggestions(media.slice(0, 50), site.name, site.defaultLanguage, o, usage('wp_alt'));
      for (const m of media) {
        const v = alts.get(m.id);
        if (v) proposals.push({ targetType: 'media', targetId: String(m.id), targetUrl: m.url, targetLabel: m.title || m.url.split('/').pop() || String(m.id), field: 'alt_text', oldValue: '', newValue: v, source: 'ai', reason: 'alt_missing' });
      }
    }
    await db.transaction(async (tx) => {
      // Eski (onaylanmamış) öneriler yenileriyle değiştirilir; uygulanmış geçmiş korunur
      await tx.delete(s.siteChanges).where(and(eq(s.siteChanges.siteId, site.id), eq(s.siteChanges.organizationId, job.organizationId), eq(s.siteChanges.provider, 'wordpress'), eq(s.siteChanges.status, 'proposed')));
      if (proposals.length) {
        await tx.insert(s.siteChanges).values(proposals.map((p) => ({ organizationId: job.organizationId, siteId: site.id, provider: 'wordpress', ...p })));
      }
      await tx.update(s.integrations).set({
        meta: { ...c.meta, lastScanAt: new Date().toISOString(), lastError: null, stats: { pages: pages.length, posts: posts.length, checked: live.length, missingAlt: media.length, proposals: proposals.length, aiUsed: ai, connector: items.some((x) => x.seo) } },
        status: 'connected', updatedAt: new Date(),
      }).where(eq(s.integrations.id, c.integ.id));
    });
    return { items: items.length, checked: live.length, missingAlt: media.length, proposals: proposals.length };
  } catch (e) {
    if (e instanceof WpError) {
      await db.update(s.integrations).set({ status: e.code === 'auth' ? 'revoked' : 'error', meta: { ...c.meta, lastError: e.code }, updatedAt: new Date() }).where(eq(s.integrations.id, c.integ.id));
      throw new WpJobError(`wp_${e.code}`, e.code === 'network');
    }
    throw e;
  }
}

const target = (ch: typeof s.siteChanges.$inferSelect) => ({ type: ch.targetType as 'pages' | 'posts' | 'media', id: Number(ch.targetId) });

/** Onaylanmış değişiklikleri uygular. Sadece "proposed" + approvedBy dolu kayıtlar. */
export async function wpApply(db: DB, job: Job, o: WpOptions = {}) {
  const ids = z.array(z.string().uuid()).max(300).parse(job.payload.ids ?? []);
  if (!job.siteId || !ids.length) return { applied: 0, failed: 0 };
  const c = await wpConnection(db, job.organizationId, job.siteId, o);
  if (!c) throw new WpJobError('not_connected');
  const rows = await db.select().from(s.siteChanges).where(and(
    inArray(s.siteChanges.id, ids), eq(s.siteChanges.organizationId, job.organizationId), eq(s.siteChanges.siteId, job.siteId),
    eq(s.siteChanges.status, 'proposed'), eq(s.siteChanges.provider, 'wordpress'),
  ));
  let applied = 0; let failed = 0;
  for (const ch of rows) {
    if (!ch.approvedBy) continue; // onaysız değişiklik uygulanmaz
    try {
      const before = await readField(c.conn, target(ch), ch.field as Field);
      // Tarama ile onay arasında sitede değiştiyse üzerine yazma
      if (ch.oldValue !== null && before.trim() !== ch.oldValue.trim()) throw new WpError('conflict', 'changed_since_scan');
      await writeField(c.conn, target(ch), ch.field as Field, ch.newValue);
      await db.update(s.siteChanges).set({ status: 'applied', oldValue: before, appliedAt: new Date(), error: null }).where(eq(s.siteChanges.id, ch.id));
      applied++;
    } catch (e) {
      const code = e instanceof WpError ? (e.message !== e.code ? e.message : e.code) : 'error';
      await db.update(s.siteChanges).set({ status: 'failed', error: code.slice(0, 120) }).where(eq(s.siteChanges.id, ch.id));
      failed++;
    }
  }
  await db.insert(s.auditLogs).values({ organizationId: job.organizationId, userId: (job.payload.userId as string) ?? null, action: 'wp.changes_applied', target: job.siteId, meta: { applied, failed } });
  return { applied, failed };
}

/** Uygulanmış değişiklikleri eski değerine döndürür. Sonradan elle değiştirilmişse dokunmaz. */
export async function wpRollback(db: DB, job: Job, o: WpOptions = {}) {
  const ids = z.array(z.string().uuid()).max(300).parse(job.payload.ids ?? []);
  if (!job.siteId || !ids.length) return { rolledBack: 0, failed: 0 };
  const c = await wpConnection(db, job.organizationId, job.siteId, o);
  if (!c) throw new WpJobError('not_connected');
  const rows = await db.select().from(s.siteChanges).where(and(
    inArray(s.siteChanges.id, ids), eq(s.siteChanges.organizationId, job.organizationId), eq(s.siteChanges.siteId, job.siteId), eq(s.siteChanges.status, 'applied'),
  ));
  let rolledBack = 0; let failed = 0;
  for (const ch of rows) {
    try {
      const now = await readField(c.conn, target(ch), ch.field as Field);
      if (now.trim() !== ch.newValue.trim()) throw new WpError('conflict', 'changed_after_apply');
      await writeField(c.conn, target(ch), ch.field as Field, ch.oldValue ?? '');
      await db.update(s.siteChanges).set({ status: 'rolled_back', rolledBackAt: new Date(), error: null }).where(eq(s.siteChanges.id, ch.id));
      rolledBack++;
    } catch (e) {
      const code = e instanceof WpError ? (e.message !== e.code ? e.message : e.code) : 'error';
      await db.update(s.siteChanges).set({ error: `rollback: ${code}`.slice(0, 120) }).where(eq(s.siteChanges.id, ch.id));
      failed++;
    }
  }
  await db.insert(s.auditLogs).values({ organizationId: job.organizationId, userId: (job.payload.userId as string) ?? null, action: 'wp.changes_rolled_back', target: job.siteId, meta: { rolledBack, failed } });
  return { rolledBack, failed };
}
