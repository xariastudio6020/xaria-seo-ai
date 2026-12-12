import * as cheerio from 'cheerio';

export type ParsedSitemap =
  | { kind: 'urlset'; urls: string[] }
  | { kind: 'index'; sitemaps: string[] }
  | { kind: 'invalid' };

export function parseSitemap(xml: string): ParsedSitemap {
  if (!/<(urlset|sitemapindex)[\s>]/i.test(xml)) return { kind: 'invalid' };
  const $ = cheerio.load(xml, { xml: true });
  const locs = (sel: string) => $(sel).map((_, el) => $(el).text().trim()).get().filter(Boolean);
  if ($('sitemapindex').length) return { kind: 'index', sitemaps: locs('sitemap > loc') };
  return { kind: 'urlset', urls: locs('url > loc') };
}
