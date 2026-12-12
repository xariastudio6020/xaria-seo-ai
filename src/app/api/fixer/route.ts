import { headers } from 'next/headers';
import { z } from 'zod';
import { db } from '@/db/client';
import { getUserContext, tenantRepo } from '@/db/tenant';
import { auditLogs, fixRuns } from '@/db/schema';
import { getAuth } from '@/lib/auth';
import { getLocale } from '@/i18n/server';
import { aiConfig } from '@/lib/ai/provider';
import { readZip, writeZip, ZipError, ZIP_LIMITS, type SiteFiles } from '@/lib/fixer/zip';
import { fixSite } from '@/lib/fixer/fix';
import { aiFixHelpers } from '@/lib/fixer/ai';
import { buildReport } from '@/lib/fixer/report';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const busy = new Set<string>();
const bool = z.preprocess((v) => v === 'on' || v === 'true', z.boolean());
const schema = z.object({
  siteId: z.string().uuid().optional().or(z.literal('')),
  baseUrl: z.string().trim().url().refine((u) => /^https?:\/\//.test(u)),
  defaultLang: z.enum(['de', 'tr', 'en', 'fr', 'it', 'es']),
  siteName: z.string().trim().min(1).max(80),
  meta: bool, canonical: bool, social: bool, tech: bool, sitemap: bool, images: bool, alt: bool,
  bName: z.string().trim().max(120).optional().default(''), bPhone: z.string().trim().max(40).optional().default(''),
  bEmail: z.string().trim().max(120).optional().default(''), bStreet: z.string().trim().max(160).optional().default(''),
  bZip: z.string().trim().max(20).optional().default(''), bCity: z.string().trim().max(80).optional().default(''),
  bCountry: z.string().trim().max(2).optional().default(''),
});

const err = (code: string, status = 400) => Response.json({ error: code }, { status });

/** Site zip'ini alır, düzeltir, "site/" klasörü + RAPOR.html içeren zip döndürür. */
export async function POST(req: Request) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return err('unauthorized', 401);
  const ctx = await getUserContext(db, session.user.id);
  if (!ctx) return err('unauthorized', 401);
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > ZIP_LIMITS.maxZipBytes + 1_000_000) return err('too_large', 413);
  if (busy.has(ctx.organizationId)) return err('busy', 429);
  busy.add(ctx.organizationId);
  try {
    const form = await req.formData();
    const file = form.get('file');
    const fields = Object.fromEntries([...form.entries()].filter(([k]) => k !== 'file'));
    const p = schema.safeParse(fields);
    if (!p.success || !(file instanceof Blob) || file.size === 0) return err('invalid');
    const o = p.data;
    if (o.siteId) {
      const site = await tenantRepo(db, ctx).sites.get(o.siteId);
      if (!site) return err('invalid');
    }

    let files: SiteFiles;
    try { files = readZip(new Uint8Array(await file.arrayBuffer())); } catch (e) { return err(e instanceof ZipError ? e.code : 'bad_zip'); }
    if (![...files.keys()].some((k) => /\.html?$/i.test(k))) return err('no_html');

    const repo = tenantRepo(db, ctx);
    const ai = aiConfig().configured ? aiFixHelpers(o.siteName, (tokens, meta) => repo.logUsage('ai_tokens', tokens, meta)) : {};
    const result = await fixSite(files, {
      baseUrl: o.baseUrl, defaultLang: o.defaultLang, siteName: o.siteName,
      meta: o.meta, canonical: o.canonical, social: o.social, tech: o.tech, sitemap: o.sitemap, images: o.images, alt: o.alt,
      business: o.bName ? { name: o.bName, phone: o.bPhone || undefined, email: o.bEmail || undefined, street: o.bStreet || undefined, postalCode: o.bZip || undefined, city: o.bCity || undefined, country: o.bCountry || undefined } : null,
    }, ai);

    const locale = await getLocale();
    const out: SiteFiles = new Map();
    for (const [n, d] of result.files) out.set(`site/${n}`, d);
    out.set('RAPOR.html', new TextEncoder().encode(buildReport(result, locale, { siteName: o.siteName, baseUrl: o.baseUrl, createdAt: new Date() })));
    const zip = writeZip(out);
    await db.insert(auditLogs).values({
      organizationId: ctx.organizationId, userId: ctx.userId, action: 'fixer.package', target: o.baseUrl,
      meta: { pages: result.stats.pages, changedFiles: result.stats.changedFiles, changes: result.changes.length, warnings: result.warnings.length, bytesSaved: result.stats.bytesSaved },
    });
    // Siteye FTP ile yükleme için 48 saat sakla (sadece değişen dosyalar; rapor hariç)
    let runId: string | null = null;
    if (o.siteId && result.files.size) {
      const [run] = await db.insert(fixRuns).values({
        organizationId: ctx.organizationId, siteId: o.siteId, files: Buffer.from(writeZip(result.files)), fileList: [...result.files.keys()].sort(),
        summary: { pages: result.stats.pages, changed: result.stats.changedFiles, saved: result.stats.bytesSaved, baseUrl: o.baseUrl },
        expiresAt: new Date(Date.now() + 48 * 3600_000), createdBy: ctx.userId,
      }).returning({ id: fixRuns.id });
      runId = run.id;
    }
    const host = (() => { try { return new URL(o.baseUrl).hostname.replace(/[^a-z0-9.-]/gi, ''); } catch { return 'site'; } })();
    return new Response(Buffer.from(zip), {
      headers: {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename="${host}-seo-paket.zip"`,
        'cache-control': 'no-store',
        'x-fix-summary': JSON.stringify({ pages: result.stats.pages, changed: result.stats.changedFiles, saved: result.stats.bytesSaved, warnings: result.warnings.length, runId }),
      },
    });
  } catch (e) {
    console.error('[fixer]', e);
    return err('error', 500);
  } finally {
    busy.delete(ctx.organizationId);
  }
}
