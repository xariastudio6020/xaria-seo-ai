import type { Metadata, Viewport } from 'next';
import { getLocale } from '@/i18n/server';
import '@fontsource-variable/inter';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'XARIA SEO AI', template: '%s · XARIA SEO AI' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#101010', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
