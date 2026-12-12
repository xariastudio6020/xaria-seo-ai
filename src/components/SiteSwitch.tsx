'use client';

import { usePathname, useRouter } from 'next/navigation';

/** Sayfadaki siteyi değiştirir (?site=...). */
export function SiteSwitch({ sites, value, label }: { sites: { id: string; name: string; domain: string }[]; value: string; label: string }) {
  const router = useRouter();
  const path = usePathname();
  if (sites.length < 2) return null;
  return (
    <label className="site-switch">
      <span>{label}</span>
      <select value={value} onChange={(e) => router.push(`${path}?site=${e.target.value}`)}>
        {sites.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.domain}</option>)}
      </select>
    </label>
  );
}
