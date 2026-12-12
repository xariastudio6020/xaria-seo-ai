/**
 * Google PageSpeed Insights (Lighthouse) – gerçek hız ve mobil ölçümü.
 * PAGESPEED_API_KEY yoksa "not_configured" döner; tahmini değer üretilmez.
 */
import { fetch as ufetch } from 'undici';

export type PageSpeedMetrics = {
  performance: number | null;
  seo: number | null;
  accessibility: number | null;
  bestPractices: number | null;
  lcpMs: number | null;
  cls: number | null;
  tbtMs: number | null;
  fcpMs: number | null;
};

export type PageSpeedResult =
  | { status: 'ok'; url: string; mobile: PageSpeedMetrics; desktop: PageSpeedMetrics | null; fetchedAt: string }
  | { status: 'not_configured' }
  | { status: 'error'; error: string };

const score = (v: unknown) => (typeof v === 'number' ? Math.round(v * 100) : null);
const num = (v: unknown) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : null);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parsePsi(json: any): PageSpeedMetrics {
  const lr = json?.lighthouseResult ?? {};
  const c = lr.categories ?? {};
  const a = lr.audits ?? {};
  return {
    performance: score(c.performance?.score),
    seo: score(c.seo?.score),
    accessibility: score(c.accessibility?.score),
    bestPractices: score(c['best-practices']?.score),
    lcpMs: num(a['largest-contentful-paint']?.numericValue),
    cls: num(a['cumulative-layout-shift']?.numericValue),
    tbtMs: num(a['total-blocking-time']?.numericValue),
    fcpMs: num(a['first-contentful-paint']?.numericValue),
  };
}

export async function runPageSpeed(url: string, apiKey = process.env.PAGESPEED_API_KEY): Promise<PageSpeedResult> {
  if (!apiKey) return { status: 'not_configured' };
  const call = async (strategy: 'mobile' | 'desktop') => {
    const q = new URLSearchParams({ url, strategy, key: apiKey });
    for (const cat of ['performance', 'seo', 'accessibility', 'best-practices']) q.append('category', cat);
    const res = await ufetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, { signal: AbortSignal.timeout(90_000) });
    if (!res.ok) throw new Error(`psi_http_${res.status}`);
    return parsePsi(await res.json());
  };
  try {
    const mobile = await call('mobile');
    let desktop: PageSpeedMetrics | null = null;
    try { desktop = await call('desktop'); } catch { /* masaüstü opsiyonel */ }
    return { status: 'ok', url, mobile, desktop, fetchedAt: new Date().toISOString() };
  } catch (e) {
    return { status: 'error', error: e instanceof Error ? e.message : 'psi_error' };
  }
}
