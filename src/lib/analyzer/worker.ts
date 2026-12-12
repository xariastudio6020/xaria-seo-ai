/**
 * Arka plan işleyici. Varsayılan olarak web uygulamasının içinde çalışır (instrumentation.ts);
 * istenirse ayrı süreç olarak da başlatılabilir: npx tsx scripts/worker.ts
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../../db/schema';
import { claimNextCrawl, failStaleCrawls, runCrawl } from './run';
import { claimNextJob, failJob, failStaleJobs, finishJob, pruneJobs } from '../jobs/queue';
import { JobError, runJob, scheduleDue } from '../jobs/handlers';

const PARALLEL = Number(process.env.WORKER_CONCURRENCY ?? 2);

export function startWorker(log: (m: string) => void = console.log) {
  const url = process.env.DATABASE_URL;
  if (!url) { log('[worker] DATABASE_URL yok, işleyici başlamadı'); return () => {}; }
  const client = postgres(url, { max: PARALLEL + 1 });
  const db = drizzle(client, { schema });
  let stopped = false;
  let running = 0;
  let jobRunning = false;
  let lastSchedule = 0;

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
      // Düzenli işler (10 dakikada bir kontrol)
      if (Date.now() - lastSchedule > 10 * 60_000) {
        lastSchedule = Date.now();
        await failStaleJobs(db);
        await pruneJobs(db);
        const r = await scheduleDue(db);
        if (r.enqueued) log(`[worker] ${r.enqueued} düzenli iş kuyruğa alındı`);
      }
      // Genel işler: aynı anda bir tane (dış servis kotalarını korumak için)
      if (!jobRunning) {
        const job = await claimNextJob(db);
        if (job) {
          jobRunning = true;
          log(`[worker] iş başladı ${job.type} ${job.id}`);
          runJob(db, job)
            .then((res) => finishJob(db, job.id, res as Record<string, unknown>).then(() => log(`[worker] iş bitti ${job.type} ${job.id}`)))
            .catch((e) => {
              const code = e instanceof JobError ? e.code : e instanceof Error ? e.message : 'error';
              log(`[worker] iş hatası ${job.type} ${job.id}: ${code}`);
              return failJob(db, job, code, e instanceof JobError ? e.retry : true);
            })
            .catch(() => {})
            .finally(() => { jobRunning = false; });
        }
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
