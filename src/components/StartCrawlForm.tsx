'use client';

import { useActionState } from 'react';
import { startCrawl, type CrawlFormState } from '@/app/actions';
import type { Dict } from '@/i18n/dictionaries';

export function StartCrawlForm({ sites, t }: { sites: { id: string; name: string; domain: string }[]; t: Dict['analyzer'] }) {
  const [state, action, pending] = useActionState<CrawlFormState, FormData>(startCrawl, null);
  const err = state?.error ? (t.errors as Record<string, string>)[state.error] ?? t.errors.invalid : null;
  return (
    <form action={action}>
      {err && <div className="alert alert-err" role="alert">{err}</div>}
      <div className="row">
        <div className="field" style={{ flex: 2 }}>
          <label htmlFor="siteId">{t.site}</label>
          <select className="input" id="siteId" name="siteId" required defaultValue={sites[0]?.id}>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name} – {s.domain}</option>)}
          </select>
        </div>
        <button className="btn btn-gold" disabled={pending}>{pending ? '…' : t.start}</button>
      </div>
    </form>
  );
}
