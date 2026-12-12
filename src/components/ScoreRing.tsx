/** SEO puanı halkası. 80+ yeşil, 50–79 altın, <50 kırmızı. */
export function ScoreRing({ score, size = 132 }: { score: number; size?: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const color = score >= 80 ? 'var(--ok)' : score >= 50 ? 'var(--gold)' : 'var(--err)';
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`${score}/100`}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--line2)" strokeWidth="10" />
      <circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round"
        strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 60 60)" />
      <text x="60" y="58" textAnchor="middle" fontSize="32" fontWeight="700" fill="var(--text)">{score}</text>
      <text x="60" y="80" textAnchor="middle" fontSize="11" fill="var(--muted)">/ 100</text>
    </svg>
  );
}
