/** Basit robots.txt okuyucu: bizim bot ve "*" grupları, Allow/Disallow, Sitemap, Crawl-delay. */

export type Robots = {
  rules: { allow: boolean; path: string }[];
  sitemaps: string[];
  crawlDelay: number | null;
  blocksAll: boolean;
};

export function parseRobots(text: string, agent = 'xariaseobot'): Robots {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean);
  type Group = { agents: string[]; rules: Robots['rules']; delay: number | null };
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let cur: Group | null = null;
  let lastWasAgent = false;

  for (const line of lines) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    const val = line.slice(i + 1).trim();
    if (key === 'sitemap') { if (val) sitemaps.push(val); continue; }
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [], delay: null }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'disallow') { if (val) cur.rules.push({ allow: false, path: val }); }
    else if (key === 'allow') { if (val) cur.rules.push({ allow: true, path: val }); }
    else if (key === 'crawl-delay') { const n = Number(val); if (Number.isFinite(n)) cur.delay = n; }
  }

  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules);
  const delay = chosen.map((g) => g.delay).find((d) => d !== null) ?? null;
  return { rules, sitemaps, crawlDelay: delay, blocksAll: !isAllowed({ rules } as Robots, '/') };
}

function toRegex(path: string) {
  const esc = path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp('^' + (esc.endsWith('\\$') ? esc.slice(0, -2) + '$' : esc));
}

/** En uzun eşleşen kural kazanır; eşitlikte Allow kazanır (Google kuralı). */
export function isAllowed(robots: Pick<Robots, 'rules'>, pathWithQuery: string): boolean {
  let best: { len: number; allow: boolean } | null = null;
  for (const r of robots.rules) {
    if (toRegex(r.path).test(pathWithQuery)) {
      const len = r.path.length;
      if (!best || len > best.len || (len === best.len && r.allow)) best = { len, allow: r.allow };
    }
  }
  return best ? best.allow : true;
}
