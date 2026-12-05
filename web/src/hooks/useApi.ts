import { useEffect, useState } from 'react';

export type ApiState<T> =
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: T };

/** A fetch function; tests pass a fake one. */
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Load JSON from our API whenever `url` changes.
 * If the URL changes before the answer arrives, the old request is cancelled,
 * so a slow old answer can never replace a newer one.
 */
export function useApi<T>(url: string, fetcher: Fetcher = fetch): ApiState<T> {
  // Each answer is stored with the URL it belongs to. When the URL changes, the
  // stored answer is for the old URL, so we show "loading" without having to
  // reset any state.
  const [result, setResult] = useState<{ url: string; state: ApiState<T> } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetcher(url, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`);
        setResult({ url, state: { status: 'ok', data: body as T } });
      })
      .catch((err: Error) => {
        if (!controller.signal.aborted) {
          setResult({ url, state: { status: 'error', message: err.message } });
        }
      });
    return () => controller.abort();
  }, [url, fetcher]);

  return result?.url === url ? result.state : { status: 'loading' };
}
