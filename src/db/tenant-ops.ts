/**
 * Aşama 5–6 veri katmanı: WordPress, raporlar, AI görünürlük. Her sorgu organizationId ile sınırlıdır.
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as s from './schema';
import type { UserContext } from './tenant';
import { encryptJson } from '../lib/crypto';
import { discover, verify, createPost, WpError, type WpConn } from '../lib/wordpress/wp';
import { wpConnection, type WpOptions } from '../lib/wordpress/ops';
import { enqueue } from '../lib/jobs/queue';
import { MAX_PROMPTS_PER_SITE } from '../lib/jobs/handlers';
import { markdownToHtml } from '../lib/content/export';

type DB = PostgresJsDatabase<typeof s>;
type Ctx = Pick<UserContext, 'organizationId' | 'userId' | 'limits' | 'isPlatformAdmin'> & { locked?: boolean };

export function opsRepo(db: DB, ctx: Ctx) {
  const org = ctx.organizationId;
  const ownSite = async (siteId: string) => {
    const [site] = await db.select().from(s.sites).where(and(eq(s.sites.id, siteId), eq(s.sites.organizationId, org))).limit(1);
    return site ?? null;
  };
  const wpInteg = async (siteId: string) => {
    const [i] = await db.select().from(s.integrations).where(and(eq(s.integrations.organizationId, org), eq(s.integrations.siteId, siteId), eq(s.integrations.provider, 'wordpress'))).limit(1);
    return i ?? null;
  };
  const queue = async (siteId: string, type: Parameters<typeof enqueue>[1]['type'], payload?: Record<string, unknown>) => {
    if (ctx.locked) return { error: 'locked' as const };
    const site = await ownSite(siteId);
    if (!site) return { error: 'invalid' as const };
    return (await enqueue(db, { organizationId: org, siteId, type, payload })) ? { ok: true as const } : { error: 'already_queued' as const };
  };

  return {
    wp: {
      status: async (siteId: string) => {
        const i = await wpInteg(siteId);
        if (!i) return null;
        const m = (i.meta ?? {}) as Record<string, unknown>;
        return {
          status: i.status, apiRoot: String(m.apiRoot ?? ''), user: String(m.user ?? ''), username: String(m.username ?? ''),
          connector: (m.connector as { version: string; seoPlugin: string } | null) ?? null, canPublish: Boolean(m.canPublish),
          lastScanAt: (m.lastScanAt as string | undefined) ?? null, lastError: (m.lastError as string | null | undefined) ?? null,
          stats: (m.stats as { pages: number; posts: number; checked: number; missingAlt: number; proposals: number; aiUsed: boolean; connector: boolean } | undefined) ?? null,
        };
      },
      /** Uygulama şifresini doğrular ve şifreli kaydeder. Sadece sitenin kendi adresindeki WordPress'e bağlanır. */
      connect: async (siteId: string, creds: { username: string; appPassword: string }, o: WpOptions = {}) => {
        if (ctx.locked) return { error: 'locked' as const };
        const site = await ownSite(siteId);
        if (!site) return { error: 'invalid' as const };
        try {
          const apiRoot = await discover(site.url, { http: o.http, allowPrivate: o.allowPrivate });
          const conn: WpConn = { apiRoot, creds, http: o.http, allowPrivate: o.allowPrivate };
          const v = await verify(conn);
          const values = {
            organizationId: org, siteId, provider: 'wordpress' as const, status: 'connected' as const,
            encryptedCredentials: encryptJson(creds, (o.env ?? process.env).ENCRYPTION_KEY ?? ''),
            meta: { apiRoot, user: v.user, username: creds.username, connector: v.connector, canPublish: v.canPublish, roles: v.roles }, updatedAt: new Date(),
          };
          const old = await wpInteg(siteId);
          if (old) await db.update(s.integrations).set(values).where(eq(s.integrations.id, old.id));
          else await db.insert(s.integrations).values(values);
          await db.insert(s.auditLogs).values({ organizationId: org, userId: ctx.userId, action: 'wp.connected', target: site.domain, meta: { user: v.user, connector: v.connector } });
          await enqueue(db, { organizationId: org, siteId, type: 'wp_scan' });
          return { ok: true as const };
        } catch (e) {
          if (e instanceof WpError) return { error: e.code };
          throw e;
        }
      },
      disconnect: async (siteId: string) => {
        const i = await wpInteg(siteId);
        if (!i) return;
        await db.delete(s.integrations).where(eq(s.integrations.id, i.id));
        await db.delete(s.siteChanges).where(and(eq(s.siteChanges.organizationId, org), eq(s.siteChanges.siteId, siteId), eq(s.siteChanges.status, 'proposed')));
        await db.insert(s.auditLogs).values({ organizationId: org, userId: ctx.userId, action: 'wp.disconnected', target: siteId });
      },
      scan: (siteId: string) => queue(siteId, 'wp_scan'),
      proposals: (siteId: string) => db.select().from(s.siteChanges)
        .where(and(eq(s.siteChanges.organizationId, org), eq(s.siteChanges.siteId, siteId), eq(s.siteChanges.provider, 'wordpress'), eq(s.siteChanges.status, 'proposed')))
        .orderBy(asc(s.siteChanges.targetType), asc(s.siteChanges.targetLabel), asc(s.siteChanges.field)),
      history: (siteId: string) => db.select().from(s.siteChanges)
        .where(and(eq(s.siteChanges.organizationId, org), eq(s.siteChanges.siteId, siteId), eq(s.siteChanges.provider, 'wordpress'), sql`${s.siteChanges.status} <> 'proposed'`))
        .orderBy(desc(sql`coalesce(${s.siteChanges.appliedAt}, ${s.siteChanges.createdAt})`)).limit(200),
      /** Seçilen önerileri (gerekirse düzenlenmiş değerle) onaylar ve uygulama işini başlatır. */
      approve: async (siteId: string, edits: { id: string; value: string }[]) => {
        if (ctx.locked) return { error: 'locked' as const };
        if (!edits.length) return { error: 'nothing' as const };
        const rows = await db.select({ id: s.siteChanges.id }).from(s.siteChanges).where(and(
          inArray(s.siteChanges.id, edits.map((e) => e.id)), eq(s.siteChanges.organizationId, org), eq(s.siteChanges.siteId, siteId), eq(s.siteChanges.status, 'proposed'),
        ));
        const ok = new Set(rows.map((r) => r.id));
        const valid = edits.filter((e) => ok.has(e.id) && e.value.trim().length > 0);
        if (!valid.length) return { error: 'nothing' as const };
        for (const e of valid) {
          await db.update(s.siteChanges).set({ newValue: e.value.trim().slice(0, 400), approvedBy: ctx.userId })
            .where(and(eq(s.siteChanges.id, e.id), eq(s.siteChanges.organizationId, org)));
        }
        const r = await enqueue(db, { organizationId: org, siteId, type: 'wp_apply', payload: { ids: valid.map((e) => e.id), userId: ctx.userId } });
        return r ? { ok: true as const, n: valid.length } : { error: 'already_queued' as const };
      },
      reject: async (siteId: string, ids: string[]) => {
        if (!ids.length) return { error: 'nothing' as const };
        await db.update(s.siteChanges).set({ status: 'rejected' }).where(and(inArray(s.siteChanges.id, ids), eq(s.siteChanges.organizationId, org), eq(s.siteChanges.siteId, siteId), eq(s.siteChanges.status, 'proposed')));
        return { ok: true as const };
      },
      rollback: async (siteId: string, ids: string[]) => {
        if (!ids.length) return { error: 'nothing' as const };
        return queue(siteId, 'wp_rollback', { ids, userId: ctx.userId });
      },
      /** Onaylı içeriği WordPress'e gönderir (varsayılan taslak). */
      publish: async (contentId: string, status: 'draft' | 'publish', o: WpOptions = {}) => {
        if (ctx.locked) return { error: 'locked' as const };
        const [c] = await db.select().from(s.contents).where(and(eq(s.contents.id, contentId), eq(s.contents.organizationId, org))).limit(1);
        if (!c) return { error: 'invalid' as const };
        if (c.status !== 'approved' && c.status !== 'published') return { error: 'approve_first' as const };
        const conn = await wpConnection(db, org, c.siteId, o);
        if (!conn) return { error: 'not_connected' as const };
        const faq = c.faq.length ? `\n<h2>FAQ</h2>\n${c.faq.map((f) => `<h3>${esc(f.q)}</h3>\n<p>${esc(f.a)}</p>`).join('\n')}` : '';
        try {
          const r = await createPost(conn.conn, {
            title: c.title, html: markdownToHtml(c.bodyMarkdown) + faq, slug: c.slug, status,
            seo: conn.meta.connector ? { title: c.metaTitle, description: c.metaDescription } : null,
          });
          await db.update(s.contents).set({
            externalId: String(r.id), externalStatus: r.status, publishedUrl: r.link,
            ...(r.status === 'publish' ? { status: 'published' as const, publishedAt: new Date() } : {}), updatedAt: new Date(),
          }).where(eq(s.contents.id, c.id));
          await db.insert(s.auditLogs).values({ organizationId: org, userId: ctx.userId, action: 'wp.content_sent', target: c.id, meta: { wpId: r.id, status: r.status } });
          return { ok: true as const, link: r.link, status: r.status };
        } catch (e) {
          if (e instanceof WpError) return { error: e.code };
          throw e;
        }
      },
    },

    reports: {
      list: (siteId: string) => db.select({ id: s.reports.id, period: s.reports.period, status: s.reports.status, language: s.reports.language, createdAt: s.reports.createdAt, size: sql<number>`octet_length(${s.reports.pdf})` })
        .from(s.reports).where(and(eq(s.reports.organizationId, org), eq(s.reports.siteId, siteId))).orderBy(desc(s.reports.period)),
      pdf: async (id: string) => {
        const [r] = await db.select({ pdf: s.reports.pdf, period: s.reports.period, domain: s.sites.domain }).from(s.reports)
          .innerJoin(s.sites, eq(s.sites.id, s.reports.siteId))
          .where(and(eq(s.reports.id, id), eq(s.reports.organizationId, org))).limit(1);
        return r?.pdf ? r : null;
      },
      generate: async (siteId: string, period: string, language: string) => {
        if (!ctx.isPlatformAdmin && !ctx.limits.pdfReports) return { error: ctx.locked ? 'locked' as const : 'plan' as const };
        if (!/^\d{4}-\d{2}$/.test(period) || !['tr', 'de', 'en'].includes(language)) return { error: 'invalid' as const };
        return queue(siteId, 'report', { period, language });
      },
    },

    vis: {
      prompts: (siteId: string) => db.select().from(s.visibilityPrompts).where(and(eq(s.visibilityPrompts.organizationId, org), eq(s.visibilityPrompts.siteId, siteId))).orderBy(asc(s.visibilityPrompts.createdAt)),
      results: async (siteId: string) => {
        const ids = (await db.select({ id: s.visibilityPrompts.id }).from(s.visibilityPrompts).where(and(eq(s.visibilityPrompts.organizationId, org), eq(s.visibilityPrompts.siteId, siteId)))).map((x) => x.id);
        if (!ids.length) return [];
        return db.select().from(s.visibilityResults).where(and(eq(s.visibilityResults.organizationId, org), inArray(s.visibilityResults.promptId, ids)))
          .orderBy(desc(s.visibilityResults.checkedAt)).limit(2000);
      },
      add: async (siteId: string, prompt: string, brandTerms: string[], competitorTerms: string[]) => {
        if (!ctx.isPlatformAdmin && !ctx.limits.aiVisibility) return { error: ctx.locked ? 'locked' as const : 'plan' as const };
        const site = await ownSite(siteId);
        if (!site) return { error: 'invalid' as const };
        const p = prompt.trim();
        const brands = [...new Set(brandTerms.map((b) => b.trim()).filter((b) => b.length >= 2))].slice(0, 10);
        if (p.length < 8 || p.length > 400 || !brands.length) return { error: 'invalid' as const };
        const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.visibilityPrompts).where(eq(s.visibilityPrompts.siteId, siteId));
        if (Number(n) >= MAX_PROMPTS_PER_SITE) return { error: 'limit' as const };
        await db.insert(s.visibilityPrompts).values({
          organizationId: org, siteId, prompt: p, brandTerms: brands,
          competitorTerms: [...new Set(competitorTerms.map((c) => c.trim()).filter((c) => c.length >= 2))].slice(0, 15),
        });
        return { ok: true as const };
      },
      remove: async (id: string) => { await db.delete(s.visibilityPrompts).where(and(eq(s.visibilityPrompts.id, id), eq(s.visibilityPrompts.organizationId, org))); },
      toggle: async (id: string) => {
        await db.update(s.visibilityPrompts).set({ active: sql`not ${s.visibilityPrompts.active}` }).where(and(eq(s.visibilityPrompts.id, id), eq(s.visibilityPrompts.organizationId, org)));
      },
      run: async (siteId: string) => {
        if (!ctx.isPlatformAdmin && !ctx.limits.aiVisibility) return { error: ctx.locked ? 'locked' as const : 'plan' as const };
        return queue(siteId, 'visibility_check');
      },
    },
  };
}

const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
