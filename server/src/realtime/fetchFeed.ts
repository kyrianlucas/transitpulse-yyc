export class FeedFetchError extends Error {
  override name = 'FeedFetchError';
  constructor(
    message: string,
    /** HTTP status, when the server answered at all. */
    readonly status?: number,
  ) {
    super(message);
  }
}

export interface FetchFeedOptions {
  /** Injected in tests so we never hit the real network. */
  fetchImpl?: typeof fetch;
  /** Give up on a slow download after this long. */
  timeoutMs?: number;
  /** Lets the poller cancel a download when it is stopped. */
  signal?: AbortSignal;
}

/** Download one feed and return its raw bytes. */
export async function fetchFeed(url: string, options: FetchFeedOptions = {}): Promise<Uint8Array> {
  const { fetchImpl = fetch, timeoutMs = 20_000, signal } = options;
  const timeout = AbortSignal.timeout(timeoutMs);

  let res: Response;
  try {
    res = await fetchImpl(url, {
      // Abort on whichever comes first: the timeout or the caller's signal.
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { 'User-Agent': 'TransitPulseYYC/0.1 (open-source portfolio project)' },
      redirect: 'follow',
    });
  } catch (err) {
    const reason = timeout.aborted ? `timed out after ${timeoutMs} ms` : (err as Error).message;
    throw new FeedFetchError(`Request failed: ${reason}`);
  }

  if (!res.ok) {
    throw new FeedFetchError(`Server answered ${res.status} ${res.statusText}`, res.status);
  }
  return new Uint8Array(await res.arrayBuffer());
}
