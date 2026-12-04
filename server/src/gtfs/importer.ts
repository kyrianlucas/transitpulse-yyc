import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parse } from 'csv-parse';
import type pg from 'pg';
import { from as copyFrom } from 'pg-copy-streams';
import yauzl from 'yauzl';
import { OPTIONAL_FILES, TABLE_SPECS, toCopyLine, type CsvRow, type TableSpec } from './tables.js';

/**
 * Load a GTFS zip into Postgres.
 *
 * - Streaming: we never hold a whole file in memory. Rows flow
 *   zip -> unzip -> CSV parser -> our mapper -> Postgres, a few KB at a time.
 * - COPY: Postgres' bulk-load command. Loading 2.5 million stop times with
 *   COPY takes seconds; with one INSERT per row it would take many minutes.
 * - One transaction: we empty the tables and reload them inside BEGIN/COMMIT.
 *   Until COMMIT, everyone else keeps seeing the old timetable, and if anything
 *   fails we ROLLBACK and the old timetable is untouched.
 */

export type RowCounts = Record<string, number>;

export interface ImportResult {
  counts: RowCounts;
  durationMs: number;
}

/* ---------- small promise wrappers around the callback-based yauzl library ---------- */

function openZip(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) =>
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (err, zip) =>
      err || !zip ? reject(err ?? new Error('Could not open zip')) : resolve(zip),
    ),
  );
}

function listEntries(zip: yauzl.ZipFile): Promise<Map<string, yauzl.Entry>> {
  return new Promise((resolve, reject) => {
    const entries = new Map<string, yauzl.Entry>();
    zip.on('entry', (entry: yauzl.Entry) => {
      // Some feeds put files inside a folder; we only care about the file name.
      entries.set(entry.fileName.split('/').pop() ?? entry.fileName, entry);
      zip.readEntry();
    });
    zip.on('end', () => resolve(entries));
    zip.on('error', reject);
    zip.readEntry();
  });
}

function openEntry(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
  return new Promise((resolve, reject) =>
    zip.openReadStream(entry, (err, stream) =>
      err || !stream ? reject(err ?? new Error('Could not read zip entry')) : resolve(stream),
    ),
  );
}

/* ---------- loading one table ---------- */

async function copyTable(
  client: pg.PoolClient,
  spec: TableSpec,
  source: Readable,
): Promise<number> {
  let count = 0;
  let line = 1; // header is line 1

  /*
   * Batching matters a lot here. Each chunk we pass on becomes one network
   * message to Postgres. One message per row meant 2.5 million round trips
   * through Docker's network layer: over 10 minutes. Gathering rows into
   * ~64 KB chunks sends a few thousand messages instead.
   */
  const BATCH_BYTES = 64 * 1024;
  let batch: string[] = [];
  let batchSize = 0;

  const toCopy = new Transform({
    writableObjectMode: true, // in: one parsed CSV row (an object) at a time
    transform(row: CsvRow, _encoding, callback) {
      line++;
      let values;
      try {
        values = spec.map(row);
      } catch (err) {
        return callback(new Error(`${spec.file} line ${line}: ${(err as Error).message}`));
      }
      if (values) {
        count++;
        const text = toCopyLine(values);
        batch.push(text);
        batchSize += text.length;
      }
      if (batchSize >= BATCH_BYTES) {
        const chunk = batch.join('');
        batch = [];
        batchSize = 0;
        return callback(null, chunk);
      }
      callback();
    },
    flush(callback) {
      // Send whatever is left over at the end of the file.
      callback(null, batch.length ? batch.join('') : undefined);
    },
  });

  const copy = client.query(copyFrom(`COPY ${spec.table} (${spec.columns.join(', ')}) FROM STDIN`));

  await pipeline(
    source,
    parse({ columns: true, bom: true, skip_empty_lines: true, relax_column_count: true }),
    toCopy,
    copy,
  );
  return count;
}

/* ---------- the whole import ---------- */

export async function importGtfsZip(
  pool: pg.Pool,
  zipPath: string,
  options: { source?: string; log?: (message: string) => void } = {},
): Promise<ImportResult> {
  const log = options.log ?? (() => {});
  const started = Date.now();
  const zip = await openZip(zipPath);
  const client = await pool.connect();
  const counts: RowCounts = {};

  try {
    const entries = await listEntries(zip);
    for (const spec of TABLE_SPECS) {
      if (!entries.has(spec.file) && !OPTIONAL_FILES.has(spec.file)) {
        throw new Error(`GTFS zip is missing required file ${spec.file}`);
      }
    }

    await client.query('BEGIN');
    await client.query(
      `TRUNCATE ${[...TABLE_SPECS.map((s) => s.table), 'gtfs_trip_spans'].join(', ')}`,
    );

    for (const spec of TABLE_SPECS) {
      const entry = entries.get(spec.file);
      if (!entry) continue;
      const tableStart = Date.now();
      counts[spec.table] = await copyTable(client, spec, await openEntry(zip, entry));
      log(
        `${spec.file}: ${counts[spec.table]!.toLocaleString()} rows in ${Date.now() - tableStart} ms`,
      );
    }

    // Pre-compute each trip's first and last time (see the migration for why).
    const spans = await client.query(`
      INSERT INTO gtfs_trip_spans (trip_id, start_secs, end_secs, stop_count)
      SELECT trip_id, min(departure_secs), max(arrival_secs), count(*)
      FROM gtfs_stop_times
      GROUP BY trip_id`);
    counts.gtfs_trip_spans = spans.rowCount ?? 0;

    const durationMs = Date.now() - started;
    await client.query(
      `INSERT INTO gtfs_imports (source, feed_start_date, feed_end_date, row_counts, duration_ms)
       SELECT $1,
              (SELECT min(start_date) FROM gtfs_calendar),
              (SELECT max(end_date) FROM gtfs_calendar),
              $2, $3`,
      [options.source ?? zipPath, JSON.stringify(counts), durationMs],
    );

    await client.query('COMMIT');
    return { counts, durationMs };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    zip.close();
  }
}
