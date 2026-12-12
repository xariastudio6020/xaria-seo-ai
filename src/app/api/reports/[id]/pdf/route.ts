import { headers } from 'next/headers';
import { z } from 'zod';
import { db } from '@/db/client';
import { getUserContext } from '@/db/tenant';
import { opsRepo } from '@/db/tenant-ops';
import { getAuth } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return new Response('unauthorized', { status: 401 });
  const ctx = await getUserContext(db, session.user.id);
  const id = z.string().uuid().safeParse((await params).id);
  if (!ctx || !id.success) return new Response('not found', { status: 404 });
  const r = await opsRepo(db, ctx).reports.pdf(id.data);
  if (!r?.pdf) return new Response('not found', { status: 404 });
  const name = `seo-rapor-${r.domain.replace(/[^a-z0-9.-]/gi, '')}-${r.period}.pdf`;
  return new Response(new Uint8Array(r.pdf), { headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' } });
}
