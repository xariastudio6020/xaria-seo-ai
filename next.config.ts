import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  // Çalışma anında kendi dosyalarını (yazı tipi verisi vb.) okuyan paketler paketlenmez
  serverExternalPackages: ['pdfkit', 'basic-ftp', 'stripe'],
  // PDF yazı tipleri standalone çıktıya da kopyalansın
  outputFileTracingIncludes: { '/**': ['./assets/fonts/**'] },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
