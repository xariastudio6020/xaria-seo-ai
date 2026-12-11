import { Shell } from '@/components/Sidebar';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, ctx } = await requireUser();
  const { t, locale } = await getDict();
  return (
    <Shell t={t.nav} locale={locale} user={{ name: user.name, email: user.email }} org={ctx.organizationName}
      isPlatformAdmin={ctx.isPlatformAdmin} stageLabel={t.status.stage}>
      {children}
    </Shell>
  );
}
