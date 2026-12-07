// Practice time beyond the runs themselves: reading a lesson, thinking between two attempts, choosing a loop.
//
// The server adds the duration of every attempt and drill to the day. This module measures the active time on
// lesson, trainer and practice pages and reports only what those durations did not already cover, so nothing
// is counted twice. "Active" = tab visible and some input (pointer, key, MIDI) within the last minute.

import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api';
import { bus } from '../midi/bus';

const TRACKED = /^\/(lernpfad\/.+|trainer\/.+|ueben\/.+)/;
const IDLE_MS = 60_000;
const TICK_MS = 5_000;
// Longer than a run or a drill round: those report their own duration first (consumeReported), the rest is flushed
// when the page is left, the tab is hidden, or after this long.
const FLUSH_MS = 300_000;

let pendingMs = 0;
let lastInput = 0;

/** An attempt or drill is about to report this much time itself: take it out of the pending active time. */
export function consumeReported(durationMs: number): void {
  pendingMs = Math.max(0, pendingMs - Math.max(0, durationMs));
}

function flush(): void {
  const seconds = Math.floor(pendingMs / 1000);
  if (seconds < 5) return;
  pendingMs -= seconds * 1000;
  void api.practiceTime(Math.min(300, seconds)).catch(() => {});
}

/** Mount once inside the router. */
export function useActiveTime(): void {
  const { pathname } = useLocation();
  const tracked = TRACKED.test(pathname);
  useEffect(() => {
    if (!tracked) return;
    lastInput = performance.now();
    const onInput = () => (lastInput = performance.now());
    const offBus = bus.subscribe(onInput);
    window.addEventListener('pointerdown', onInput);
    window.addEventListener('keydown', onInput);
    // capture: also scrolls of <main>, the scroll container on phones
    document.addEventListener('scroll', onInput, { passive: true, capture: true });
    let last = performance.now();
    let sinceFlush = 0;
    const tick = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(now - last, 2 * TICK_MS);
      last = now;
      if (document.visibilityState === 'visible' && now - lastInput < IDLE_MS) pendingMs += dt;
      sinceFlush += dt;
      if (sinceFlush >= FLUSH_MS) {
        sinceFlush = 0;
        flush();
      }
    }, TICK_MS);
    const onHide = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', onHide);
      offBus();
      window.removeEventListener('pointerdown', onInput);
      window.removeEventListener('keydown', onInput);
      document.removeEventListener('scroll', onInput, { capture: true });
      flush();
    };
  }, [tracked, pathname]);
}
