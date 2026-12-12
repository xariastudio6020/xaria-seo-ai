/**
 * Güvenli zip okuma/yazma.
 * - Zip-slip: "../" veya mutlak yol içeren dosyalar reddedilir.
 * - Zip bombası: toplam açılmış boyut ve dosya sayısı sınırlıdır.
 * - Tek bir üst klasör varsa (ör. "diamondlimousine/") otomatik çıkarılır.
 */
import { unzipSync, zipSync, type Unzipped } from 'fflate';

export const ZIP_LIMITS = { maxFiles: 5000, maxTotalBytes: 600 * 1024 * 1024, maxZipBytes: 200 * 1024 * 1024 };

export class ZipError extends Error {
  constructor(public code: 'too_large' | 'too_many_files' | 'bad_zip' | 'unsafe_path' | 'no_html') { super(code); }
}

export type SiteFiles = Map<string, Uint8Array>;

export function safePath(name: string): string | null {
  const n = name.replace(/\\/g, '/');
  if (n.startsWith('/') || /^[a-zA-Z]:/.test(n)) return null;
  const parts = n.split('/').filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..')) return null;
  return parts.join('/');
}

const IGNORE = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|\.git)(\/|$)/;

export function readZip(buf: Uint8Array, limits = ZIP_LIMITS): SiteFiles {
  if (buf.byteLength > limits.maxZipBytes) throw new ZipError('too_large');
  let total = 0;
  let count = 0;
  let unsafe = false;
  let files: Unzipped;
  try {
    files = unzipSync(buf, {
      filter: (f) => {
        if (f.name.endsWith('/') || IGNORE.test(f.name)) return false;
        if (safePath(f.name) === null) { unsafe = true; return false; }
        count++;
        total += f.originalSize;
        if (count > limits.maxFiles) throw new ZipError('too_many_files');
        if (total > limits.maxTotalBytes) throw new ZipError('too_large');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ZipError) throw e;
    throw new ZipError('bad_zip');
  }
  if (unsafe) throw new ZipError('unsafe_path');
  const out: SiteFiles = new Map();
  for (const [name, data] of Object.entries(files)) {
    if (data.byteLength > limits.maxTotalBytes) throw new ZipError('too_large'); // boyut bilgisi yanıltıcıysa
    out.set(safePath(name)!, data);
  }
  // Ortak üst klasörü kaldır
  const names = [...out.keys()];
  const first = names[0]?.split('/')[0];
  if (first && names.length && names.every((n) => n.startsWith(first + '/'))) {
    const stripped: SiteFiles = new Map();
    for (const [n, d] of out) stripped.set(n.slice(first.length + 1), d);
    return stripped;
  }
  return out;
}

export function writeZip(files: SiteFiles, prefix = ''): Uint8Array {
  const obj: Record<string, Uint8Array> = {};
  for (const [n, d] of files) obj[prefix + n] = d;
  return zipSync(obj, { level: 6 });
}
