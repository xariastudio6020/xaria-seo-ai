'use client';

import { useActionState } from 'react';
import { generateContent, type GenState } from '@/app/actions-content';
import type { Dict } from '@/i18n/dictionaries';

export function ContentForm({ t, sites, keywords, disabled }: {
  t: Dict['content']; sites: { id: string; name: string }[]; keywords: string[]; disabled: boolean;
}) {
  const [state, action, pending] = useActionState<GenState, FormData>(generateContent, null);
  const err = state?.error ? (t.errors as Record<string, string>)[state.error] ?? t.errors.invalid : null;
  return (
    <form action={action}>
      {err && <div className="alert alert-err" role="alert">{err}</div>}
      {pending && <div className="alert alert-warn" role="status">{t.generating}</div>}
      <fieldset disabled={disabled || pending} style={{ border: 'none' }}>
        <div className="row">
          <div className="field"><label htmlFor="c-site">{t.site}</label>
            <select className="input" id="c-site" name="siteId" defaultValue={sites[0]?.id}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div className="field" style={{ flex: 2 }}><label htmlFor="topic">{t.topic}</label>
            <input className="input" id="topic" name="topic" required minLength={3} maxLength={200} placeholder={t.topicPh} /></div>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <div className="field" style={{ flex: 2 }}><label htmlFor="targetKeyword">{t.keyword}</label>
            <input className="input" id="targetKeyword" name="targetKeyword" required minLength={2} maxLength={80} placeholder={t.keywordPh} list="saved-kw" autoComplete="off" />
            <datalist id="saved-kw">{keywords.map((k) => <option key={k} value={k} />)}</datalist></div>
          <div className="field" style={{ flex: '0 0 130px', minWidth: 120 }}><label htmlFor="c-lang">{t.language}</label>
            <select className="input" id="c-lang" name="language" defaultValue="de">
              <option value="de">Deutsch</option><option value="tr">Türkçe</option><option value="en">English</option>
              <option value="fr">Français</option><option value="it">Italiano</option><option value="es">Español</option>
            </select></div>
          <div className="field" style={{ flex: '0 0 140px', minWidth: 130 }}><label htmlFor="tone">{t.tone}</label>
            <select className="input" id="tone" name="tone" defaultValue="premium">
              {(['professional', 'friendly', 'premium'] as const).map((k) => <option key={k} value={k}>{t.tones[k]}</option>)}
            </select></div>
          <div className="field" style={{ flex: '0 0 140px', minWidth: 130 }}><label htmlFor="words">{t.length}</label>
            <select className="input" id="words" name="words" defaultValue="1000">
              {[600, 1000, 1500].map((n) => <option key={n} value={n}>{n} {t.words}</option>)}
            </select></div>
        </div>
        <div className="field" style={{ marginTop: 12 }}><label htmlFor="facts">{t.facts}</label>
          <textarea className="input" id="facts" name="facts" maxLength={2000} placeholder={t.factsPh} /></div>
        <button className="btn btn-gold" disabled={disabled || pending}>{pending ? '…' : t.generate}</button>
      </fieldset>
    </form>
  );
}
