/**
 * Rakip karşılaştırmasından kural tabanlı, ölçülebilir fırsatlar. Sadece iki tarafın da gerçek tarama verisi
 * olduğunda üretilir; tahmin veya genel tavsiye yoktur.
 */
import type { Snapshot } from './snapshot';

export type Insight = { kind: 'blog' | 'words' | 'schema' | 'hreflang' | 'score' | 'speed'; domain: string; n?: number | string; m?: number | string; list?: string };

/** Herkesin kullandığı, fark yaratmayan türler */
const IGNORE_SCHEMA = new Set(['WebSite', 'WebPage', 'BreadcrumbList', 'SiteNavigationElement', 'ImageObject', 'Organization']);

export function insights(own: Snapshot, rivals: { domain: string; snap: Snapshot }[]): Insight[] {
  const out: Insight[] = [];
  for (const { domain, snap: c } of rivals) {
    if (c.score - own.score >= 10) out.push({ kind: 'score', domain, n: c.score, m: own.score });
    if (c.blogPages >= 3 && c.blogPages >= own.blogPages * 2 + 1) out.push({ kind: 'blog', domain, n: c.blogPages, m: own.blogPages });
    if (c.avgWords && own.avgWords !== null && c.avgWords >= 300 && c.avgWords > own.avgWords * 1.3) out.push({ kind: 'words', domain, n: c.avgWords, m: own.avgWords });
    const missing = c.schemaTypes.filter((t) => !own.schemaTypes.includes(t) && !IGNORE_SCHEMA.has(t));
    if (missing.length) out.push({ kind: 'schema', domain, list: missing.slice(0, 5).join(', ') });
    if (c.hreflang && !own.hreflang) out.push({ kind: 'hreflang', domain });
    const cp = c.pagespeed?.performance; const op = own.pagespeed?.performance;
    if (typeof cp === 'number' && typeof op === 'number' && cp - op >= 15) out.push({ kind: 'speed', domain, n: cp, m: op });
  }
  const order = { score: 0, blog: 1, words: 2, schema: 3, speed: 4, hreflang: 5 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

export function fillInsight(tpl: string, i: Insight) {
  return tpl.replace('{d}', i.domain).replace('{n}', String(i.n ?? '')).replace('{m}', String(i.m ?? '')).replace('{list}', i.list ?? '');
}
