/**
 * SEO puanı (0–100). Her hata türü önem derecesine göre ceza puanı ekler; aynı hata çok
 * sayfadaysa ceza artar ama en fazla 3 katına çıkar. Toplam ceza üstel olarak puana çevrilir:
 * hiç hata yok = 100, ceza 10 ≈ 85, ceza 30 ≈ 61, ceza 60 ≈ 37. Sadece ana sayfa açılmıyorsa 0.
 */
import type { Finding, Severity } from './rules';

export const WEIGHTS: Record<Severity, number> = { critical: 15, high: 6, medium: 3, low: 1, info: 0 };
const SCALE = 60;

export function computeScore(findings: Finding[]): number {
  if (findings.some((f) => f.code === 'homepage_unreachable')) return 0;
  const groups = new Map<string, { severity: Severity; count: number }>();
  for (const f of findings) {
    const key = `${f.code}:${f.severity}`;
    const g = groups.get(key) ?? { severity: f.severity, count: 0 };
    g.count++;
    groups.set(key, g);
  }
  let penalty = 0;
  for (const g of groups.values()) {
    const factor = Math.min(1 + Math.log2(g.count), 3); // 1 sayfa = 1x, 2 = 2x, 4+ = 3x en fazla
    penalty += WEIGHTS[g.severity] * factor;
  }
  return Math.max(1, Math.min(100, Math.round(100 * Math.exp(-penalty / SCALE))));
}

export function severityCounts(findings: Finding[]) {
  const c: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) c[f.severity]++;
  return c;
}

export const PRIORITY: Record<Severity, number> = { critical: 1, high: 2, medium: 3, low: 4, info: 5 };
