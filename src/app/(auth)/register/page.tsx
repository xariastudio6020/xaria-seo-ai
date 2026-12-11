import { AuthForm } from '@/components/AuthForm';
import { Brand } from '@/components/Brand';
import { getDict } from '@/i18n/server';

export const dynamic = 'force-dynamic';

export default async function RegisterPage() {
  const { t } = await getDict();
  return (
    <main className="auth">
      <div className="auth-card">
        <Brand subtitle={t.auth.subtitle} />
        <AuthForm mode="register" t={t.auth} />
      </div>
    </main>
  );
}
