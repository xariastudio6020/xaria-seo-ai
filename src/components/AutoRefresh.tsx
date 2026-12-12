'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Analiz sürerken sayfayı birkaç saniyede bir sunucudan yeniler. */
export function AutoRefresh({ everyMs = 3000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(t);
  }, [router, everyMs]);
  return null;
}
