// document.title per page: tabs, the history and screen readers tell the pages apart. The shell names every route
// (RouteTitle in App.tsx); a page with something more specific (a piece, a lesson) names itself with
// useDocumentTitle, and the shell leaves that page's title alone.

import { useEffect } from 'react';

const BRAND = 'Tastentier';

/** pathname of the page that has named itself (the shell does not overwrite it) */
let ownTitleFor: string | null = null;

export const titleText = (page: string | null | undefined) => (page ? `${page} – ${BRAND}` : BRAND);

/** The shell's title for a route: skipped while the open page has named itself. */
export function useRouteTitle(pathname: string, page: string | null) {
  useEffect(() => {
    if (ownTitleFor === pathname) return;
    document.title = titleText(page);
  }, [pathname, page]);
}

/** A page names itself (e.g. the piece being practised). Runs before the shell's effect (children first). */
export function useDocumentTitle(page: string | null | undefined) {
  useEffect(() => {
    if (!page) return;
    const path = window.location.pathname;
    ownTitleFor = path;
    document.title = titleText(page);
    return () => {
      if (ownTitleFor === path) ownTitleFor = null;
    };
  }, [page]);
}
