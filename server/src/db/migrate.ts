import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';

/**
 * A tiny migration runner.
 *
 * A "migration" is a numbered .sql file that changes the database structure
 * (001_..., 002_..., ...). We record each file we have run in a table called
 * schema_migrations, so every file runs exactly once on every database:
 * your laptop, CI and production all end up with the same tables.
 */

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));

// Any fixed number works; it just has to be the same in every process.
const LOCK_ID = 727_001;

export async function runMigrations(
  pool: pg.Pool,
  dir: string = MIGRATIONS_DIR,
  log: (message: string) => void = () => {},
): Promise<string[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const client = await pool.connect();
  const applied: string[] = [];

  try {
    // If two processes start at once, the second waits here instead of running
    // the same migration twice.
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name        text PRIMARY KEY,
        applied_at  timestamptz NOT NULL DEFAULT now()
      )`);

    const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((r) => r.name));

    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(`${dir}/${file}`, 'utf8');
      // Each migration is all-or-nothing: if any statement fails, none of it sticks.
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        // `cause` keeps the original Postgres error (with its full details) attached.
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`, { cause: err });
      }
      log(`Applied migration ${file}`);
      applied.push(file);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    client.release();
  }
  return applied;
}
