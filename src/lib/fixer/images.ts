/** Görsel küçültme: en fazla 1920 px genişlik, aynı dosya adı ve biçim. Sadece belirgin kazanç varsa yazılır. */
import sharp from 'sharp';

export const IMG_LIMIT_BYTES = 300 * 1024;

export async function compressImage(data: Uint8Array, ext: string): Promise<Uint8Array | null> {
  const e = ext.toLowerCase();
  if (!['jpg', 'jpeg', 'png', 'webp'].includes(e)) return null;
  try {
    let img = sharp(data, { failOn: 'none' }).rotate();
    const meta = await img.metadata();
    if ((meta.width ?? 0) > 1920) img = img.resize({ width: 1920, withoutEnlargement: true });
    const out = e === 'png'
      ? await img.png({ compressionLevel: 9, palette: !meta.hasAlpha, quality: 85, effort: 7 }).toBuffer()
      : e === 'webp'
        ? await img.webp({ quality: 80 }).toBuffer()
        : await img.jpeg({ quality: 80, mozjpeg: true, progressive: true }).toBuffer();
    return out.byteLength < data.byteLength * 0.9 ? new Uint8Array(out) : null;
  } catch {
    return null; // bozuk görsel: dokunma
  }
}

/** base64 gömülü görseli dosyaya çevirir. Bozuksa null. */
export async function decodeInlineImage(mime: string, b64: string): Promise<{ data: Uint8Array; ext: string } | null> {
  if (!/^[A-Za-z0-9+/=\s]+$/.test(b64)) return null;
  const clean = b64.replace(/\s/g, '');
  if (clean.length % 4 === 1) return null;
  const buf = Buffer.from(clean, 'base64');
  const ext = mime === 'jpeg' || mime === 'jpg' ? 'jpg' : mime === 'png' ? 'png' : mime === 'webp' ? 'webp' : mime === 'gif' ? 'gif' : null;
  if (!ext) return null;
  try {
    await sharp(buf, { failOn: 'error' }).metadata();
  } catch {
    return null;
  }
  const compressed = ext !== 'gif' && buf.byteLength > IMG_LIMIT_BYTES ? await compressImage(buf, ext) : null;
  return { data: compressed ?? new Uint8Array(buf), ext };
}
