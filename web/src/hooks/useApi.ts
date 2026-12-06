import { useEffect, useState } from 'react';

export type ApiState<T> =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: T };

/** A fetch function; tests pass a fake one. */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Load JSON from our API whenever `url` changes, and again every `refreshMs`
 * if given (for live data). If the URL changes before the answer arrives, the
 * old request is cancelled, so a slow old answer can never replace a newer one.
 * A failed refresh keeps showing the last good data instead of an error.
 */
export function useApi<T>(
  url: string,
  fetcher: Fetcher = fetch,
  options: { refreshMs?: number } = {},
): ApiState<T> {
  const { refreshMs } = options;
  // Each answer is stored with the URL it belongs to. When the URL changes, the
  // stored answer is for the old URL, so we show "loading" without having to
  // reset any state.
  const [result, setResult] = useState<{ url: string; state: ApiState<T> } | null>(null);

  useEffect(() => {
    let controller = new AbortController();

    const load = () => {
      controller.abort(); // a refresh replaces a request that is still running
      controller = new AbortController();
      const { signal } = controller;
      fetcher(url, { signal })
        .then(async (res) => {
          const body = await res.json();
          if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
          setResult({ url, state: { status: 'ok', data: body as T } });
        })
        .catch((err: Error) => {
          if (signal.aborted) return;
          setResult((prev) =>
            prev?.url === url && prev.state.status === 'ok'
              ? prev
              : { url, state: { status: 'error', message: err.message } },
          );
        });
    };

    load();
    const timer = refreshMs ? setInterval(load, refreshMs) : undefined;
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [url, fetcher, refreshMs]);

  return result?.url === url ? result.state : { status: 'loading' };
}
