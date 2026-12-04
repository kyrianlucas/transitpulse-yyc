import { createWriteStream } from 'node:fs';
import { mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

/**
 * Download a file straight to disk (streamed, so a big zip never sits in memory).
 * We write to "<file>.part" and rename at the end, so a failed download never
 * leaves a half-written zip that looks complete.
 */
export async function downloadToFile(
  url: string,
  destination: string,
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': 'TransitPulseYYC/0.1 (open-source portfolio project)' },
    signal: AbortSignal.timeout(5 * 60_000),
  });
  if (!res.ok || !res.body) {
    throw new Error(`Download failed: ${res.status} ${res.statusText}`);
  }

  await mkdir(dirname(destination), { recursive: true });
  const partial = `${destination}.part`;
  let bytes = 0;
  const body = Readable.fromWeb(res.body as WebReadableStream<Uint8Array>);
  body.on('data', (chunk: Buffer) => (bytes += chunk.length));
  await pipeline(body, createWriteStream(partial));
  await rename(partial, destination);
  return bytes;
}
