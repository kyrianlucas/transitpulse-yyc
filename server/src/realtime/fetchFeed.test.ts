import { describe, expect, it, vi } from 'vitest';
import { fetchFeed, FeedFetchError } from './fetchFeed.js';

describe('fetchFeed', () => {
  it('returns the response bytes', async () => {
    const fakeFetch = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));

    const bytes = await fetchFeed('https://example.com/vp.pb', { fetchImpl: fakeFetch });

    expect([...bytes]).toEqual([1, 2, 3]);
    expect(fakeFetch).toHaveBeenCalledOnce();
  });

  it('throws FeedFetchError with the HTTP status on a bad response', async () => {
    const fakeFetch = vi.fn(async () => new Response('busy', { status: 503 }));

    const error = await fetchFeed('https://example.com/vp.pb', { fetchImpl: fakeFetch }).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(FeedFetchError);
    expect((error as FeedFetchError).status).toBe(503);
  });

  it('wraps network errors in FeedFetchError', async () => {
    const fakeFetch = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });

    await expect(fetchFeed('https://example.com/vp.pb', { fetchImpl: fakeFetch })).rejects.toThrow(
      FeedFetchError,
    );
  });

  it('gives up when the server is too slow', async () => {
    // A fake server that never answers until the request is aborted.
    const hangingFetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );

    await expect(
      fetchFeed('https://example.com/vp.pb', { fetchImpl: hangingFetch, timeoutMs: 50 }),
    ).rejects.toThrow(/timed out/);
  });
});
