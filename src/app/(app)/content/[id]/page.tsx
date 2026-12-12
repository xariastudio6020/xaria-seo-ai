import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { db } from '@/db/client';
import { tenantRepo } from '@/db/tenant';
import { requireUser } from '@/lib/auth';
import { getDict } from '@/i18n/server';
import { ContentEditor } from '@/components/ContentEditor';
import { setContentStatus } from '@/app/actions-content';
import { wpPublishAction } from '@/app/actions-ops';
import { opsRepo } from '@/db/tenant-ops';

export const metadata = { title: 'Content' };

export default async function ContentDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { ctx } = await requireUser();
  const { t, locale } = await getDict();
  const c = t.content;
  const data = await tenantRepo(db, ctx).content.get(id);
  if (!data || !data.site || data.content.status === 'archived') notFound();
  const { content, site } = data;
  const wpSt = await opsRepo(db, ctx).wp.status(site.id);
  const w = t.wp;
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const badge = { draft: 'b-wait', approved: 'b-live', published: 'b-live', archived: 'b-empty' } as const;
  const path = (u: string) => { try { return new URL(u).pathname; } catch { return u; } };

  const statusBtn = (status: 'draft' | 'approved' | 'archived', label: string, cls: string) => (
    <form action={setContentStatus}><input type="hidden" name="id" value={content.id} /><input type="hidden" name="status" value={status} />
      <button className={`btn ${cls}`} style={{ width: '100%' }}>{label}</button></form>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/content" className="sub">{c.back}</Link>
          <h1 style={{ marginTop: 6 }}>{content.title}</h1>
          <p>{site.name} · {content.language.toUpperCase()} · {content.targetKeyword} · {content.wordCount ?? '—'} {c.words}</p>
        </div>
        <span className={`badge ${badge[content.status]}`}>{c.status[content.status]}</span>
      </div>

      <div className="editor">
        <section className="card">
          <ContentEditor t={c} siteUrl={site.url} c={{
            id: content.id, title: content.title, metaTitle: content.metaTitle, metaDescription: content.metaDescription,
            slug: content.slug, bodyMarkdown: content.bodyMarkdown, reviewNotes: content.reviewNotes,
          }} />
        </section>

        <aside style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="card">
            <h2>{c.status[content.status]}</h2>
            {content.status === 'approved' && content.approvedAt && <p className="hint" style={{ marginBottom: 10 }}>{c.approvedBy}: {fmt.format(content.approvedAt)}</p>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {content.status === 'draft' ? statusBtn('approved', c.approve, 'btn-gold') : statusBtn('draft', c.unapprove, 'btn-ghost')}
              {statusBtn('archived', c.archive, 'btn-danger')}
            </div>
            <p className="hint" style={{ marginTop: 10 }}>{c.approveHint}</p>
          </section>

          {content.warnings.length > 0 && (
            <section className="card">
              <ul className="side-list">{content.warnings.map((w) => <li key={w} style={{ color: 'var(--warn)' }}>⚠ {(c.warnings as Record<string, string>)[w] ?? w}</li>)}</ul>
            </section>
          )}

          <section className="card">
            <h2>{w.publish}</h2>
            {sp.wp === 'sent' && <div className="alert alert-ok">{w.sent}</div>}
            {sp.wpError && <div className="alert alert-err">{(w.errors as Record<string, string>)[sp.wpError] ?? (sp.wpError === 'approve_first' ? w.approveFirst : sp.wpError === 'not_connected' ? w.notConnected : sp.wpError)}</div>}
            {content.publishedUrl && <p className="sub" style={{ marginBottom: 8 }}>{content.externalStatus ?? ''} · <a href={content.publishedUrl} target="_blank" rel="noreferrer noopener" style={{ color: 'var(--gold)' }}>{w.openWp}</a></p>}
            {!wpSt ? <p className="hint">{w.notConnected} <Link href={`/wordpress?site=${site.id}`} style={{ color: 'var(--gold)' }}>→</Link></p>
              : content.status !== 'approved' && content.status !== 'published' ? <p className="hint">{w.approveFirst}</p>
              : !content.externalId && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <form action={wpPublishAction}><input type="hidden" name="id" value={content.id} /><input type="hidden" name="status" value="draft" /><button className="btn btn-gold" style={{ width: '100%' }}>{w.publishDraft}</button></form>
                  {wpSt.canPublish && <form action={wpPublishAction}><input type="hidden" name="id" value={content.id} /><input type="hidden" name="status" value="publish" /><button className="btn btn-ghost" style={{ width: '100%' }}>{w.publishLive}</button></form>}
                </div>
              )}
          </section>

          <section className="card">
            <h2>{c.export}</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <a className="btn btn-ghost" href={`/api/content/${content.id}/export?format=html`}>{c.exportHtml}</a>
              <a className="btn btn-ghost" href={`/api/content/${content.id}/export?format=md`}>{c.exportMd}</a>
            </div>
            <p className="hint" style={{ marginTop: 10 }}>{c.exportNote}</p>
            <p className="hint" style={{ marginTop: 6 }}>{c.publishNote}</p>
          </section>

          {content.faq.length > 0 && (
            <section className="card"><h2>{c.faq}</h2>
              <ul className="side-list">{content.faq.map((f, i) => <li key={i}><b>{f.q}</b><div className="sub" style={{ marginTop: 3 }}>{f.a}</div></li>)}</ul>
            </section>
          )}

          {content.internalLinks.length > 0 && (
            <section className="card"><h2>{c.links}</h2>
              <ul className="side-list">{content.internalLinks.map((l, i) => <li key={i}><b>{l.anchor}</b> → <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" style={{ color: 'var(--gold)' }}>{path(l.url)}</a>{l.reason && <div className="sub">{l.reason}</div>}</li>)}</ul>
            </section>
          )}

          {content.relatedKeywords.length > 0 && (
            <section className="card"><h2>{c.related}</h2>
              <div>{content.relatedKeywords.map((k) => <span key={k} className="pill" style={{ marginBottom: 6 }}>{k}</span>)}</div>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
