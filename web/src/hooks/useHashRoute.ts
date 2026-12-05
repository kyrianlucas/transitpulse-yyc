import { useEffect, useState } from 'react';

/*
 * Which page to show, read from the part of the URL after "#":
 *
 *   #/                 -> the live map
 *   #/reliability      -> every route's reliability
 *   #/reliability/3    -> route 3's reliability
 *
 * A "hash" URL needs no server setup: the browser never sends the part after
 * "#" to the server, so every page is served by the same index.html.
 */
export type Page = { name: 'map' } | { name: 'reliability'; route: string | null };

export function parseHash(hash: string): Page {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'reliability') {
    const route = parts[1] && /^[A-Za-z0-9]{1,10}$/.test(parts[1]) ? parts[1] : null;
    return { name: 'reliability', route };
  }
  return { name: 'map' };
}

export function useHashRoute(): Page {
  const [page, setPage] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setPage(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return page;
}
