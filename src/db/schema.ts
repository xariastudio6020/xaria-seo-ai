/**
 * XARIA SEO AI – veritabanı şeması.
 *
 * Kural: müşteri verisi tutan her tabloda `organization_id` vardır ve bütün sorgular
 * `src/db/tenant.ts` içindeki fonksiyonlarla bu alana göre filtrelenir.
 * Bir müşteri başka bir müşterinin verisini okuyamaz, değiştiremez.
 */
import {
  pgTable, text, timestamp, boolean, integer, uuid, jsonb, pgEnum, uniqueIndex, index, primaryKey, real, customType,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/* ---------------------------------------------------------------- Giriş (Better Auth) */

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ---------------------------------------------------------------- Organizasyon ve abonelik */

export const memberRole = pgEnum('member_role', ['owner', 'admin', 'member']);

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** Platform yöneticisi (XARIA) organizasyonu mu? Admin paneli sadece buna açılır. */
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [
  // Sistemde en fazla bir platform yöneticisi organizasyonu olabilir (kilit + veritabanı garantisi).
  uniqueIndex('organizations_one_platform_admin_uq').on(t.isPlatformAdmin).where(sql`${t.isPlatformAdmin} = true`),
]);

export const memberships = pgTable('memberships', {
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  role: memberRole('role').notNull().default('member'),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.organizationId, t.userId] }), index('memberships_user_idx').on(t.userId)]);

/** Paketler admin tarafından değiştirilebilir. Limitler JSON olarak tutulur. */
export const plans = pgTable('plans', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  priceCents: integer('price_cents').notNull(),
  currency: text('currency').notNull().default('EUR'),
  limits: jsonb('limits').$type<PlanLimits>().notNull(),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
});

export type PlanLimits = {
  sites: number;
  aiArticlesPerMonth: number;
  keywordResearch: boolean;
  competitors: boolean;
  searchConsole: boolean;
  pdfReports: boolean;
  aiVisibility: boolean;
  prioritySupport: boolean;
};

export const subscriptionStatus = pgEnum('subscription_status', ['trialing', 'active', 'past_due', 'canceled', 'manual']);

export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  planCode: text('plan_code').notNull().references(() => plans.code),
  status: subscriptionStatus('status').notNull().default('manual'),
  stripeCustomerId: text('stripe_customer_id'),
  stripeSubscriptionId: text('stripe_subscription_id'),
  /** trialing: deneme bitişi; active: dönem sonu */
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('subscriptions_org_uq').on(t.organizationId)]);

/** İşlenmiş Stripe olayları (aynı olay iki kez işlenmesin) */
export const stripeEvents = pgTable('stripe_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  createdAt: createdAt(),
});

/* ---------------------------------------------------------------- Web siteleri ve analiz */

export const sites = pgTable('sites', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  url: text('url').notNull(),
  domain: text('domain').notNull(),
  defaultLanguage: text('default_language').notNull().default('de'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('sites_org_domain_uq').on(t.organizationId, t.domain)]);

export const crawlStatus = pgEnum('crawl_status', ['queued', 'running', 'done', 'failed']);

export const crawls = pgTable('crawls', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  status: crawlStatus('status').notNull().default('queued'),
  pagesCrawled: integer('pages_crawled').notNull().default(0),
  maxPages: integer('max_pages').notNull().default(50),
  requestedBy: text('requested_by').references(() => user.id, { onDelete: 'set null' }),
  score: integer('score'),
  /** robots, sitemap, https, PageSpeed, hata sayıları – rapor sayfası bunu kullanır */
  summary: jsonb('summary').$type<Record<string, unknown>>(),
  error: text('error'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('crawls_org_site_idx').on(t.organizationId, t.siteId)]);

export const pages = pgTable('pages', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  crawlId: uuid('crawl_id').notNull().references(() => crawls.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  statusCode: integer('status_code'),
  title: text('title'),
  metaDescription: text('meta_description'),
  canonical: text('canonical'),
  h1: jsonb('h1').$type<string[]>(),
  h2: jsonb('h2').$type<string[]>(),
  wordCount: integer('word_count'),
  loadMs: integer('load_ms'),
  data: jsonb('data').$type<Record<string, unknown>>(),
  createdAt: createdAt(),
}, (t) => [index('pages_crawl_idx').on(t.crawlId)]);

export const severity = pgEnum('severity', ['critical', 'high', 'medium', 'low', 'info']);
export const issueStatus = pgEnum('issue_status', ['open', 'fixed', 'ignored']);

export const issues = pgTable('issues', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  crawlId: uuid('crawl_id').references(() => crawls.id, { onDelete: 'set null' }),
  pageUrl: text('page_url'),
  code: text('code').notNull(),
  category: text('category').notNull().default('technical'),
  severity: severity('severity').notNull(),
  title: text('title').notNull(),
  recommendation: text('recommendation').notNull(),
  status: issueStatus('status').notNull().default('open'),
  /** {n, v, urls} – metinler dile göre i18n/issues.ts'den üretilir */
  data: jsonb('data').$type<{ n?: number; v?: string | number; urls?: string[] }>(),
  /** Bu hata ilk ne zaman görüldü (sonraki analizlerde korunur) */
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
}, (t) => [index('issues_org_site_status_idx').on(t.organizationId, t.siteId, t.status)]);

export const taskStatus = pgEnum('task_status', ['todo', 'in_progress', 'done', 'dismissed']);

export const tasks = pgTable('tasks', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  issueId: uuid('issue_id').references(() => issues.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  description: text('description'),
  /** 1 = en acil */
  priority: integer('priority').notNull().default(3),
  /** Otomatik görevler: {code, n} – başlık dile göre üretilir */
  data: jsonb('data').$type<{ code?: string; n?: number; auto?: boolean }>(),
  status: taskStatus('status').notNull().default('todo'),
  createdAt: createdAt(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}, (t) => [index('tasks_org_status_idx').on(t.organizationId, t.status)]);

/* ---------------------------------------------------------------- Anahtar kelimeler */

export const keywords = pgTable('keywords', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  keyword: text('keyword').notNull(),
  location: text('location').notNull().default('Austria'),
  language: text('language').notNull().default('de'),
  groupName: text('group_name'),
  /** Gerçek veri sağlayıcıdan gelmediyse NULL kalır. Tahmin yazılmaz. */
  searchVolume: integer('search_volume'),
  difficulty: integer('difficulty'),
  intent: text('intent'),
  cpc: real('cpc'),
  competition: real('competition'),
  /** Verinin kaynağı: 'dataforseo', 'gsc' vb. NULL = veri yok. */
  dataSource: text('data_source'),
  dataUpdatedAt: timestamp('data_updated_at', { withTimezone: true }),
  tracked: boolean('tracked').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('keywords_site_kw_uq').on(t.siteId, t.keyword, t.location, t.language)]);

export const keywordRankings = pgTable('keyword_rankings', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  keywordId: uuid('keyword_id').notNull().references(() => keywords.id, { onDelete: 'cascade' }),
  checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
  /**
   * dataforseo: Google'daki organik sıra (NULL = ilk 100'de yok).
   * gsc: Search Console'daki son 7 günlük ORTALAMA pozisyon (NULL kaydı yazılmaz; veri yoksa satır yoktur).
   */
  position: real('position'),
  rankingUrl: text('ranking_url'),
  source: text('source').notNull(),
  /** gsc: tıklama/gösterim; dataforseo: konum, dil, maliyet */
  data: jsonb('data').$type<Record<string, unknown>>(),
}, (t) => [index('rankings_kw_date_idx').on(t.keywordId, t.checkedAt)]);

/* ---------------------------------------------------------------- İçerik */

export const contentStatus = pgEnum('content_status', ['draft', 'approved', 'published', 'archived']);

export const contents = pgTable('contents', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  slug: text('slug'),
  metaTitle: text('meta_title'),
  metaDescription: text('meta_description'),
  language: text('language').notNull(),
  targetKeyword: text('target_keyword'),
  topic: text('topic'),
  tone: text('tone'),
  bodyMarkdown: text('body_markdown').notNull().default(''),
  faq: jsonb('faq').$type<{ q: string; a: string }[]>().notNull().default([]),
  internalLinks: jsonb('internal_links').$type<{ url: string; anchor: string; reason?: string }[]>().notNull().default([]),
  relatedKeywords: jsonb('related_keywords').$type<string[]>().notNull().default([]),
  /** AI çıktısı uyarıları (ör. yer tutucu var, meta uzun) */
  warnings: jsonb('warnings').$type<string[]>().notNull().default([]),
  wordCount: integer('word_count'),
  /** İnceleme notu – yayından önce kontrol eden kişinin notu */
  reviewNotes: text('review_notes'),
  status: contentStatus('status').notNull().default('draft'),
  aiGenerated: boolean('ai_generated').notNull().default(false),
  aiProvider: text('ai_provider'),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  approvedBy: text('approved_by').references(() => user.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  publishedUrl: text('published_url'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  /** WordPress yazı ID'si ve durumu (draft/publish) */
  externalId: text('external_id'),
  externalStatus: text('external_status'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('contents_org_status_idx').on(t.organizationId, t.status)]);

/* ---------------------------------------------------------------- Rakipler */

export const competitors = pgTable('competitors', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  domain: text('domain').notNull(),
  name: text('name'),
  /** Herkese açık sayfaların aynı kurallarla taranmasından çıkan özet (bkz. lib/competitors/snapshot.ts) */
  lastSnapshot: jsonb('last_snapshot').$type<Record<string, unknown>>(),
  lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
  lastError: text('last_error'),
  /** DataForSEO: bu alan adının Google'da sıralandığı kelimeler. Sağlayıcı yoksa NULL. */
  keywordSnapshot: jsonb('keyword_snapshot').$type<Record<string, unknown>>(),
  keywordsCheckedAt: timestamp('keywords_checked_at', { withTimezone: true }),
  /** true = kullanıcının kendi sitesi (karşılaştırma tabanı). Listede rakip olarak gösterilmez. */
  isOwn: boolean('is_own').notNull().default(false),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('competitors_site_domain_uq').on(t.siteId, t.domain)]);

/* ---------------------------------------------------------------- Arka plan işleri */

export const jobStatus = pgEnum('job_status', ['queued', 'running', 'done', 'failed']);

/** Genel iş kuyruğu (Search Console eşitleme, sıralama kontrolü, rakip tarama). */
export const jobs = pgTable('jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').references(() => sites.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  /** Aynı iş kuyrukta iki kez olmasın: ör. "gsc_sync:<siteId>" */
  dedupeKey: text('dedupe_key').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  status: jobStatus('status').notNull().default('queued'),
  attempts: integer('attempts').notNull().default(0),
  runAfter: timestamp('run_after', { withTimezone: true }).notNull().defaultNow(),
  result: jsonb('result').$type<Record<string, unknown>>(),
  error: text('error'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  index('jobs_queue_idx').on(t.status, t.runAfter),
  uniqueIndex('jobs_active_dedupe_uq').on(t.dedupeKey).where(sql`${t.status} in ('queued', 'running')`),
]);

/* ---------------------------------------------------------------- Google Search Console verisi */

/** Search Console'dan gelen GERÇEK veriler. kind: date | query | page | query7 (son 7 gün, sıralama için) */
export const gscRows = pgTable('gsc_rows', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  key: text('key').notNull(),
  clicks: integer('clicks').notNull(),
  impressions: integer('impressions').notNull(),
  ctr: real('ctr').notNull(),
  position: real('position').notNull(),
  periodStart: text('period_start').notNull(),
  periodEnd: text('period_end').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('gsc_rows_site_kind_idx').on(t.siteId, t.kind)]);

/* ---------------------------------------------------------------- Entegrasyonlar */

export const integrationProvider = pgEnum('integration_provider', ['google_search_console', 'google_analytics', 'wordpress']);
export const integrationStatus = pgEnum('integration_status', ['connected', 'error', 'revoked']);

export const integrations = pgTable('integrations', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').references(() => sites.id, { onDelete: 'cascade' }),
  provider: integrationProvider('provider').notNull(),
  status: integrationStatus('status').notNull().default('connected'),
  /** AES-256-GCM ile şifrelenmiş JSON (token, şifre). Asla düz metin tutulmaz. */
  encryptedCredentials: text('encrypted_credentials'),
  meta: jsonb('meta').$type<Record<string, unknown>>(),
  connectedAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('integrations_org_idx').on(t.organizationId),
  uniqueIndex('integrations_site_provider_uq').on(t.siteId, t.provider),
]);

/* ---------------------------------------------------------------- AI görünürlük */

export const visibilityPrompts = pgTable('visibility_prompts', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  prompt: text('prompt').notNull(),
  brandTerms: jsonb('brand_terms').$type<string[]>().notNull(),
  competitorTerms: jsonb('competitor_terms').$type<string[]>(),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

export const visibilityResults = pgTable('visibility_results', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  promptId: uuid('prompt_id').notNull().references(() => visibilityPrompts.id, { onDelete: 'cascade' }),
  engine: text('engine').notNull(),
  mentioned: boolean('mentioned').notNull(),
  position: integer('position'),
  sources: jsonb('sources').$type<string[]>(),
  rawExcerpt: text('raw_excerpt'),
  /** Cevapta geçen rakipler */
  competitorMentions: jsonb('competitor_mentions').$type<string[]>(),
  model: text('model'),
  checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
});

/* ---------------------------------------------------------------- Raporlar, kullanım, kayıtlar */

export const reports = pgTable('reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  /** Örnek: 2026-12 */
  period: text('period').notNull(),
  status: text('status').notNull().default('pending'),
  pdfPath: text('pdf_path'),
  pdf: bytea('pdf'),
  data: jsonb('data').$type<Record<string, unknown>>(),
  language: text('language').notNull().default('tr'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('reports_site_period_uq').on(t.siteId, t.period)]);

export const usageEvents = pgTable('usage_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  /** 'ai_tokens', 'ai_article', 'crawl_page', 'dataforseo_call' ... */
  kind: text('kind').notNull(),
  amount: real('amount').notNull().default(1),
  costCents: real('cost_cents'),
  meta: jsonb('meta').$type<Record<string, unknown>>(),
  createdAt: createdAt(),
}, (t) => [index('usage_org_kind_date_idx').on(t.organizationId, t.kind, t.createdAt)]);

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  target: text('target'),
  meta: jsonb('meta').$type<Record<string, unknown>>(),
  createdAt: createdAt(),
}, (t) => [index('audit_org_date_idx').on(t.organizationId, t.createdAt)]);

/* ---------------------------------------------------------------- Sitedeki değişiklikler (onaylı) */

export const changeStatus = pgEnum('change_status', ['proposed', 'applied', 'rejected', 'rolled_back', 'failed']);

/**
 * Kullanıcının sitesinde yapılacak / yapılan her değişiklik. Hiçbir değişiklik "proposed" durumundan
 * kullanıcı onayı olmadan "applied" olamaz. Eski değer uygulamadan hemen önce siteden okunur (geri alma için).
 */
export const siteChanges = pgTable('site_changes', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').notNull().references(() => sites.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  targetUrl: text('target_url'),
  targetLabel: text('target_label'),
  field: text('field').notNull(),
  oldValue: text('old_value'),
  newValue: text('new_value').notNull(),
  source: text('source').notNull(),
  reason: text('reason'),
  status: changeStatus('status').notNull().default('proposed'),
  error: text('error'),
  approvedBy: text('approved_by').references(() => user.id, { onDelete: 'set null' }),
  appliedAt: timestamp('applied_at', { withTimezone: true }),
  rolledBackAt: timestamp('rolled_back_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('site_changes_site_status_idx').on(t.siteId, t.status)]);

/** Düzeltme paketi çalıştırmaları (FTP ile yükleme ve geri alma için 48 saat saklanır). */
export const fixRuns = pgTable('fix_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  siteId: uuid('site_id').references(() => sites.id, { onDelete: 'cascade' }),
  /** Sadece değişen/yeni dosyalar (zip, "site/" öneki yok) */
  files: bytea('files').notNull(),
  fileList: jsonb('file_list').$type<string[]>().notNull(),
  summary: jsonb('summary').$type<Record<string, unknown>>(),
  /** Yüklemeden önce sunucudan indirilen orijinaller (zip) ve sunucuda önceden olmayan dosyalar */
  backup: bytea('backup'),
  created: jsonb('created').$type<string[]>(),
  deployedAt: timestamp('deployed_at', { withTimezone: true }),
  deployTarget: text('deploy_target'),
  rolledBackAt: timestamp('rolled_back_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (t) => [index('fix_runs_org_idx').on(t.organizationId)]);
