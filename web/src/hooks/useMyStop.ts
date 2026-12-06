import { useCallback, useState } from 'react';

export interface SavedStop {
  stopId: string;
  name: string;
}

const KEY = 'transitpulse.myStop';

function read(): SavedStop | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return value && typeof value.stopId === 'string' && typeof value.name === 'string'
      ? { stopId: value.stopId, name: value.name }
      : null;
  } catch {
    // Storage blocked (private browsing) or garbled: just behave as "no saved stop".
    return null;
  }
}

/**
 * Remember "my stop" in the browser (localStorage), so it's there next visit.
 * It never leaves this device: no account, nothing sent to the server.
 */
export function useMyStop() {
  const [saved, setSaved] = useState<SavedStop | null>(read);

  const save = useCallback((stop: SavedStop | null) => {
    try {
      if (stop) localStorage.setItem(KEY, JSON.stringify(stop));
      else localStorage.removeItem(KEY);
    } catch {
      // Can't store it; still remember it for this visit.
    }
    setSaved(stop);
  }, []);

  return [saved, save] as const;
}
