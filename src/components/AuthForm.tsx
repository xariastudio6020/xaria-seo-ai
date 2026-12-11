'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { authClient } from '@/lib/auth-client';
import type { Dict } from '@/i18n/dictionaries';

export function AuthForm({ mode, t, canRegister }: { mode: 'login' | 'register'; t: Dict['auth']; canRegister: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email') ?? '').trim();
    const password = String(f.get('password') ?? '');
    try {
      const res = mode === 'login'
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: String(f.get('name') ?? '').trim() || email });
      if (res.error) {
        const msg = res.error.message ?? '';
        if (res.error.status === 429) setError(t.tooMany);
        else if (msg.includes('SIGNUP_CLOSED')) setError(t.signupClosed);
        else if (mode === 'login') setError(t.invalid);
        else setError(msg || t.error);
        setBusy(false);
        return;
      }
      router.replace('/dashboard');
      router.refresh();
    } catch {
      setError(t.error);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate={false}>
      <h1>{mode === 'login' ? t.loginTitle : t.registerTitle}</h1>
      {error && <div className="alert alert-err" role="alert">{error}</div>}
      {mode === 'register' && (
        <div className="field">
          <label htmlFor="name">{t.name}</label>
          <input className="input" id="name" name="name" autoComplete="organization" maxLength={120} />
        </div>
      )}
      <div className="field">
        <label htmlFor="email">{t.email}</label>
        <input className="input" id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="field">
        <label htmlFor="password">{t.password}</label>
        <input className="input" id="password" name="password" type="password" minLength={10} maxLength={128}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
        {mode === 'register' && <span className="hint">{t.passwordHint}</span>}
      </div>
      <button className="btn btn-gold" disabled={busy}>{mode === 'login' ? t.loginBtn : t.registerBtn}</button>
      {mode === 'register' ? (
        <p className="auth-switch">{t.haveAccount} <Link href="/login">{t.loginBtn}</Link></p>
      ) : canRegister ? (
        <p className="auth-switch">{t.noAccount} <Link href="/register">{t.registerBtn}</Link></p>
      ) : null}
    </form>
  );
}
