/** Basit, bağımlılıksız SVG grafikler (sunucuda çizilir). Veri yoksa hiçbir şey çizmez. */

export function LineChart({ series, labels, height = 180, names }: {
  series: number[][]; labels: string[]; height?: number; names: string[];
}) {
  const W = 760; const H = height; const P = { l: 44, r: 44, t: 12, b: 26 };
  if (!labels.length) return null;
  const colors = ['var(--gold)', '#7aa7d9'];
  const x = (i: number) => P.l + (labels.length === 1 ? 0 : (i * (W - P.l - P.r)) / (labels.length - 1));
  const scales = series.map((s) => Math.max(1, ...s));
  const y = (v: number, k: number) => P.t + (H - P.t - P.b) * (1 - v / scales[k]);
  const ticks = [0, Math.floor(labels.length / 2), labels.length - 1].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={names.join(', ')}>
        {[0, 0.5, 1].map((f) => <line key={f} x1={P.l} x2={W - P.r} y1={P.t + (H - P.t - P.b) * f} y2={P.t + (H - P.t - P.b) * f} className="gl" />)}
        {series.map((s, k) => (
          <polyline key={k} fill="none" stroke={colors[k]} strokeWidth={2} strokeLinejoin="round" points={s.map((v, i) => `${x(i)},${y(v, k)}`).join(' ')} />
        ))}
        <text x={P.l - 6} y={P.t + 4} textAnchor="end" className="axis" fill={colors[0]}>{scales[0]}</text>
        {series[1] && <text x={W - P.r + 6} y={P.t + 4} className="axis" fill={colors[1]}>{scales[1]}</text>}
        {ticks.map((i) => <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'} className="axis">{labels[i]}</text>)}
      </svg>
      <figcaption>{names.map((n, k) => <span key={n}><i style={{ background: colors[k] }} />{n}</span>)}</figcaption>
    </figure>
  );
}

/** Sıralama geçmişi: yukarı = daha iyi (1. sıra üstte). null = ilk 100'de yok (alt çizgide boş nokta). */
export function Sparkline({ points }: { points: { t: number; p: number | null }[] }) {
  if (points.length < 2) return <span className="sub">—</span>;
  const W = 110; const H = 28;
  const vals = points.map((p) => p.p).filter((v): v is number => v !== null);
  const max = Math.max(10, ...vals); const min = Math.min(1, ...vals);
  const t0 = points[0].t; const t1 = points[points.length - 1].t || t0 + 1;
  const x = (t: number) => 2 + ((t - t0) / Math.max(1, t1 - t0)) * (W - 4);
  const y = (p: number) => 3 + ((p - min) / Math.max(1, max - min)) * (H - 6);
  const segs: string[][] = []; let cur: string[] = [];
  for (const pt of points) {
    if (pt.p === null) { if (cur.length) segs.push(cur); cur = []; continue; }
    cur.push(`${x(pt.t)},${y(pt.p)}`);
  }
  if (cur.length) segs.push(cur);
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden>
      {segs.map((s, i) => s.length > 1
        ? <polyline key={i} points={s.join(' ')} fill="none" stroke="var(--gold)" strokeWidth={1.6} />
        : <circle key={i} cx={s[0].split(',')[0]} cy={s[0].split(',')[1]} r={1.8} fill="var(--gold)" />)}
    </svg>
  );
}
