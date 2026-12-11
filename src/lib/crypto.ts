/**
 * Entegrasyon bilgilerini (Google token, WordPress uygulama şifresi) veritabanında
 * şifreli tutmak için AES-256-GCM. Anahtar ENCRYPTION_KEY ortam değişkeninden gelir.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const VERSION = 'v1';

function keyFrom(secret: string): Buffer {
  if (!secret || secret.length < 32) throw new Error('ENCRYPTION_KEY en az 32 karakter olmalı');
  return createHash('sha256').update(secret).digest();
}

export function encryptJson(value: unknown, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64'), tag.toString('base64'), data.toString('base64')].join('.');
}

export function decryptJson<T = unknown>(payload: string, secret: string): T {
  const [ver, iv, tag, data] = payload.split('.');
  if (ver !== VERSION || !iv || !tag || !data) throw new Error('Şifreli veri biçimi tanınmadı');
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  const out = Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]);
  return JSON.parse(out.toString('utf8')) as T;
}
