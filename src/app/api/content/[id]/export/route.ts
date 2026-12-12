import { headers } from 'next/headers';
import { z } from 'zod';
import { db } from '@/db/client';
import { getUserContext, tenantRepo } from '@/db/tenant';
import { getAuth } from '@/lib/auth';
import { toHtml, toMarkdown } from '@/lib/content/export';

export const dynamic = 'force-dynamic';

/** İçeriği dosya olarak indir. Sadece içeriğin sahibi organizasyon erişebilir. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return new Response('Not found', { status: 404 });
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return new Response('Unauthorized', { status: 401 });
  const ctx = await getUserContext(db, session.user.id);
  if (!ctx) return new Response('Unauthorized', { status: 401 });
  const data = await tenantRepo(db, ctx).content.get(id);
  if (!data) return new Response('Not found', { status: 404 });
  const c = data.content;
  const format = new URL(req.url).searchParams.get('format') === 'md' ? 'md' : 'html';
  const name = (c.slug || 'artikel').replace(/[^a-z0-9-]/g, '') || 'artikel';
  const body = format === 'md' ? toMarkdown(c) : toHtml(c);
  return new Response(body, {
    headers: {
      'content-type': format === 'md' ? 'text/markdown; charset=utf-8' : 'text/html; charset=utf-8',
      'content-disposition': `attachment; filename="${name}.${format}"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
