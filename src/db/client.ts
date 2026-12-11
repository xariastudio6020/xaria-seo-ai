import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type DB = PostgresJsDatabase<typeof schema>;

declare global {
  // Geliştirmede sıcak yeniden yüklemede bağlantıyı tekrar kullan.
  // eslint-disable-next-line no-var
  var __xariaDb: DB | undefined;
}

let instance: DB | undefined = globalThis.__xariaDb;

/** Bağlantı ilk sorguda kurulur. Böylece derleme (build) sırasında veritabanı gerekmez. */
function getDb(): DB {
  if (!instance) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL eksik');
    instance = drizzle(postgres(url, { max: 10 }), { schema });
    if (process.env.NODE_ENV !== 'production') globalThis.__xariaDb = instance;
  }
  return instance;
}

export const db: DB = new Proxy({} as DB, {
  get(_target, prop) {
    const real = getDb();
    const value = Reflect.get(real, prop, real);
    return typeof value === 'function' ? value.bind(real) : value;
  },
});
