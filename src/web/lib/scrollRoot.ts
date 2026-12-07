// On phones (styles.css, max-width 720px) the page itself does not scroll: <main> is the scroll
// container between the top bar and the bottom tab bar, so the tab bar never lags behind while
// Android Chrome collapses its address bar. Everything that scrolls programmatically goes through here.

/** The element that scrolls the page content: <main> on phones, the document elsewhere. */
export function scrollRoot(): HTMLElement {
  const main = document.querySelector('main');
  if (main && getComputedStyle(main).overflowY === 'auto') return main;
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** Bottom edge (viewport px) of the visible scrolling area. */
export function visibleBottom(root: HTMLElement = scrollRoot()): number {
  return root === document.scrollingElement || root === document.documentElement ? window.innerHeight : root.getBoundingClientRect().bottom;
}
