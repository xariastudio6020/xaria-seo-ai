import { headers } from 'next/headers';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db/client';
import { getUserContext } from '@/db/tenant';
import { fixRuns } from '@/db/schema';
import { getAuth } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** FTP yüklemesinden önce sunucudan alınan yedeği indir. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return new Response('unauthorized', { status: 401 });
  const ctx = await getUserContext(db, session.user.id);
  const id = z.string().uuid().safeParse((await params).id);
  if (!ctx || !id.success) return new Response('not found', { status: 404 });
  const [run] = await db.select({ backup: fixRuns.backup }).from(fixRuns).where(and(eq(fixRuns.id, id.data), eq(fixRuns.organizationId, ctx.organizationId))).limit(1);
  if (!run?.backup) return new Response('not found', { status: 404 });
  return new Response(new Uint8Array(run.backup), { headers: { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="sunucu-yedegi.zip"', 'cache-control': 'no-store' } });
}
