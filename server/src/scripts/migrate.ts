import '../env.js';
import pg from 'pg';
import { loadConfig } from '../config.js';
import { runMigrations } from '../db/migrate.js';

// Usage: npm run db:migrate
const config = loadConfig();
const pool = new pg.Pool({ connectionString: config.DATABASE_URL });

try {
  const applied = await runMigrations(pool, undefined, console.log);
  console.log(
    applied.length ? `Done: ${applied.length} migration(s) applied.` : 'Database is up to date.',
  );
} finally {
  await pool.end();
}
