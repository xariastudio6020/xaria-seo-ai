import 'server-only';
import { z } from 'zod';

const schema = z.object({
  APP_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL eksik'),
  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET en az 32 karakter olmalı'),
  ENCRYPTION_KEY: z.string().min(32, 'ENCRYPTION_KEY en az 32 karakter olmalı'),
  ALLOW_SIGNUP: z.enum(['true', 'false']).default('false'),
  DEFAULT_LOCALE: z.enum(['de', 'tr', 'en']).default('tr'),
});

let cached: z.infer<typeof schema> | null = null;

/** Sunucu ortam değişkenleri. Sadece sunucuda okunur, tarayıcıya hiçbir zaman gönderilmez. */
export function env() {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      throw new Error(`Ortam değişkenleri hatalı: ${msg}`);
    }
    cached = parsed.data;
  }
  return cached;
}

/**
 * Harici servislerin yapılandırılıp yapılandırılmadığı. Sadece true/false döner;
 * anahtarların kendisi asla dışarı verilmez.
 */
export function providerStatus() {
  const has = (k: string) => Boolean(process.env[k] && process.env[k]!.trim().length > 0);
  return {
    pagespeed: has('PAGESPEED_API_KEY'),
    ai: has('ANTHROPIC_API_KEY') || has('OPENAI_API_KEY'),
    dataforseo: has('DATAFORSEO_LOGIN') && has('DATAFORSEO_PASSWORD'),
    google: has('GOOGLE_CLIENT_ID') && has('GOOGLE_CLIENT_SECRET'),
    stripe: has('STRIPE_SECRET_KEY') && has('STRIPE_WEBHOOK_SECRET') && has('STRIPE_PRICE_BASIC') && has('STRIPE_PRICE_PRO') && has('STRIPE_PRICE_BUSINESS'),
    visibility: has('ANTHROPIC_API_KEY') || (has('OPENAI_API_KEY') && has('OPENAI_MODEL')) || (has('GEMINI_API_KEY') && has('GEMINI_MODEL')) || has('PERPLEXITY_API_KEY'),
  };
}

/** Sadece testler için: ortam değişkenlerini yeniden okut. */
export function resetEnvCacheForTests() {
  cached = null;
}
