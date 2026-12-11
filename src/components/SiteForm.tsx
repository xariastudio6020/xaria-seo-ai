'use client';

import { useActionState, useEffect, useRef } from 'react';
import { addSite, type SiteFormState } from '@/app/actions';
import type { Dict } from '@/i18n/dictionaries';

export function SiteForm({ t }: { t: Dict['sites'] }) {
  const [state, action, pending] = useActionState<SiteFormState, FormData>(addSite, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  const err = state?.error ? (t.errors as Record<string, string>)[state.error] ?? t.errors.invalid : null;

  return (
    <form ref={ref} action={action}>
      {err && <div className="alert alert-err" role="alert">{err}</div>}
      {state?.ok && <div className="alert alert-ok" role="status">{t.added}</div>}
      <div className="row">
        <div className="field" style={{ flex: 2 }}>
          <label htmlFor="url">{t.url}</label>
          <input className="input" id="url" name="url" placeholder={t.urlPh} required maxLength={300} inputMode="url" autoComplete="url" />
        </div>
        <div className="field">
          <label htmlFor="name">{t.name}</label>
          <input className="input" id="name" name="name" maxLength={120} />
        </div>
        <div className="field" style={{ flex: '0 0 130px', minWidth: 120 }}>
          <label htmlFor="language">{t.language}</label>
          <select className="input" id="language" name="language" defaultValue="de">
            <option value="de">Deutsch</option><option value="tr">Türkçe</option><option value="en">English</option>
          </select>
        </div>
        <button className="btn btn-gold" disabled={pending}>{t.add}</button>
      </div>
    </form>
  );
}
