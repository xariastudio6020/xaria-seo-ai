import { headers } from 'next/headers';
import { and, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db/client';
import { getUserContext } from '@/db/tenant';
import { auditLogs, fixRuns } from '@/db/schema';
import { getAuth } from '@/lib/auth';
import { readZip, writeZip } from '@/lib/fixer/zip';
import { DeployError, deployFiles, rollbackFiles, testTarget, type FtpTarget } from '@/lib/deploy/ftp';

export const dynamic = 'force-dynamic';
export const maxDuration = 600;

const busy = new Set<string>();
const schema = z.object({
  runId: z.string().uuid(),
  action: z.enum(['test', 'deploy', 'rollback']),
  host: z.string().trim().min(3).max(200),
  port: z.coerce.number().int().min(1).max(65535).default(21),
  user: z.string().min(1).max(200),
  password: z.string().min(1).max(500),
  secure: z.boolean().default(true),
  insecureTls: z.boolean().default(false),
  remoteDir: z.string().trim().max(300).default('/'),
  /** Kullanıcı açıkça onayladı mı? deploy ve rollback için zorunlu */
  confirm: z.boolean().default(false),
});

const err = (code: string, status = 400, extra: Record<string, unknown> = {}) => Response.json({ error: code, ...extra }, { status });

/** Düzeltme paketini FTP ile yükler / geri alır. Şifre kaydedilmez. */
export async function POST(req: Request) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return err('unauthorized', 401);
  const ctx = await getUserContext(db, session.user.id);
  if (!ctx) return err('unauthorized', 401);
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return err('invalid');
  const o = p.data;
  const [run] = await db.select().from(fixRuns).where(and(eq(fixRuns.id, o.runId), eq(fixRuns.organizationId, ctx.organizationId), gt(fixRuns.expiresAt, new Date()))).limit(1);
  if (!run) return err('run_not_found', 404);
  if (o.action !== 'test' && !o.confirm) return err('confirm_required');
  if (busy.has(ctx.organizationId)) return err('busy', 429);
  busy.add(ctx.organizationId);
  const target: FtpTarget = { host: o.host, port: o.port, user: o.user, password: o.password, secure: o.secure, insecureTls: o.insecureTls, remoteDir: o.remoteDir };
  const allowPrivate = process.env.NODE_ENV !== 'production' && process.env.XARIA_TEST_ALLOW_PRIVATE_FTP === 'true';
  try {
    if (o.action === 'test') return Response.json(await testTarget(target, allowPrivate));

    if (o.action === 'deploy') {
      if (run.deployedAt && !run.rolledBackAt) return err('already_deployed');
      const files = readZip(new Uint8Array(run.files), { maxFiles: 5000, maxTotalBytes: 600 * 1024 * 1024, maxZipBytes: 600 * 1024 * 1024 });
      try {
        const r = await deployFiles(target, files, allowPrivate);
        await db.update(fixRuns).set({
          backup: Buffer.from(writeZip(r.backup)), created: r.created, deployedAt: new Date(), rolledBackAt: null,
          deployTarget: `${o.secure ? 'ftps' : 'ftp'}://${o.host}${r.dir}`,
        }).where(eq(fixRuns.id, run.id));
        await db.insert(auditLogs).values({ organizationId: ctx.organizationId, userId: ctx.userId, action: 'fixer.deployed', target: `${o.host}${r.dir}`, meta: { uploaded: r.uploaded, backedUp: r.backup.size, created: r.created.length } });
        return Response.json({ ok: true, uploaded: r.uploaded, backedUp: r.backup.size, created: r.created.length });
      } catch (e) {
        // Yarım kaldıysa: alınan yedek yine de saklanır, geri alma yapılabilir
        const partial = (e as { partial?: { uploaded: number; backup: Map<string, Uint8Array>; created: string[] } }).partial;
        if (partial && partial.uploaded > 0) {
          await db.update(fixRuns).set({ backup: Buffer.from(writeZip(partial.backup)), created: partial.created, deployedAt: new Date(), deployTarget: `${o.host}` }).where(eq(fixRuns.id, run.id));
        }
        throw e;
      }
    }

    // rollback
    if (!run.deployedAt || !run.backup) return err('nothing_to_rollback');
    if (run.rolledBackAt) return err('already_rolled_back');
    const backup = readZip(new Uint8Array(run.backup), { maxFiles: 5000, maxTotalBytes: 600 * 1024 * 1024, maxZipBytes: 600 * 1024 * 1024 });
    const r = await rollbackFiles(target, backup, run.created ?? [], allowPrivate);
    await db.update(fixRuns).set({ rolledBackAt: new Date() }).where(eq(fixRuns.id, run.id));
    await db.insert(auditLogs).values({ organizationId: ctx.organizationId, userId: ctx.userId, action: 'fixer.rolled_back', target: o.host, meta: r });
    return Response.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof DeployError) return err(e.code, 400, { detail: e.message.slice(0, 200) });
    console.error('[deploy]', e);
    return err('error', 500);
  } finally {
    busy.delete(ctx.organizationId);
  }
}
