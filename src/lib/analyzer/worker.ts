/**
 * Arka plan işleyici. Varsayılan olarak web uygulamasının içinde çalışır (instrumentation.ts);
 * istenirse ayrı süreç olarak da başlatılabilir: npx tsx scripts/worker.ts
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../../db/schema';
import { claimNextCrawl, failStaleCrawls, runCrawl } from './run';

const PARALLEL = Number(process.env.WORKER_CONCURRENCY ?? 2);

export function startWorker(log: (m: string) => void = console.log) {
  const url = process.env.DATABASE_URL;
  if (!url) { log('[worker] DATABASE_URL yok, işleyici başlamadı'); return () => {}; }
  const client = postgres(url, { max: PARALLEL + 1 });
  const db = drizzle(client, { schema });
  let stopped = false;
  let running = 0;

  const tick = async () => {
    if (stopped) return;
    try {
      await failStaleCrawls(db);
      while (!stopped && running < PARALLEL) {
        const id = await claimNextCrawl(db);
        if (!id) break;
        running++;
        log(`[worker] analiz başladı ${id}`);
        runCrawl(db, id)
          .then(() => log(`[worker] analiz bitti ${id}`))
          .catch((e) => log(`[worker] hata ${id}: ${e}`))
          .finally(() => { running--; });
      }
    } catch (e) {
      log(`[worker] kuyruk hatası: ${e}`);
    }
    if (!stopped) setTimeout(tick, 3000);
  };
  setTimeout(tick, 1000);
  log('[worker] işleyici çalışıyor');

  return async () => { stopped = true; await client.end({ timeout: 5 }); };
}
