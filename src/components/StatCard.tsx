export type DataState = 'live' | 'waiting' | 'empty';

/** Bir istatistik kartı. Veri yoksa değer yerine "—" gösterilir; asla tahmini sayı gösterilmez. */
export function StatCard({ label, value, state, stateLabel, note }: {
  label: string; value: number | string | null; state: DataState; stateLabel: string; note?: string;
}) {
  const cls = state === 'live' ? 'b-live' : state === 'waiting' ? 'b-wait' : 'b-empty';
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className={`stat-value${value === null ? ' na' : ''}`}>{value ?? '—'}</div>
      <span className={`badge ${cls}`}>{stateLabel}</span>
      {note && <div className="stat-note" style={{ marginTop: 8 }}>{note}</div>}
    </div>
  );
}
