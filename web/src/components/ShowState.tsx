import type { ReactNode } from 'react';
import type { ApiState } from '../hooks/useApi.js';

/** Shows "Loading…" or the error, and the content once the data is here. */
export function ShowState<T>({
  state,
  children,
}: {
  state: ApiState<T>;
  children: (data: T) => ReactNode;
}) {
  if (state.status === 'loading') return <p className="note">Loading…</p>;
  if (state.status === 'error') {
    return (
      <p className="error" role="alert">
        {state.message}
      </p>
    );
  }
  return <>{children(state.data)}</>;
}
