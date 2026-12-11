/**
 * Veritabanı tablolarını oluşturur/günceller ve başlangıç paketlerini ekler.
 * Kullanım: npm run db:migrate   (DATABASE_URL gerekli)
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { seedPlans } from '../src/db/seed';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL eksik');
  const sql = postgres(url, { max: 1 });
  const db = drizzle(sql);
  await migrate(db, { migrationsFolder: './drizzle' });
  await seedPlans(db);
  await sql.end();
  console.log('Veritabanı hazır.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
