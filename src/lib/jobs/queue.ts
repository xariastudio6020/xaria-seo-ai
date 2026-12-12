/**
 * Genel iş kuyruğu (PostgreSQL, FOR UPDATE SKIP LOCKED). Aynı iş (dedupeKey) aynı anda iki kez kuyrukta olamaz.
 */
import { and, eq, lt, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as s from '../../db/schema';

type DB = PostgresJsDatabase<typeof s>;

export type JobType = 'gsc_sync' | 'rank_check' | 'competitor_check' | 'competitor_keywords' | 'wp_scan' | 'wp_apply' | 'wp_rollback' | 'report' | 'visibility_check';

export async function enqueue(db: DB, j: { organizationId: string; siteId: string; type: JobType; payload?: Record<string, unknown>; runAfter?: Date }) {
  const rows = await db.insert(s.jobs).values({
    organizationId: j.organizationId, siteId: j.siteId, type: j.type, dedupeKey: `${j.type}:${j.siteId}`,
    payload: j.payload ?? {}, runAfter: j.runAfter ?? new Date(),
  }).onConflictDoNothing().returning({ id: s.jobs.id });
  return rows[0]?.id ?? null;
}

export async function claimNextJob(db: DB) {
  const rows = await db.execute<{ id: string }>(sql`
    update jobs set status = 'running', started_at = now(), attempts = attempts + 1
    where id = (select id from jobs where status = 'queued' and run_after <= now() order by run_after for update skip locked limit 1)
    returning id`);
  const id = rows[0]?.id;
  if (!id) return null;
  const [job] = await db.select().from(s.jobs).where(eq(s.jobs.id, id)).limit(1);
  return job ?? null;
}

export async function finishJob(db: DB, id: string, result: Record<string, unknown>) {
  await db.update(s.jobs).set({ status: 'done', result, error: null, finishedAt: new Date() }).where(eq(s.jobs.id, id));
}

/** Geçici hatalarda (ağ, kota) en fazla 3 deneme, 10 dk arayla. */
export async function failJob(db: DB, job: { id: string; attempts: number }, error: string, retry: boolean) {
  if (retry && job.attempts < 3) {
    await db.update(s.jobs).set({ status: 'queued', error, runAfter: new Date(Date.now() + 10 * 60_000) }).where(eq(s.jobs.id, job.id));
  } else {
    await db.update(s.jobs).set({ status: 'failed', error: error.slice(0, 300), finishedAt: new Date() }).where(eq(s.jobs.id, job.id));
  }
}

export async function failStaleJobs(db: DB) {
  await db.update(s.jobs).set({ status: 'failed', error: 'timeout', finishedAt: new Date() })
    .where(and(eq(s.jobs.status, 'running'), lt(s.jobs.startedAt, new Date(Date.now() - 45 * 60_000))));
}

/** Eski bitmiş işleri temizle (30 gün). */
export async function pruneJobs(db: DB) {
  await db.delete(s.fixRuns).where(lt(s.fixRuns.expiresAt, new Date()));
  await db.delete(s.jobs).where(and(sql`${s.jobs.status} in ('done', 'failed')`, lt(s.jobs.createdAt, new Date(Date.now() - 30 * 86_400_000))));
}
