import '../env.js';
import pg from 'pg';
import { runMigrations } from './migrate.js';

/*
 * Database tests use a real Postgres (TEST_DATABASE_URL), separate from your
 * normal one because they wipe it. Without it they are skipped, except in CI,
 * where a missing database means a broken setup.
 */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (process.env.CI && !TEST_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL must be set in CI so the database tests run');
}

/**
 * A fresh, migrated, empty schema for one test file.
 *
 * Vitest runs test files at the same time. Giving each file its own schema
 * (a separate set of tables inside the same database) stops them from wiping
 * each other's data.
 */
export async function createTestDb(schema: string): Promise<pg.Pool> {
  // Safety net: this wipes data, so refuse anything that isn't clearly a test DB.
  if (!TEST_DATABASE_URL?.includes('test')) {
    throw new Error('TEST_DATABASE_URL must point to a test database');
  }
  if (!/^[a-z_]+$/.test(schema)) throw new Error(`Bad schema name: ${schema}`);

  const admin = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await admin.connect();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema};`);
  await admin.end();

  // Every connection in this pool looks in the test schema first.
  const pool = new pg.Pool({
    connectionString: TEST_DATABASE_URL,
    options: `-c search_path=${schema}`,
  });
  await runMigrations(pool);
  return pool;
}
