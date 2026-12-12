/**
 * Aylık SEO raporu – PDF (A4). Yazı tipi: Inter (Türkçe/Almanca karakterler için TTF).
 * Sadece ReportData içindeki gerçek veriler yazılır; olmayan bölüm "veri yok" olarak belirtilir.
 */
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { ReportData } from './data';
import { issueTexts, issueTitle } from '../../i18n/issues';
import type { IssueCode } from '../analyzer/rules';

export type ReportLang = 'tr' | 'de' | 'en';

const T = {
  tr: {
    title: 'Aylık SEO raporu', period: 'Dönem', generated: 'Oluşturulma', noData: 'Bu bölüm için veri yok.',
    seo: 'SEO sağlığı', score: 'SEO puanı', prev: 'önceki ay', open: 'Açık hatalar', fixed: 'Bu ay düzeltilen', newI: 'Bu ay yeni', crawl: 'Son analiz',
    sev: { critical: 'Kritik', high: 'Yüksek', medium: 'Orta', low: 'Düşük' },
    gsc: 'Google arama performansı (Search Console)', clicks: 'Tıklama', impr: 'Gösterim', ctr: 'CTR', pos: 'Ort. pozisyon', vsPrev: 'önceki aya göre',
    daily: 'Günlük tıklamalar', topQ: 'En çok tıklanan aramalar', topP: 'En çok tıklanan sayfalar', last28: 'Search Console son 28 gün',
    gscNone: 'Search Console bağlı değil veya bu ay için veri yok.',
    rank: 'Anahtar kelime sıralamaları', kw: 'Kelime', start: 'Ay başı', end: 'Ay sonu', change: 'Değişim', src: 'Kaynak', notTop: '100+',
    srcG: 'Google (DataForSEO)', srcS: 'Search Console ort.',
    content: 'İçerik', created: 'Oluşturulan', approved: 'Onaylanan', published: 'Yayınlanan',
    changes: 'Sitede yapılan değişiklikler (onaylı)', applied: 'Uygulanan değişiklik', rolled: 'Geri alınan', deployed: 'FTP ile yüklenen paket',
    fields: { seo_title: 'SEO başlığı', seo_description: 'Meta açıklama', alt_text: 'Resim ALT metni' } as Record<string, string>,
    comp: 'Rakip karşılaştırması', domain: 'Site', you: '(sen)', avgWords: 'Ort. kelime', blog: 'Blog sayfası',
    vis: 'AI görünürlük', engine: 'AI', checks: 'Kontrol', mentioned: 'Markan geçti', visNote: 'Görünürlük garantisi değildir; AI cevapları değişkendir.',
    tasks: 'Öncelikli yapılacaklar', footer: 'XARIA SEO AI · Bu rapordaki bütün sayılar gerçek ölçümlerden gelir; veri olmayan yerde tahmin yapılmaz.',
  },
  de: {
    title: 'Monatlicher SEO-Bericht', period: 'Zeitraum', generated: 'Erstellt', noData: 'Für diesen Abschnitt gibt es keine Daten.',
    seo: 'SEO-Gesundheit', score: 'SEO-Score', prev: 'Vormonat', open: 'Offene Fehler', fixed: 'Diesen Monat behoben', newI: 'Diesen Monat neu', crawl: 'Letzte Analyse',
    sev: { critical: 'Kritisch', high: 'Hoch', medium: 'Mittel', low: 'Niedrig' },
    gsc: 'Google-Suchleistung (Search Console)', clicks: 'Klicks', impr: 'Impressionen', ctr: 'CTR', pos: 'Ø Position', vsPrev: 'ggü. Vormonat',
    daily: 'Klicks pro Tag', topQ: 'Suchanfragen mit den meisten Klicks', topP: 'Seiten mit den meisten Klicks', last28: 'Search Console letzte 28 Tage',
    gscNone: 'Search Console ist nicht verbunden oder es gibt keine Daten für diesen Monat.',
    rank: 'Keyword-Rankings', kw: 'Keyword', start: 'Monatsanfang', end: 'Monatsende', change: 'Veränderung', src: 'Quelle', notTop: '100+',
    srcG: 'Google (DataForSEO)', srcS: 'Search Console Ø',
    content: 'Inhalte', created: 'Erstellt', approved: 'Freigegeben', published: 'Veröffentlicht',
    changes: 'Änderungen an der Website (freigegeben)', applied: 'Umgesetzte Änderungen', rolled: 'Rückgängig gemacht', deployed: 'Per FTP hochgeladene Pakete',
    fields: { seo_title: 'SEO-Titel', seo_description: 'Meta-Description', alt_text: 'Bild-ALT-Text' } as Record<string, string>,
    comp: 'Wettbewerbsvergleich', domain: 'Website', you: '(du)', avgWords: 'Ø Wörter', blog: 'Blogseiten',
    vis: 'KI-Sichtbarkeit', engine: 'KI', checks: 'Prüfungen', mentioned: 'Marke erwähnt', visNote: 'Keine Sichtbarkeitsgarantie; KI-Antworten schwanken.',
    tasks: 'Wichtigste nächste Schritte', footer: 'XARIA SEO AI · Alle Zahlen in diesem Bericht stammen aus echten Messungen; fehlende Daten werden nicht geschätzt.',
  },
  en: {
    title: 'Monthly SEO report', period: 'Period', generated: 'Generated', noData: 'No data for this section.',
    seo: 'SEO health', score: 'SEO score', prev: 'previous month', open: 'Open issues', fixed: 'Fixed this month', newI: 'New this month', crawl: 'Last analysis',
    sev: { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' },
    gsc: 'Google search performance (Search Console)', clicks: 'Clicks', impr: 'Impressions', ctr: 'CTR', pos: 'Avg. position', vsPrev: 'vs. previous month',
    daily: 'Daily clicks', topQ: 'Top queries by clicks', topP: 'Top pages by clicks', last28: 'Search Console last 28 days',
    gscNone: 'Search Console is not connected or there is no data for this month.',
    rank: 'Keyword rankings', kw: 'Keyword', start: 'Start of month', end: 'End of month', change: 'Change', src: 'Source', notTop: '100+',
    srcG: 'Google (DataForSEO)', srcS: 'Search Console avg.',
    content: 'Content', created: 'Created', approved: 'Approved', published: 'Published',
    changes: 'Changes made on the website (approved)', applied: 'Applied changes', rolled: 'Rolled back', deployed: 'Packages uploaded via FTP',
    fields: { seo_title: 'SEO title', seo_description: 'Meta description', alt_text: 'Image ALT text' } as Record<string, string>,
    comp: 'Competitor comparison', domain: 'Website', you: '(you)', avgWords: 'Avg. words', blog: 'Blog pages',
    vis: 'AI visibility', engine: 'AI', checks: 'Checks', mentioned: 'Brand mentioned', visNote: 'Not a visibility guarantee; AI answers vary.',
    tasks: 'Top priorities', footer: 'XARIA SEO AI · All numbers in this report come from real measurements; missing data is never estimated.',
  },
};

const GOLD = '#B08D3C'; const INK = '#1d1d1b'; const MUTED = '#77736a'; const LINE = '#e4e0d6'; const OK = '#2f8a57'; const BAD = '#c0463c';

export async function renderReportPdf(d: ReportData, lang: ReportLang = 'tr'): Promise<Buffer> {
  const t = T[lang];
  const fonts = path.join(process.cwd(), 'assets', 'fonts');
  const doc = new PDFDocument({ size: 'A4', margins: { top: 48, bottom: 56, left: 48, right: 48 }, info: { Title: `${t.title} – ${d.site.name} – ${d.period}`, Author: 'XARIA SEO AI' }, bufferPages: true });
  doc.registerFont('R', path.join(fonts, 'Inter_400Regular.ttf'));
  doc.registerFont('S', path.join(fonts, 'Inter_600SemiBold.ttf'));
  doc.registerFont('B', path.join(fonts, 'Inter_700Bold.ttf'));
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on('end', () => res(Buffer.concat(chunks))));

  const W = doc.page.width - 96; const L = 48;
  const nf = new Intl.NumberFormat(lang === 'en' ? 'en-GB' : lang === 'de' ? 'de-AT' : 'tr-TR');
  const pf = new Intl.NumberFormat(lang === 'en' ? 'en-GB' : lang === 'de' ? 'de-AT' : 'tr-TR', { style: 'percent', maximumFractionDigits: 1 });
  const monthName = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang === 'de' ? 'de-AT' : 'tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d.period}-01T00:00:00Z`));
  const df = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang === 'de' ? 'de-AT' : 'tr-TR', { dateStyle: 'medium' });

  const ensure = (h: number) => { if (doc.y + h > doc.page.height - 70) doc.addPage(); };
  const heading = (s: string) => {
    ensure(70);
    doc.moveDown(0.8);
    doc.font('B').fontSize(13).fillColor(INK).text(s, L, doc.y);
    const y = doc.y + 3;
    doc.moveTo(L, y).lineTo(L + 36, y).lineWidth(2).strokeColor(GOLD).stroke();
    doc.y = y + 9;
  };
  const note = (s: string) => { doc.font('R').fontSize(9).fillColor(MUTED).text(s, L, doc.y, { width: W }); doc.moveDown(0.3); };
  const deltaTxt = (cur: number | null, prev: number | null | undefined, lowerBetter = false, pct = false): [string, string] | null => {
    if (cur === null || prev === null || prev === undefined || prev === 0) return null;
    const diff = cur - prev;
    if (Math.abs(diff) < (pct ? 0.0005 : lowerBetter ? 0.05 : 1e-9)) return ['±0', MUTED];
    const good = lowerBetter ? diff < 0 : diff > 0;
    const s = pct ? `${diff > 0 ? '+' : ''}${(diff * 100).toFixed(1)} pp` : lowerBetter ? `${diff > 0 ? '+' : ''}${diff.toFixed(1)}` : `${diff > 0 ? '+' : ''}${((diff / prev) * 100).toFixed(0)}%`;
    return [s, good ? OK : BAD];
  };
  const kpis = (items: { label: string; value: string; delta?: [string, string] | null; sub?: string }[]) => {
    ensure(70);
    const gap = 10; const w = (W - gap * (items.length - 1)) / items.length; const y = doc.y;
    items.forEach((k, i) => {
      const x = L + i * (w + gap);
      doc.roundedRect(x, y, w, 58, 6).lineWidth(0.8).strokeColor(LINE).stroke();
      doc.font('R').fontSize(8.5).fillColor(MUTED).text(k.label, x + 10, y + 9, { width: w - 20 });
      doc.font('B').fontSize(17).fillColor(INK).text(k.value, x + 10, y + 22, { width: w - 20 });
      if (k.delta) doc.font('S').fontSize(8).fillColor(k.delta[1]).text(`${k.delta[0]} ${k.sub ?? ''}`, x + 10, y + 44, { width: w - 20 });
      else if (k.sub) doc.font('R').fontSize(8).fillColor(MUTED).text(k.sub, x + 10, y + 44, { width: w - 20 });
    });
    doc.y = y + 68; doc.x = L;
  };
  const table = (cols: { h: string; w: number; align?: 'left' | 'right' }[], rows: string[][]) => {
    const total = cols.reduce((a, c) => a + c.w, 0);
    const ws = cols.map((c) => (c.w / total) * W);
    const row = (cells: string[], head = false) => {
      const hs = cells.map((c, i) => doc.font(head ? 'S' : 'R').fontSize(head ? 8 : 8.8).heightOfString(c, { width: ws[i] - 8 }));
      const h = Math.max(...hs) + 8;
      ensure(h + 4);
      const y = doc.y; let x = L;
      cells.forEach((c, i) => {
        doc.font(head ? 'S' : 'R').fontSize(head ? 8 : 8.8).fillColor(head ? MUTED : INK).text(c, x + 4, y + 4, { width: ws[i] - 8, align: cols[i].align ?? 'left' });
        x += ws[i];
      });
      doc.moveTo(L, y + h).lineTo(L + W, y + h).lineWidth(0.5).strokeColor(LINE).stroke();
      doc.y = y + h; doc.x = L;
    };
    row(cols.map((c) => c.h), true);
    rows.forEach((r) => row(r));
    doc.moveDown(0.4);
  };

  // Başlık bandı
  doc.rect(0, 0, doc.page.width, 92).fill('#101010');
  doc.font('B').fontSize(10).fillColor('#D9C07A').text('XARIA SEO AI', L, 26);
  doc.font('B').fontSize(20).fillColor('#ffffff').text(`${t.title} · ${monthName}`, L, 42, { width: W });
  doc.y = 108;
  doc.font('S').fontSize(12).fillColor(INK).text(d.site.name, L, doc.y);
  doc.font('R').fontSize(9).fillColor(MUTED).text(`${d.site.url} · ${t.generated}: ${df.format(new Date(d.generatedAt))}`);

  // SEO sağlığı
  heading(t.seo);
  if (d.seo) {
    const open = (k: string) => d.seo!.open[k] ?? 0;
    kpis([
      { label: t.score, value: d.seo.score === null ? '—' : String(d.seo.score), delta: deltaTxt(d.seo.score, d.seo.prevScore), sub: t.prev },
      { label: t.open, value: String(open('critical') + open('high') + open('medium') + open('low')), sub: `${t.sev.critical} ${open('critical')} · ${t.sev.high} ${open('high')}` },
      { label: t.fixed, value: String(d.seo.fixed) },
      { label: t.newI, value: String(d.seo.newIssues) },
    ]);
    if (d.seo.crawledAt) note(`${t.crawl}: ${df.format(new Date(d.seo.crawledAt))}`);
  } else note(t.noData);

  // Search Console
  heading(t.gsc);
  if (d.gsc) {
    const c = d.gsc.current; const p = d.gsc.previous;
    kpis([
      { label: t.clicks, value: nf.format(c.clicks), delta: deltaTxt(c.clicks, p?.clicks), sub: t.vsPrev },
      { label: t.impr, value: nf.format(c.impressions), delta: deltaTxt(c.impressions, p?.impressions), sub: t.vsPrev },
      { label: t.ctr, value: c.ctr === null ? '—' : pf.format(c.ctr), delta: deltaTxt(c.ctr, p?.ctr, false, true), sub: t.vsPrev },
      { label: t.pos, value: c.position === null ? '—' : String(c.position), delta: deltaTxt(c.position, p?.position, true), sub: t.vsPrev },
    ]);
    // Günlük tıklama çubukları
    ensure(110);
    doc.font('S').fontSize(9).fillColor(INK).text(t.daily, L, doc.y); doc.moveDown(0.9);
    const y0 = doc.y; const H = 70; const max = Math.max(1, ...d.gsc.daily.map((x) => x.clicks));
    const bw = W / Math.max(1, d.gsc.daily.length);
    d.gsc.daily.forEach((x, i) => {
      const h = (x.clicks / max) * H;
      doc.rect(L + i * bw + 1, y0 + H - h, Math.max(1, bw - 2), h).fill(GOLD);
    });
    doc.moveTo(L, y0 + H).lineTo(L + W, y0 + H).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.font('R').fontSize(7.5).fillColor(MUTED)
      .text(d.gsc.daily[0]?.key.slice(5) ?? '', L, y0 + H + 3)
      .text(`max ${max}`, L, y0 - 12, { width: W, align: 'right' })
      .text(d.gsc.daily[d.gsc.daily.length - 1]?.key.slice(5) ?? '', L, y0 + H + 3, { width: W, align: 'right' });
    doc.y = y0 + H + 16; doc.x = L;
    if (d.gsc.topQueries.length) {
      doc.font('S').fontSize(9).fillColor(INK).text(`${t.topQ} (${t.last28}${d.gsc.queriesNote ? `: ${d.gsc.queriesNote}` : ''})`, L, doc.y); doc.moveDown(0.2);
      table([{ h: t.kw, w: 5 }, { h: t.clicks, w: 1.3, align: 'right' }, { h: t.impr, w: 1.5, align: 'right' }, { h: t.pos, w: 1.4, align: 'right' }],
        d.gsc.topQueries.map((q) => [q.key, nf.format(q.clicks), nf.format(q.impressions), q.position.toFixed(1)]));
    }
    if (d.gsc.topPages.length) {
      doc.font('S').fontSize(9).fillColor(INK).text(`${t.topP} (${t.last28})`, L, doc.y); doc.moveDown(0.2);
      table([{ h: 'URL', w: 5 }, { h: t.clicks, w: 1.3, align: 'right' }, { h: t.impr, w: 1.5, align: 'right' }, { h: t.pos, w: 1.4, align: 'right' }],
        d.gsc.topPages.map((q) => [q.key.replace(/^https?:\/\/[^/]+/, '') || '/', nf.format(q.clicks), nf.format(q.impressions), q.position.toFixed(1)]));
    }
  } else note(t.gscNone);

  // Sıralamalar
  heading(t.rank);
  if (d.rankings.length) {
    const fmt = (v: number | null | undefined) => (v === undefined ? '—' : v === null ? t.notTop : String(v));
    table([{ h: t.kw, w: 4 }, { h: t.src, w: 2.4 }, { h: t.start, w: 1.4, align: 'right' }, { h: t.end, w: 1.4, align: 'right' }, { h: t.change, w: 1.3, align: 'right' }],
      d.rankings.map((r) => {
        const ch = r.start === undefined || r.start === null || r.end === null || r.end === undefined ? '—' : (() => { const x = Math.round((r.start - r.end) * 10) / 10; return x === 0 ? '±0' : x > 0 ? `↑ ${x}` : `↓ ${Math.abs(x)}`; })();
        return [r.keyword, r.source === 'gsc' ? t.srcS : t.srcG, fmt(r.start), fmt(r.end), ch];
      }));
  } else note(t.noData);

  // İçerik + değişiklikler
  heading(t.content);
  kpis([{ label: t.created, value: String(d.content.created) }, { label: t.approved, value: String(d.content.approved) }, { label: t.published, value: String(d.content.published) }]);
  if (d.content.titles.length) table([{ h: 'Titel / Title', w: 6 }, { h: 'Status', w: 1.6 }], d.content.titles.map((c) => [c.title, c.status]));

  heading(t.changes);
  if (d.changes.applied || d.changes.deployed || d.changes.rolledBack) {
    kpis([{ label: t.applied, value: String(d.changes.applied) }, { label: t.rolled, value: String(d.changes.rolledBack) }, { label: t.deployed, value: String(d.changes.deployed) }]);
    const f = Object.entries(d.changes.byField);
    if (f.length) table([{ h: '', w: 5 }, { h: '#', w: 1, align: 'right' }], f.map(([k, v]) => [t.fields[k] ?? k, String(v)]));
  } else note(t.noData);

  if (d.competitors.length > 1) {
    heading(t.comp);
    table([{ h: t.domain, w: 4 }, { h: t.score, w: 1.4, align: 'right' }, { h: t.avgWords, w: 1.6, align: 'right' }, { h: t.blog, w: 1.4, align: 'right' }],
      d.competitors.map((c) => [`${c.domain}${c.own ? ` ${t.you}` : ''}`, c.score === null ? '—' : String(c.score), c.avgWords === null ? '—' : nf.format(c.avgWords), c.blogPages === null ? '—' : String(c.blogPages)]));
  }

  if (d.visibility.length) {
    heading(t.vis);
    table([{ h: t.engine, w: 3 }, { h: t.checks, w: 1.5, align: 'right' }, { h: t.mentioned, w: 2, align: 'right' }],
      d.visibility.map((v) => [v.engine, String(v.checks), `${v.mentioned} (${pf.format(v.checks ? v.mentioned / v.checks : 0)})`]));
    note(t.visNote);
  }

  heading(t.tasks);
  if (d.tasks.length) {
    const it = issueTexts[lang];
    for (const k of d.tasks) {
      ensure(20);
      const title = k.code && k.code in it ? issueTitle(lang, k.code as IssueCode, { n: k.n ?? undefined }) : k.title;
      doc.font('S').fontSize(9).fillColor(GOLD).text(`P${k.priority}`, L, doc.y, { continued: true }).font('R').fillColor(INK).text(`   ${title}${k.n && k.n > 1 ? ` · ${k.n}×` : ''}`);
      doc.moveDown(0.25);
    }
  } else note(t.noData);

  // Alt bilgi + sayfa numarası
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom; doc.page.margins.bottom = 0;
    doc.font('R').fontSize(7.5).fillColor(MUTED).text(`${t.footer}   ${i + 1}/${range.count}`, L, doc.page.height - 34, { width: W, align: 'center' });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
