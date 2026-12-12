'use client';

import { useState } from 'react';
import type { Dict } from '@/i18n/dictionaries';

type State = { kind: 'ok' | 'err' | 'warn'; text: string } | null;

/** Düzeltme paketini FTP ile yükleme / geri alma. Şifre sadece bu istekte kullanılır, kaydedilmez. */
export function FtpDeploy({ t, runId, files, defaultHost }: { t: Dict['ftp']; runId: string; files: number; defaultHost: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<State>(null);
  const [deployed, setDeployed] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const errs = t.errors as Record<string, string>;
  const fill = (tpl: string, o: Record<string, unknown>) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(o[k] ?? ''));

  async function call(action: 'test' | 'deploy' | 'rollback', form: HTMLFormElement) {
    const f = new FormData(form);
    setBusy(true); setMsg({ kind: 'warn', text: t.working });
    try {
      const res = await fetch('/api/fixer/deploy', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          runId, action, host: f.get('host'), port: Number(f.get('port') || 21), user: f.get('user'), password: f.get('password'),
          remoteDir: f.get('dir'), secure: f.get('secure') === 'on', insecureTls: f.get('insecure') === 'on', confirm: confirmed || action === 'test',
        }),
      });
      const j = await res.json().catch(() => ({ error: 'error' }));
      if (!res.ok) { setMsg({ kind: 'err', text: `${errs[j.error] ?? errs.error}${j.detail ? ` (${j.detail})` : ''}` }); return; }
      if (action === 'test') setMsg(j.hasIndex ? { kind: 'ok', text: fill(t.testOk, { n: j.total }) } : { kind: 'err', text: t.testNoIndex });
      if (action === 'deploy') { setDeployed(true); setMsg({ kind: 'ok', text: fill(t.deployed, { u: j.uploaded, c: j.created }) }); }
      if (action === 'rollback') { setDeployed(false); setMsg({ kind: 'ok', text: fill(t.rolledBack, { r: j.restored, d: j.removed }) }); }
    } catch {
      setMsg({ kind: 'err', text: errs.error });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ftp" onSubmit={(e) => { e.preventDefault(); void call('deploy', e.currentTarget); }} autoComplete="off">
      <h2>{t.title}</h2>
      <p className="hint" style={{ margin: '4px 0 12px' }}>{t.body}</p>
      {msg && <div className={`alert alert-${msg.kind}`} role="status">{msg.text}</div>}
      <fieldset disabled={busy} style={{ border: 'none' }}>
        <div className="grid3">
          <div className="field"><label>{t.host}</label><input className="input" name="host" required defaultValue={defaultHost} /></div>
          <div className="field"><label>{t.port}</label><input className="input" name="port" type="number" defaultValue={21} min={1} max={65535} /></div>
          <div className="field"><label>{t.user}</label><input className="input" name="user" required autoComplete="off" /></div>
          <div className="field"><label>{t.password}</label><input className="input" name="password" type="password" required autoComplete="new-password" /></div>
        </div>
        <div className="field"><label>{t.dir}</label><input className="input" name="dir" defaultValue="/" required /></div>
        <label className="check-row"><input type="checkbox" name="secure" defaultChecked /> <span>{t.secure}</span></label>
        <label className="check-row"><input type="checkbox" name="insecure" /> <span>{t.insecure}</span></label>
        <label className="check-row" style={{ marginTop: 8 }}><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> <span>{fill(t.confirm, { n: files })}</span></label>
        <div className="row-actions" style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-ghost" onClick={(e) => void call('test', e.currentTarget.form!)}>{t.test}</button>
          <button className="btn btn-gold" disabled={!confirmed || deployed}>{t.deploy}</button>
          {deployed && <>
            <a className="btn btn-ghost" href={`/api/fixer/runs/${runId}/backup`}>{t.backup}</a>
            <button type="button" className="btn btn-danger" onClick={(e) => { if (window.confirm(t.rollbackConfirm)) void call('rollback', e.currentTarget.form!); }}>{t.rollback}</button>
          </>}
        </div>
      </fieldset>
    </form>
  );
}
