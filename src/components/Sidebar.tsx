'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { authClient } from '@/lib/auth-client';
import { setLocale } from '@/app/actions';
import { Brand } from './Brand';
import type { Dict, Locale } from '@/i18n/dictionaries';

type Item = { href: string; label: string; stage?: number };

export function Shell({ t, locale, user, org, isPlatformAdmin, stageLabel, children }: {
  t: Dict['nav']; locale: Locale; user: { name: string; email: string }; org: string; isPlatformAdmin: boolean; stageLabel: string; children: React.ReactNode;
}) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const groups: { title: string; items: Item[] }[] = [
    { title: t.overview, items: [{ href: '/dashboard', label: t.dashboard }, { href: '/sites', label: t.sites }] },
    { title: t.seo, items: [
      { href: '/analyzer', label: t.analyzer },
      { href: '/fixer', label: t.fixer },
      { href: '/keywords', label: t.keywords },
      { href: '/content', label: t.content },
      { href: '/rankings', label: t.rankings },
      { href: '/search-console', label: t.google },
      { href: '/competitors', label: t.competitors },
      { href: '/wordpress', label: t.wordpress },
      { href: '/reports', label: t.reports },
      { href: '/visibility', label: t.visibility },
    ] },
    { title: t.settings, items: [
      { href: '/integrations', label: t.integrations },
      { href: '/billing', label: t.billing },
      ...(isPlatformAdmin ? [{ href: '/admin', label: t.admin }] : []),
    ] },
  ];

  async function logout() {
    await authClient.signOut();
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className={`shell${open ? ' open' : ''}`}>
      <aside className="side" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOpen(false); }}>
        <Brand subtitle={org} />
        {groups.map((g) => (
          <div key={g.title}>
            <div className="side-group">{g.title}</div>
            {g.items.map((it) => (
              <Link key={it.href} href={it.href} className={`nav${path === it.href || path.startsWith(it.href + '/') ? ' active' : ''}`}>
                <span>{it.label}</span>
                {it.stage && <span className="soon">{stageLabel} {it.stage}</span>}
              </Link>
            ))}
          </div>
        ))}
        <div className="side-foot">
          <div className="who"><b>{user.name}</b>{user.email}</div>
          <form action={setLocale} className="lang" aria-label={t.language}>
            {(['de', 'tr', 'en'] as const).map((l) => (
              <button key={l} name="lang" value={l} className={l === locale ? 'on' : ''}>{l.toUpperCase()}</button>
            ))}
          </form>
          <button className="btn btn-ghost" onClick={logout}>{t.logout}</button>
        </div>
      </aside>
      <div style={{ minWidth: 0 }}>
        <div className="topbar">
          <Brand />
          <button className="btn btn-ghost" onClick={() => setOpen(true)} aria-label="Menu">☰</button>
        </div>
        <main className="main" onClick={() => open && setOpen(false)}>{children}</main>
      </div>
    </div>
  );
}
