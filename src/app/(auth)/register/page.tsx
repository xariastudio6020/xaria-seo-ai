import { AuthForm } from '@/components/AuthForm';
import { Brand } from '@/components/Brand';
import { redirect } from 'next/navigation';
import { getDict } from '@/i18n/server';
import { signupOpen } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function RegisterPage() {
  if (!(await signupOpen())) redirect('/login');
  const { t } = await getDict();
  return (
    <main className="auth">
      <div className="auth-card">
        <Brand subtitle={t.auth.subtitle} />
        <AuthForm mode="register" t={t.auth} canRegister />
      </div>
    </main>
  );
}
