import { headers } from 'next/headers';
import { zipSync, strToU8 } from 'fflate';
import { getAuth } from '@/lib/auth';
import { PLUGIN_PHP, PLUGIN_README, PLUGIN_SLUG } from '@/lib/wordpress/plugin';

export const dynamic = 'force-dynamic';

/** XARIA SEO Connector eklentisini zip olarak verir (WordPress'e yüklenmek üzere). */
export async function GET() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return new Response('unauthorized', { status: 401 });
  const zip = zipSync({ [PLUGIN_SLUG]: { [`${PLUGIN_SLUG}.php`]: strToU8(PLUGIN_PHP), 'readme.txt': strToU8(PLUGIN_README) } }, { level: 9 });
  return new Response(new Uint8Array(zip), { headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${PLUGIN_SLUG}.zip"`, 'cache-control': 'no-store' } });
}
