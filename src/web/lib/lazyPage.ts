// Route-level code splitting: the heavier pages that are not on the daily path (trainers, teacher, progress,
// settings, galleries) load as their own chunks on first visit, so the first load of the app is smaller.
//
// After a deploy the old chunks are gone from the server while a tab may still run the old bundle: a failed chunk
// load reloads the page once (the new index.html then names the new chunks) instead of showing an error.

import { lazy, type ComponentType } from 'react';

const RELOADED_KEY = 'tastentier.chunkReload';

function reloadOnce(err: unknown): never {
  let again = false;
  try {
    again = sessionStorage.getItem(RELOADED_KEY) === location.pathname;
    if (!again) sessionStorage.setItem(RELOADED_KEY, location.pathname);
  } catch {
    again = true;
  }
  if (!again) location.reload();
  throw err;
}

/** A page component loaded on demand: `lazyPage(() => import('./pages/X'), 'XPage')`. */
export function lazyPage<M extends Record<string, unknown>, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazy(async () => {
    try {
      const m = await load();
      try {
        sessionStorage.removeItem(RELOADED_KEY);
      } catch {
        /* private mode */
      }
      return { default: m[name] as ComponentType };
    } catch (err) {
      return reloadOnce(err);
    }
  });
}
