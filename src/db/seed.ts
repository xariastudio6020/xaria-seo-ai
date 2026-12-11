import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { plans, type PlanLimits } from './schema';

/** Başlangıç paketleri. Admin sonradan değiştirebilir; mevcut paketlerin üzerine yazılmaz. */
export const DEFAULT_PLANS: { code: string; name: string; priceCents: number; sortOrder: number; limits: PlanLimits }[] = [
  {
    code: 'basic', name: 'BASIC', priceCents: 4900, sortOrder: 1,
    limits: { sites: 1, aiArticlesPerMonth: 4, keywordResearch: false, competitors: false, searchConsole: false, pdfReports: false, aiVisibility: false, prioritySupport: false },
  },
  {
    code: 'pro', name: 'PRO', priceCents: 9900, sortOrder: 2,
    limits: { sites: 3, aiArticlesPerMonth: 15, keywordResearch: true, competitors: true, searchConsole: true, pdfReports: true, aiVisibility: false, prioritySupport: false },
  },
  {
    code: 'business', name: 'BUSINESS', priceCents: 14900, sortOrder: 3,
    limits: { sites: 10, aiArticlesPerMonth: 50, keywordResearch: true, competitors: true, searchConsole: true, pdfReports: true, aiVisibility: true, prioritySupport: true },
  },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function seedPlans(db: PostgresJsDatabase<any>) {
  for (const p of DEFAULT_PLANS) {
    await db.insert(plans).values({ ...p, currency: 'EUR', active: true }).onConflictDoNothing({ target: plans.code });
  }
  await db.execute(sql`select 1`);
}
