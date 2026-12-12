/** Düzeltme paketinin içine konan, kendi başına açılabilen değişiklik raporu (RAPOR.html). */
import { dictionaries, type Locale } from '@/i18n/dictionaries';
import type { FixResult } from './fix';
import { escText } from './html';

export function buildReport(r: FixResult, locale: Locale, meta: { siteName: string; baseUrl: string; createdAt: Date }) {
  const t = dictionaries[locale].fixer.report;
  const kind = (k: string) => (t.kind as Record<string, string>)[k] ?? k;
  const cell = (v: string | null | undefined) => (v ? escText(v) : '<span class="m">—</span>');
  const rows = (list: FixResult['changes'], withAi: boolean) => list.map((c) => `<tr><td><code>${escText(c.file)}</code></td><td>${escText(kind(c.kind))}${c.note ? ` <span class="m">(${escText(c.note)})</span>` : ''}${withAi && c.source === 'ai' ? ` <span class="ai">${t.ai}</span>` : ''}</td><td>${cell(c.before)}</td><td>${cell(c.after)}</td></tr>`).join('\n');
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(meta.createdAt);
  return `<!DOCTYPE html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${escText(t.title)} – ${escText(meta.siteName)}</title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#101010;color:#f2f0ea;margin:0;padding:32px 20px;line-height:1.5}
main{max-width:1100px;margin:auto}h1{margin:0 0 4px}h2{margin:32px 0 10px;color:#D9C07A}.m{color:#9a968c}
.box{background:#1a1a1a;border:1px solid #2a2a2a;border-radius:12px;padding:14px 16px;margin:14px 0}
table{width:100%;border-collapse:collapse;font-size:14px;background:#1a1a1a;border-radius:12px;overflow:hidden}
th,td{text-align:left;padding:9px 10px;border-bottom:1px solid #2a2a2a;vertical-align:top;word-break:break-word}
th{color:#9a968c;font-weight:500;font-size:12px}code{color:#e8d59f;font-size:12.5px}
.ai{font-size:11px;border:1px solid #D9C07A;color:#D9C07A;border-radius:10px;padding:0 6px;margin-left:4px}
.stats{display:flex;gap:10px;flex-wrap:wrap}.stats div{background:#1a1a1a;border:1px solid #2a2a2a;border-radius:10px;padding:10px 14px}.stats b{display:block;font-size:22px}
</style></head><body><main>
<h1>${escText(t.title)}</h1>
<p class="m">${escText(meta.siteName)} · ${escText(meta.baseUrl)} · ${escText(date)} · XARIA SEO AI</p>
<div class="box">${escText(t.intro)}<br><b>${escText(t.upload)}</b></div>
<div class="stats"><div><b>${r.stats.pages}</b>HTML</div><div><b>${r.stats.changedFiles}</b>${escText(t.file)}</div><div><b>${r.changes.length}</b>${escText(t.changes)}</div><div><b>${r.warnings.length}</b>${escText(t.warnings)}</div><div><b>${Math.round(r.stats.bytesSaved / 1024 / 1024 * 10) / 10} MB</b>↓</div></div>
<h2>${escText(t.changes)}</h2>
${r.changes.length ? `<table><thead><tr><th>${t.file}</th><th>${t.what}</th><th>${t.before}</th><th>${t.after}</th></tr></thead><tbody>${rows(r.changes, true)}</tbody></table>` : `<p class="m">${t.none}</p>`}
<h2>${escText(t.warnings)}</h2>
${r.warnings.length ? `<table><thead><tr><th>${t.file}</th><th>${t.what}</th><th>${t.before}</th><th></th></tr></thead><tbody>${rows(r.warnings, false)}</tbody></table>` : `<p class="m">${t.none}</p>`}
</main></body></html>`;
}
