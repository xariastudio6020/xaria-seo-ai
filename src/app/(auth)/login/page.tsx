import { AuthForm } from '@/components/AuthForm';
import { Brand } from '@/components/Brand';
import { getDict } from '@/i18n/server';
import { signupOpen } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const { t } = await getDict();
  const canRegister = await signupOpen();
  return (
    <main className="auth">
      <div className="auth-card">
        <Brand subtitle={t.auth.subtitle} />
        <AuthForm mode="login" t={t.auth} canRegister={canRegister} />
      </div>
    </main>
  );
}
