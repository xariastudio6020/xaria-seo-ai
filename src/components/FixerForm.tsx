'use client';

import { useState } from 'react';
import type { Dict } from '@/i18n/dictionaries';
import { FtpDeploy } from './FtpDeploy';

type Site = { id: string; name: string; url: string; defaultLanguage: string };
type Summary = { pages: number; changed: number; saved: number; warnings: number; runId?: string | null };
const OPTS = ['meta', 'canonical', 'social', 'tech', 'sitemap', 'images', 'alt'] as const;

export function FixerForm({ t, ft, sites, aiReady }: { t: Dict['fixer']; ft: Dict['ftp']; sites: Site[]; aiReady: boolean }) {
  const [siteId, setSiteId] = useState(sites[0]?.id ?? '');
  const site = sites.find((s) => s.id === siteId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null); setSummary(null); setBusy(true);
    try {
      const res = await fetch('/api/fixer', { method: 'POST', body: new FormData(e.currentTarget) });
      if (!res.ok) {
        const j = await res.json().catch(() => ({ error: 'error' }));
        setError((t.errors as Record<string, string>)[j.error] ?? t.errors.error);
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'seo-paket.zip';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      try { setSummary(JSON.parse(res.headers.get('x-fix-summary') ?? 'null')); } catch { /* yok */ }
    } catch {
      setError(t.errors.error);
    } finally {
      setBusy(false);
    }
  }

  const baseDefault = site ? site.url.replace(/\/$/, '') : '';
  return (
    <>
    <form onSubmit={onSubmit} key={siteId}>
      {error && <div className="alert alert-err" role="alert">{error}</div>}
      {busy && <div className="alert alert-warn" role="status">{t.working}</div>}
      {summary && (
        <div className="alert alert-ok" role="status">
          {t.done} {summary.pages} {t.statPages} · {summary.changed} {t.statChanged} · {(summary.saved / 1024 / 1024).toFixed(1)} MB {t.statSaved} · {summary.warnings} {t.statWarnings}
        </div>
      )}
      <fieldset disabled={busy} style={{ border: 'none' }}>
        <div className="row">
          <div className="field"><label htmlFor="fx-site">{t.site}</label>
            <select className="input" id="fx-site" name="siteId" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></div>
          <div className="field" style={{ flex: 2 }}><label htmlFor="baseUrl">{t.baseUrl}</label>
            <input className="input" id="baseUrl" name="baseUrl" type="url" required defaultValue={baseDefault} placeholder="https://www.example.at" /></div>
        </div>
        <p className="hint" style={{ margin: '4px 0 12px' }}>{t.baseUrlHint}</p>
        <div className="row">
          <div className="field"><label htmlFor="siteName">{t.siteName}</label>
            <input className="input" id="siteName" name="siteName" required maxLength={80} defaultValue={site?.name ?? ''} /></div>
          <div className="field" style={{ flex: '0 0 140px', minWidth: 120 }}><label htmlFor="defaultLang">{t.lang}</label>
            <select className="input" id="defaultLang" name="defaultLang" defaultValue={site?.defaultLanguage ?? 'de'}>
              <option value="de">Deutsch</option><option value="tr">Türkçe</option><option value="en">English</option>
              <option value="fr">Français</option><option value="it">Italiano</option><option value="es">Español</option>
            </select></div>
        </div>

        <div className="field" style={{ marginTop: 16 }}>
          <label>{t.options}</label>
          <div className="checks-list">
            {OPTS.map((k) => (
              <label key={k} className="check-row">
                <input type="checkbox" name={k} defaultChecked={k !== 'alt' || aiReady} disabled={k === 'alt' && !aiReady} />
                <span>{t.opt[k]}</span>
              </label>
            ))}
          </div>
          <p className="hint">{aiReady ? t.aiOn : t.aiOff}</p>
        </div>

        <details className="biz">
          <summary>{t.business}</summary>
          <div className="row" style={{ marginTop: 10 }}>
            <div className="field"><label htmlFor="bName">{t.bName}</label><input className="input" id="bName" name="bName" maxLength={120} /></div>
            <div className="field"><label htmlFor="bPhone">{t.bPhone}</label><input className="input" id="bPhone" name="bPhone" maxLength={40} /></div>
            <div className="field"><label htmlFor="bEmail">{t.bEmail}</label><input className="input" id="bEmail" name="bEmail" type="email" maxLength={120} /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div className="field" style={{ flex: 2 }}><label htmlFor="bStreet">{t.bStreet}</label><input className="input" id="bStreet" name="bStreet" maxLength={160} /></div>
            <div className="field"><label htmlFor="bZip">{t.bZip}</label><input className="input" id="bZip" name="bZip" maxLength={20} /></div>
            <div className="field"><label htmlFor="bCity">{t.bCity}</label><input className="input" id="bCity" name="bCity" maxLength={80} /></div>
            <div className="field" style={{ flex: '0 0 90px', minWidth: 80 }}><label htmlFor="bCountry">{t.bCountry}</label><input className="input" id="bCountry" name="bCountry" maxLength={2} defaultValue="AT" /></div>
          </div>
        </details>

        <div className="field" style={{ marginTop: 16 }}>
          <label htmlFor="file">{t.file}</label>
          <input className="input" id="file" name="file" type="file" accept=".zip,application/zip" required />
          <span className="hint">{t.fileHint}</span>
        </div>
        <button className="btn btn-gold" disabled={busy}>{busy ? '…' : t.submit}</button>
      </fieldset>
    </form>
    {summary?.runId && summary.changed > 0 && (
      <FtpDeploy t={ft} runId={summary.runId} files={summary.changed} defaultHost={site ? `ftp.${new URL(site.url).hostname.replace(/^www\./, '')}` : ''} />
    )}
    </>
  );
}
