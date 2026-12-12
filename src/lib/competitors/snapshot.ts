/**
 * Rakip (ve karşılaştırma için kendi site) özeti. Sadece herkese açık sayfalar, robots.txt'ye uyularak,
 * sitenin kendisiyle AYNI kurallar ve AYNI sayfa sınırıyla taranır; böylece skorlar adil karşılaştırılır.
 * Trafik, ziyaretçi sayısı gibi dışarıdan görülemeyen veriler tahmin edilmez.
 */
import { analyze } from '../analyzer/rules';
import { computeScore, severityCounts } from '../analyzer/score';
import type { PageSpeedResult } from '../analyzer/pagespeed';
import type { CrawlResult } from '../crawler/crawl';

export const COMPARE_PAGES = 30;

export type Snapshot = {
  score: number;
  pagesCrawled: number;
  htmlPages: number;
  pageLimitReached: boolean;
  sitemapUrls: number | null;
  https: CrawlResult['https'];
  avgWords: number | null;
  medianWords: number | null;
  thinPages: number;
  blogPages: number;
  languages: string[];
  hreflang: boolean;
  schemaTypes: string[];
  pagesWithSchema: number;
  imagesNoAltPct: number | null;
  avgTtfbMs: number | null;
  home: {
    url: string; title: string | null; titleLen: number; description: string | null; descLen: number;
    h1: string | null; og: boolean; lang: string | null;
  } | null;
  severities: ReturnType<typeof severityCounts>;
  pagespeed: { performance: number | null; lcpMs: number | null } | null;
};

const BLOG = /\/(blog|news|ratgeber|magazin|aktuelles|artikel|journal|haber|yazilar)(\/|\.|$)/i;

function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function buildSnapshot(r: CrawlResult, psi: PageSpeedResult | null): Snapshot {
  const findings = analyze(r, psi);
  const html = r.pages.filter((p) => p.parsed && p.status === 200 && !p.duplicateOf);
  const words = html.map((p) => p.parsed!.wordCount);
  const imgs = html.flatMap((p) => p.parsed!.images.filter((i) => !i.inline));
  const ttfb = html.map((p) => p.ttfbMs).filter((x): x is number => typeof x === 'number');
  const h = r.home?.parsed ? r.home : null;
  const metrics = psi && psi.status === 'ok' ? psi.mobile : null;
  return {
    score: computeScore(findings),
    pagesCrawled: r.pages.length,
    htmlPages: html.length,
    pageLimitReached: r.pageLimitReached,
    sitemapUrls: r.sitemap.found && r.sitemap.valid ? r.sitemap.urls.length : null,
    https: r.https,
    avgWords: words.length ? Math.round(words.reduce((a, b) => a + b, 0) / words.length) : null,
    medianWords: median(words),
    thinPages: words.filter((w) => w < 300).length,
    blogPages: html.filter((p) => BLOG.test(new URL(p.finalUrl).pathname)).length,
    languages: [...new Set(html.map((p) => p.parsed!.lang?.slice(0, 2).toLowerCase()).filter((x): x is string => Boolean(x)))].sort(),
    hreflang: html.some((p) => p.parsed!.hreflang.length > 0),
    schemaTypes: [...new Set(html.flatMap((p) => p.parsed!.structuredData))].sort().slice(0, 20),
    pagesWithSchema: html.filter((p) => p.parsed!.structuredData.length > 0).length,
    imagesNoAltPct: imgs.length ? Math.round((imgs.filter((i) => i.alt === null).length / imgs.length) * 100) : null,
    avgTtfbMs: ttfb.length ? Math.round(ttfb.reduce((a, b) => a + b, 0) / ttfb.length) : null,
    home: h ? {
      url: h.finalUrl,
      title: h.parsed!.title, titleLen: h.parsed!.title?.length ?? 0,
      description: h.parsed!.metaDescription, descLen: h.parsed!.metaDescription?.length ?? 0,
      h1: h.parsed!.h1[0] ?? null, og: h.parsed!.og.title && h.parsed!.og.image, lang: h.parsed!.lang,
    } : null,
    severities: severityCounts(findings),
    pagespeed: metrics ? { performance: metrics.performance ?? null, lcpMs: metrics.lcpMs ?? null } : null,
  };
}
