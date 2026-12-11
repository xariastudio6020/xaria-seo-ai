import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

declare global {
  // Geliştirmede sıcak yeniden yüklemede bağlantı havuzunu tekrar kullan.
  // eslint-disable-next-line no-var
  var __xariaSql: ReturnType<typeof postgres> | undefined;
}

function createSql() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL eksik');
  return postgres(url, { max: 10 });
}

const sql = globalThis.__xariaSql ?? createSql();
if (process.env.NODE_ENV !== 'production') globalThis.__xariaSql = sql;

export const db = drizzle(sql, { schema });
export type DB = typeof db;
export { sql };
