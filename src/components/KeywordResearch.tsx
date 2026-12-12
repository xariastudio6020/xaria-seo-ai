'use client';

import { useActionState, useMemo, useState } from 'react';
import { researchKeywords, saveKeywords, type ResearchState, type SaveState } from '@/app/actions-keywords';
import type { Dict } from '@/i18n/dictionaries';

type Props = {
  t: Dict['keywords'];
  sites: { id: string; name: string; domain: string }[];
  locations: string[];
  dataReady: boolean;
  aiReady: boolean;
  locale: string;
};

export function KeywordResearch({ t, sites, locations, dataReady, aiReady, locale }: Props) {
  const [state, action, pending] = useActionState<ResearchState, FormData>(researchKeywords, null);
  const [saveState, saveAction, saving] = useActionState<SaveState, FormData>(saveKeywords, null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const rows = useMemo(() => state?.rows ?? [], [state]);
  const nf = new Intl.NumberFormat(locale);
  const err = state?.error ? (t.errors as Record<string, string>)[state.error] ?? t.errors.invalid : null;

  const toggle = (k: string) => setSelected((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const allOn = rows.length > 0 && selected.size === rows.length;
  const payload = state?.rows ? JSON.stringify({
    siteId: state.siteId, location: state.location, language: state.language, mode: state.mode,
    rows: rows.filter((r) => selected.has(r.keyword)).map(({ longTail: _l, ...r }) => r),
  }) : '';

  return (
    <>
      <section className="card" style={{ marginBottom: 14 }}>
        {!dataReady && <div className="alert alert-warn">{t.providerMissing}{!aiReady && <> {t.aiMissing}</>}</div>}
        {err && <div className="alert alert-err" role="alert">{err}</div>}
        <form action={(fd) => { setSelected(new Set()); return action(fd); }}>
          <div className="row">
            <div className="field" style={{ flex: 1.3 }}>
              <label htmlFor="kw-site">{t.site}</label>
              <select className="input" id="kw-site" name="siteId" defaultValue={sites[0]?.id}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            </div>
            <div className="field" style={{ flex: 2 }}>
              <label htmlFor="seed">{t.seed}</label>
              <input className="input" id="seed" name="seed" required minLength={2} maxLength={80} placeholder={t.seedPh} />
            </div>
            <div className="field" style={{ flex: '0 0 150px', minWidth: 130 }}>
              <label htmlFor="location">{t.location}</label>
              <select className="input" id="location" name="location" defaultValue="Austria">{locations.map((l) => <option key={l}>{l}</option>)}</select>
            </div>
            <div className="field" style={{ flex: '0 0 100px', minWidth: 90 }}>
              <label htmlFor="kw-lang">{t.language}</label>
              <select className="input" id="kw-lang" name="language" defaultValue="de"><option value="de">DE</option><option value="tr">TR</option><option value="en">EN</option></select>
            </div>
            {dataReady && <button className="btn btn-gold" name="mode" value="data" disabled={pending}>{pending ? '…' : t.research}</button>}
            <button className={`btn ${dataReady ? 'btn-ghost' : 'btn-gold'}`} name="mode" value="ideas" disabled={pending || !aiReady}>{pending && !dataReady ? '…' : t.ideas}</button>
          </div>
        </form>
      </section>

      {state?.rows && (
        <section className="card" style={{ marginBottom: 14 }}>
          <h2>
            <span>{state.mode === 'data' ? t.resultsData : t.resultsIdeas} <span className="sub">· {rows.length}</span></span>
            {state.mode === 'data' && state.costUsd !== undefined && <span className="sub">{t.cost}: ${state.costUsd.toFixed(3)}</span>}
          </h2>
          {rows.length ? (
            <>
              <div style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead><tr>
                    <th style={{ width: 28 }}><input type="checkbox" aria-label={t.selectAll} checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.keyword)))} /></th>
                    <th>{t.colKeyword}</th><th>{t.colVolume}</th><th>{t.colKd}</th><th className="hide-sm">{t.colIntent}</th><th className="hide-sm">{t.colCpc}</th><th className="hide-sm">{t.colGroup}</th>
                  </tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.keyword} onClick={() => toggle(r.keyword)} style={{ cursor: 'pointer' }}>
                        <td><input type="checkbox" checked={selected.has(r.keyword)} onChange={() => toggle(r.keyword)} onClick={(e) => e.stopPropagation()} aria-label={r.keyword} /></td>
                        <td><span className="domain" style={{ fontWeight: 500 }}>{r.keyword}</span>{r.longTail && <span className="pill">{t.longTail}</span>}{state.mode === 'ideas' && <span className="pill pill-ai">{t.aiBadge}</span>}</td>
                        <td>{r.searchVolume !== null ? nf.format(r.searchVolume) : <span className="sub">—</span>}</td>
                        <td>{r.difficulty !== null ? <span className={`kd ${r.difficulty >= 60 ? 'hi' : r.difficulty >= 30 ? 'mid' : 'lo'}`}>{r.difficulty}</span> : <span className="sub">—</span>}</td>
                        <td className="hide-sm">{r.intent ? (t.intent as Record<string, string>)[r.intent] ?? r.intent : '—'}</td>
                        <td className="hide-sm">{r.cpc !== null ? `$${r.cpc.toFixed(2)}` : '—'}</td>
                        <td className="hide-sm sub">{r.group}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <form action={saveAction} className="row" style={{ marginTop: 14, alignItems: 'center' }}>
                <input type="hidden" name="payload" value={payload} />
                <button className="btn btn-gold" disabled={saving || selected.size === 0}>{t.save} ({selected.size})</button>
                {saveState?.saved !== undefined && <span className="badge b-live">{t.saved.replace('{n}', String(saveState.saved))}</span>}
                {saveState?.error && <span className="badge b-err">{t.errors.invalid}</span>}
              </form>
            </>
          ) : <div className="empty">{t.none}</div>}
        </section>
      )}
    </>
  );
}
