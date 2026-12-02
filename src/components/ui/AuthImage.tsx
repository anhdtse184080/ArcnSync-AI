import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { fetchBlobUrl, revokeBlobUrl } from '@/services/authService';

/**
 * fetchBlobUrl caches one blob URL per path for the whole app, so the same image shown twice
 * (e.g. the desktop table and the mobile list) shares it. Count the users of each path and free
 * the URL only when the last one unmounts or moves to another path.
 */
const users = new Map<string, number>();
function hold(path: string) { users.set(path, (users.get(path) ?? 0) + 1); }
function release(path: string) {
  const left = (users.get(path) ?? 1) - 1;
  if (left > 0) { users.set(path, left); return; }
  users.delete(path);
  revokeBlobUrl(path);
}

/**
 * Image served by the API behind the Bearer token (e.g. `/products/:id/thumbnail`).
 * A plain <img src> would answer 401, so the file is downloaded with the token as a blob URL.
 * Shows `fallback` while there is no path, while loading, and when the download fails.
 */
export function AuthImage({ path, className = '', alt = '', fallback = null }: {
  path: string | null | undefined;
  className?: string;
  alt?: string;
  fallback?: ReactNode;
}) {
  const [loaded, setLoaded] = useState<{ path: string; src: string } | null>(null);

  useEffect(() => {
    if (!path) return;
    let alive = true;
    hold(path);
    fetchBlobUrl(path).then((src) => { if (alive) setLoaded({ path, src }); }, () => undefined);
    return () => { alive = false; release(path); };
  }, [path]);

  // A URL loaded for an earlier path is not shown for the new one.
  const src = loaded && loaded.path === path ? loaded.src : null;
  // A file that downloads but is not a readable image also falls back.
  return src ? <img src={src} alt={alt} className={className} onError={() => setLoaded(null)} /> : <>{fallback}</>;
}
