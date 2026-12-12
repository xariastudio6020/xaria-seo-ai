/**
 * Düzeltme paketini kullanıcının onayıyla FTP/FTPS üzerinden siteye yükler.
 * - Önce sunucudaki eski dosyalar indirilir (yedek), sonra yeni dosyalar yazılır.
 * - Geri alma: yedekteki dosyalar geri yüklenir, sunucuda önceden olmayan dosyalar silinir.
 * - FTP sunucusu özel/iç ağ adresine çözülürse bağlanılmaz (SSRF koruması).
 * - Şifre kaydedilmez; her işlemde kullanıcı girer.
 */
import dns from 'node:dns/promises';
import { isIP } from 'node:net';
import { PassThrough, Readable } from 'node:stream';
import { posix } from 'node:path';
import { Client, FTPError } from 'basic-ftp';
import { isPrivateAddress } from '../url';
import { safePath } from '../fixer/zip';

export type FtpTarget = {
  host: string; port: number; user: string; password: string; secure: boolean; insecureTls?: boolean; remoteDir: string;
};

export class DeployError extends Error {
  constructor(public code: 'blocked' | 'dns' | 'auth' | 'connect' | 'tls' | 'not_site_root' | 'bad_path' | 'ftp_error', message?: string) { super(message ?? code); }
}

export function cleanRemoteDir(dir: string) {
  const raw = (dir || '/').trim().replace(/\\/g, '/');
  if (raw.split('/').includes('..')) throw new DeployError('bad_path');
  return posix.normalize(`/${raw}`).replace(/\/+$/, '') || '/';
}

async function resolve(host: string, allowPrivate: boolean) {
  const h = host.trim().toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(h) && !isIP(h)) throw new DeployError('dns');
  let ips: string[];
  try { ips = isIP(h) ? [h] : (await dns.lookup(h, { all: true })).map((a) => a.address); } catch { throw new DeployError('dns'); }
  if (!ips.length) throw new DeployError('dns');
  if (!allowPrivate && ips.some((ip) => isPrivateAddress(ip))) throw new DeployError('blocked');
  return ips[0];
}

export async function connect(t: FtpTarget, allowPrivate = false) {
  const ip = await resolve(t.host, allowPrivate);
  const c = new Client(30_000);
  try {
    await c.access({
      host: ip, port: t.port || 21, user: t.user, password: t.password,
      secure: t.secure, secureOptions: t.secure ? { servername: isIP(t.host) ? undefined : t.host, rejectUnauthorized: !t.insecureTls } : undefined,
    });
  } catch (e) {
    c.close();
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof FTPError && (e.code === 530 || e.code === 331)) throw new DeployError('auth', msg);
    if (/certificate|self.signed|altnames|TLS|SSL/i.test(msg)) throw new DeployError('tls', msg);
    throw new DeployError('connect', msg);
  }
  return c;
}

/** Bağlantıyı ve klasörü test eder: klasörde index.html/index.php var mı? */
export async function testTarget(t: FtpTarget, allowPrivate = false) {
  const c = await connect(t, allowPrivate);
  try {
    const dir = cleanRemoteDir(t.remoteDir);
    await c.cd(dir);
    const list = await c.list();
    const names = list.map((f) => f.name);
    const hasIndex = names.some((n) => /^index\.(html?|php)$/i.test(n));
    return { dir, hasIndex, entries: names.slice(0, 40), total: names.length };
  } catch (e) {
    if (e instanceof DeployError) throw e;
    throw new DeployError('ftp_error', e instanceof Error ? e.message : String(e));
  } finally {
    c.close();
  }
}

async function download(c: Client, path: string): Promise<Uint8Array | null> {
  const chunks: Buffer[] = [];
  const sink = new PassThrough();
  sink.on('data', (d: Buffer) => chunks.push(d));
  try {
    await c.downloadTo(sink, path);
    return new Uint8Array(Buffer.concat(chunks));
  } catch (e) {
    // dosya yok (sunucuya göre 550/551/450)
    if (e instanceof FTPError && (e.code === 550 || e.code === 551 || e.code === 450 || /no such file|not found|ENOENT/i.test(e.message))) return null;
    throw e;
  }
}

/** Dosyaları yükler. Klasördeki site kökünde index dosyası yoksa durur (yanlış klasöre yüklemeyi önler). */
export async function deployFiles(t: FtpTarget, files: Map<string, Uint8Array>, allowPrivate = false) {
  const dir = cleanRemoteDir(t.remoteDir);
  const c = await connect(t, allowPrivate);
  const backup = new Map<string, Uint8Array>();
  const created: string[] = [];
  let uploaded = 0;
  try {
    await c.cd(dir);
    const names = (await c.list()).map((f) => f.name);
    if (!names.some((n) => /^index\.(html?|php)$/i.test(n))) throw new DeployError('not_site_root');
    // Önce bütün yedekler (yükleme başlamadan, yarım kalırsa da eski hali elde)
    const paths = [...files.keys()].map((p) => {
      const sp = safePath(p);
      if (!sp) throw new DeployError('bad_path');
      return sp;
    });
    for (const p of paths) {
      await c.cd(dir);
      const old = await download(c, posix.join(dir, p));
      if (old) backup.set(p, old); else created.push(p);
    }
    // HTML en sona: önce resimler/sitemap, sonra sayfalar (sayfa yeni resme işaret ettiğinde resim hazır olsun)
    const order = [...paths].sort((a, b) => Number(/\.html?$/i.test(a)) - Number(/\.html?$/i.test(b)));
    for (const p of order) {
      await c.cd(dir);
      const full = posix.join(dir, p);
      await c.ensureDir(posix.dirname(full));
      await c.uploadFrom(Readable.from(Buffer.from(files.get(p) ?? files.get(`./${p}`)!)), posix.basename(full));
      uploaded++;
    }
    return { uploaded, backup, created, dir };
  } catch (e) {
    if (e instanceof DeployError) throw Object.assign(e, { partial: { uploaded, backup, created } });
    throw Object.assign(new DeployError('ftp_error', e instanceof Error ? e.message : String(e)), { partial: { uploaded, backup, created } });
  } finally {
    c.close();
  }
}

/** Yedeği geri yükler ve yeni oluşturulan dosyaları siler. */
export async function rollbackFiles(t: FtpTarget, backup: Map<string, Uint8Array>, created: string[], allowPrivate = false) {
  const dir = cleanRemoteDir(t.remoteDir);
  const c = await connect(t, allowPrivate);
  let restored = 0; let removed = 0;
  try {
    for (const [p, data] of backup) {
      const sp = safePath(p); if (!sp) continue;
      const full = posix.join(dir, sp);
      await c.cd(dir);
      await c.ensureDir(posix.dirname(full));
      await c.uploadFrom(Readable.from(Buffer.from(data)), posix.basename(full));
      restored++;
    }
    for (const p of created) {
      const sp = safePath(p); if (!sp) continue;
      try { await c.remove(posix.join(dir, sp)); removed++; } catch { /* zaten yok */ }
    }
    return { restored, removed };
  } catch (e) {
    throw new DeployError('ftp_error', e instanceof Error ? e.message : String(e));
  } finally {
    c.close();
  }
}
