'use client';

import { useActionState, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { saveContent, type SaveContentState } from '@/app/actions-content';
import type { Dict } from '@/i18n/dictionaries';

type Content = {
  id: string; title: string; metaTitle: string | null; metaDescription: string | null; slug: string | null;
  bodyMarkdown: string; reviewNotes: string | null;
};

/** Makale düzenleyici. Markdown önizlemesi ham HTML çalıştırmaz (react-markdown varsayılanı) – XSS'e karşı güvenli. */
export function ContentEditor({ t, c, siteUrl }: { t: Dict['content']; c: Content; siteUrl: string }) {
  const [state, action, pending] = useActionState<SaveContentState, FormData>(saveContent, null);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [title, setTitle] = useState(c.title);
  const [metaTitle, setMetaTitle] = useState(c.metaTitle ?? '');
  const [metaDesc, setMetaDesc] = useState(c.metaDescription ?? '');
  const [slug, setSlug] = useState(c.slug ?? '');
  const [body, setBody] = useState(c.bodyMarkdown);
  const host = (() => { try { return new URL(siteUrl).hostname; } catch { return siteUrl; } })();

  return (
    <form action={action}>
      <input type="hidden" name="id" value={c.id} />
      {state?.ok && <div className="alert alert-ok" role="status">{t.saved}</div>}
      {state?.error && <div className="alert alert-err" role="alert">{(t.errors as Record<string, string>)[state.error] ?? t.errors.invalid}</div>}

      <div className="field"><label htmlFor="title">{t.fTitle}</label>
        <input className="input" id="title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></div>
      <div className="row">
        <div className="field"><label htmlFor="metaTitle">{t.fMetaTitle}</label>
          <input className="input" id="metaTitle" name="metaTitle" value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} maxLength={120} />
          <div className={`counter${metaTitle.length > 60 ? ' bad' : ''}`}>{metaTitle.length} / 60 {t.chars}</div></div>
        <div className="field"><label htmlFor="slug">{t.fSlug}</label>
          <input className="input" id="slug" name="slug" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} maxLength={120} /></div>
      </div>
      <div className="field" style={{ marginTop: 12 }}><label htmlFor="metaDescription">{t.fMetaDesc}</label>
        <textarea className="input" id="metaDescription" name="metaDescription" value={metaDesc} onChange={(e) => setMetaDesc(e.target.value)} maxLength={320} style={{ minHeight: 70 }} />
        <div className={`counter${metaDesc.length > 160 || metaDesc.length < 110 ? ' bad' : ''}`}>{metaDesc.length} / 120–160 {t.chars}</div></div>

      <div className="serp" aria-label="Google">
        <div className="u">{host}{slug ? ` › ${slug}` : ''}</div>
        <div className="t">{metaTitle || title}</div>
        <div className="d">{metaDesc}</div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '18px 0 8px' }}>
        <label htmlFor="bodyMarkdown" style={{ fontSize: 12.5, color: 'var(--muted2)', fontWeight: 500 }}>{t.fBody}</label>
        <div className="seg">
          <button type="button" className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>{t.edit}</button>
          <button type="button" className={mode === 'preview' ? 'on' : ''} onClick={() => setMode('preview')}>{t.preview}</button>
        </div>
      </div>
      <textarea className="input mono" id="bodyMarkdown" name="bodyMarkdown" value={body} onChange={(e) => setBody(e.target.value)} hidden={mode !== 'edit'} />
      {mode === 'preview' && (
        <article className="prose card" style={{ background: 'var(--bg)' }}>
          <h1>{title}</h1>
          <ReactMarkdown components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a> }}>{body}</ReactMarkdown>
        </article>
      )}

      <div className="field" style={{ marginTop: 14 }}><label htmlFor="reviewNotes">{t.fNotes}</label>
        <textarea className="input" id="reviewNotes" name="reviewNotes" defaultValue={c.reviewNotes ?? ''} maxLength={4000} style={{ minHeight: 70 }} /></div>
      <button className="btn btn-gold" disabled={pending}>{pending ? '…' : t.save}</button>
    </form>
  );
}
