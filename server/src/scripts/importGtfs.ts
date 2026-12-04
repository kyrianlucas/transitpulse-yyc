import '../env.js';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadConfig } from '../config.js';
import { runMigrations } from '../db/migrate.js';
import { downloadToFile } from '../gtfs/download.js';
import { importGtfsZip } from '../gtfs/importer.js';

/**
 * Usage:
 *   npm run gtfs:import                    download the latest timetable, then import it
 *   npm run gtfs:import -- path/to/gtfs.zip   import a zip you already have
 *
 * Calgary Transit publishes a new timetable a few times a year, so this is run
 * by hand (or on a schedule), not every 30 seconds like the live feeds.
 */
const config = loadConfig();
const pool = new pg.Pool({ connectionString: config.DATABASE_URL });
const DEFAULT_ZIP = fileURLToPath(new URL('../../../data/gtfs.zip', import.meta.url));

try {
  await runMigrations(pool, undefined, console.log);

  let zipPath = process.argv[2];
  let source = zipPath;
  if (!zipPath) {
    zipPath = DEFAULT_ZIP;
    source = config.GTFS_STATIC_URL;
    console.log(`Downloading ${config.GTFS_STATIC_URL} ...`);
    const bytes = await downloadToFile(config.GTFS_STATIC_URL, zipPath);
    console.log(`Saved ${(bytes / 1024 / 1024).toFixed(1)} MB to ${zipPath}`);
  }

  console.log('Importing (this takes about a minute) ...');
  const { counts, durationMs } = await importGtfsZip(pool, zipPath, { source, log: console.log });
  console.log(`\nImported in ${(durationMs / 1000).toFixed(1)} s:`);
  console.table(counts);
} catch (err) {
  console.error(`\nImport failed: ${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
