// Practice focus helpers for the music stand (tablet first, harmless elsewhere):
//   - useFocusMode(): a distraction-free view (CSS class on <html>) that also asks for real
//     fullscreen via the Fullscreen API where available. Without it (e.g. iPhone Safari) the
//     CSS-only focus view still works.
//   - useWakeLock(): keeps the screen on while practising (Screen Wake Lock API), re-acquires it
//     after the tab becomes visible again and lets the screen sleep after a long idle period.
// Both degrade silently when an API is missing or the browser refuses.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { bus } from './midi/bus';
import { scrollRoot, visibleBottom } from './lib/scrollRoot';

export const FOCUS_CLASS = 'practice-focus';

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

function fullscreenElement(): Element | null {
  const d = document as FsDoc;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

export function fullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as FsEl;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen) && (document.fullscreenEnabled ?? true) !== false;
}

async function requestFullscreen(): Promise<boolean> {
  const el = document.documentElement as FsEl;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    else return false;
    return true;
  } catch {
    return false;
  }
}

async function exitFullscreen(): Promise<void> {
  const d = document as FsDoc;
  if (!fullscreenElement()) return;
  try {
    if (d.exitFullscreen) await d.exitFullscreen();
    else await d.webkitExitFullscreen?.();
  } catch {
    /* already left */
  }
}

/** Layout changed without a window resize (class toggle): let size-dependent views re-measure. */
function announceLayout(): void {
  window.dispatchEvent(new Event('resize'));
}

export interface FocusMode {
  active: boolean;
  /** true while the browser is really in fullscreen */
  fullscreen: boolean;
  enter: () => void;
  exit: () => void;
  toggle: () => void;
}

/** Focus mode for the practice page. Leaves fullscreen and the class behind when unmounted. */
export function useFocusMode(): FocusMode {
  const [active, setActive] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const activeRef = useRef(false);
  const ownFs = useRef(false);

  const apply = useCallback((on: boolean) => {
    activeRef.current = on;
    setActive(on);
    document.documentElement.classList.toggle(FOCUS_CLASS, on);
  }, []);

  // after React has applied the page's own focus class
  useEffect(() => {
    const id = requestAnimationFrame(announceLayout);
    return () => cancelAnimationFrame(id);
  }, [active]);

  const enter = useCallback(() => {
    if (activeRef.current) return;
    apply(true);
    if (fullscreenSupported() && !fullscreenElement()) {
      // must run inside the click handler (user activation)
      void requestFullscreen().then((ok) => {
        ownFs.current = ok;
        setFullscreen(ok && !!fullscreenElement());
      });
    }
  }, [apply]);

  const exit = useCallback(() => {
    if (!activeRef.current) return;
    apply(false);
    if (ownFs.current) {
      ownFs.current = false;
      void exitFullscreen();
    }
    setFullscreen(false);
  }, [apply]);

  useEffect(() => {
    // leaving fullscreen with the system gesture / Esc also leaves the focus view
    const onChange = () => {
      const fs = !!fullscreenElement();
      setFullscreen(fs);
      if (!fs && ownFs.current) {
        ownFs.current = false;
        apply(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeRef.current && !fullscreenElement()) exit();
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
      window.removeEventListener('keydown', onKey);
      document.documentElement.classList.remove(FOCUS_CLASS);
      if (ownFs.current) void exitFullscreen();
    };
  }, [apply, exit]);

  const toggle = useCallback(() => (activeRef.current ? exit() : enter()), [enter, exit]);
  return { active, fullscreen, enter, exit, toggle };
}

export type WakeLockState = 'unsupported' | 'off' | 'on';

/**
 * Keep the screen awake while `enabled` (e.g. while the practice page is open). After `idleMs`
 * without any note, touch or key the lock is released; the next input takes it again.
 */
export function useWakeLock(enabled: boolean, idleMs = 10 * 60_000): WakeLockState {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const [state, setState] = useState<WakeLockState>(supported ? 'off' : 'unsupported');

  useEffect(() => {
    if (!supported || !enabled) return;
    let sentinel: WakeLockSentinel | null = null;
    let pending = false;
    let alive = true;
    let idle = false;
    let timer = 0;

    const acquire = async () => {
      if (sentinel || pending || idle || document.visibilityState !== 'visible') return;
      pending = true;
      try {
        const s = await navigator.wakeLock.request('screen');
        if (!alive) {
          void s.release();
          return;
        }
        sentinel = s;
        setState('on');
        s.addEventListener('release', () => {
          if (sentinel === s) sentinel = null;
          if (alive) setState('off');
        });
      } catch {
        if (alive) setState('off'); // e.g. battery saver or no user activation yet
      } finally {
        pending = false;
      }
    };
    const release = () => {
      const s = sentinel;
      sentinel = null;
      if (s) void s.release().catch(() => {});
    };
    const activity = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        idle = true;
        release();
      }, idleMs);
      if (idle) idle = false;
      void acquire();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void acquire();
    };

    activity();
    const off = bus.subscribe(activity);
    window.addEventListener('pointerdown', activity, { passive: true });
    window.addEventListener('keydown', activity);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      off();
      window.removeEventListener('pointerdown', activity);
      window.removeEventListener('keydown', activity);
      document.removeEventListener('visibilitychange', onVisible);
      release();
      setState('off');
    };
  }, [supported, enabled, idleMs]);

  return state;
}

/**
 * Scroll as little as possible so that `primary` is fully visible and, if it still fits, the
 * top of `context` too (e.g. a fresh result plus the start button above it). Elements that are
 * sticky are visible anyway and ignored. Honors scroll-margin-top (sticky top bar).
 */
export function revealTogether(primary: HTMLElement | null, context?: HTMLElement | null): void {
  if (!primary) return;
  const css = getComputedStyle(primary);
  const margin = parseFloat(css.scrollMarginTop) || 0;
  // scroll-margin-bottom: room taken by fixed bars at the bottom (phone dock, tab bar)
  const marginBottom = Math.max(12, parseFloat(css.scrollMarginBottom) || 0);
  const r = primary.getBoundingClientRect();
  const root = scrollRoot();
  const lo = r.bottom - visibleBottom(root) + marginBottom; // scroll at least this far to show the bottom
  const hi = r.top - margin; // scrolling further would hide the top
  let want = Math.min(0, hi);
  const pos = context ? getComputedStyle(context).position : '';
  if (context && pos !== 'sticky' && pos !== 'fixed') want = Math.min(want, context.getBoundingClientRect().top - margin);
  const dy = lo > hi ? hi : Math.max(lo, Math.min(want, hi));
  if (Math.abs(dy) > 1) root.scrollBy({ top: dy, behavior: 'smooth' });
}

// ------------------------------------------------------------ phones (styles-phone.css)

/** Phone portrait or landscape, as in styles-phone.css. */
export const PHONE_QUERY = '(max-width: 720px), (orientation: landscape) and (max-height: 500px)';
/** Phone landscape: little height, the score should fill it. */
export const SHORT_LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 500px)';

/**
 * Marks <html data-practice-run> while a run (or a drill round) is on, so that small screens can
 * hide the app chrome and give the music the space.
 */
export function usePracticeRun(running: boolean): void {
  useEffect(() => {
    const el = document.documentElement;
    if (running) el.setAttribute('data-practice-run', '');
    else el.removeAttribute('data-practice-run');
    // size-dependent views (score scale, keyboard) re-measure after the chrome changed
    const id = requestAnimationFrame(announceLayout);
    return () => {
      cancelAnimationFrame(id);
      el.removeAttribute('data-practice-run');
    };
  }, [running]);
}

function subscribeViewport(fn: () => void) {
  window.addEventListener('resize', fn);
  return () => window.removeEventListener('resize', fn);
}

/** Whether a media query matches, updated on resize and rotation. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(subscribeViewport, () => window.matchMedia(query).matches, () => false);
}

/** Viewport height in px, updated on resize and rotation. */
export function useViewportHeight(): number {
  return useSyncExternalStore(subscribeViewport, () => window.innerHeight, () => 800);
}

/** Rendered height of the element matching `selector` inside `root` (0 when hidden or missing). */
export function useElementHeight(root: RefObject<HTMLElement | null>, selector: string): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = root.current?.querySelector<HTMLElement>(selector);
    if (!el) return;
    const ro = new ResizeObserver(() => setH(Math.round(el.getBoundingClientRect().height)));
    ro.observe(el);
    setH(Math.round(el.getBoundingClientRect().height));
    return () => ro.disconnect();
  }, [root, selector]);
  return h;
}

/**
 * Height of an element that comes and goes with the page's state (px, 0 while absent): looked up again whenever
 * `key` changes, then followed with a ResizeObserver.
 */
export function useLiveElementHeight(root: RefObject<HTMLElement | null>, selector: string | null, key: string): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = selector ? root.current?.querySelector<HTMLElement>(selector) : null;
    if (!el) {
      setH(0);
      return;
    }
    const measure = () => setH(Math.round(el.getBoundingClientRect().height));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [root, selector, key]);
  return h;
}
