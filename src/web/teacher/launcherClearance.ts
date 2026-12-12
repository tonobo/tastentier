// Where the mascot button of the floating chat may sit: never on an on-screen keyboard (or anything else marked
// `data-launcher-avoid`). Pure geometry; ChatPanel.tsx measures the page and applies the result.

/** room kept between the mascot button and what it must not cover, and the highest it may climb (below the top bar) */
const CLEAR_GAP = 8;
const CLEAR_MIN_TOP = 56;

export interface Box { left: number; right: number; top: number; bottom: number }

/**
 * How far the mascot button has to move up from its corner (`base`) so that it covers none of the `obstacles`
 * (viewport boxes): it sits on top of the highest one in its way. `fits` is false when that would push it off the top.
 */
export function launcherLift(base: Box, obstacles: Box[], minTop = CLEAR_MIN_TOP, gap = CLEAR_GAP): { lift: number; fits: boolean } {
  let lift = 0;
  for (let i = 0; i < 6; i++) {
    const top = base.top - lift - gap;
    const bottom = base.bottom - lift + gap;
    const hit = obstacles.filter((r) => r.left < base.right + gap && r.right > base.left - gap && r.top < bottom && r.bottom > top);
    if (!hit.length) break;
    lift = Math.max(lift, base.bottom - (Math.min(...hit.map((r) => r.top)) - gap));
  }
  return { lift: Math.max(0, Math.round(lift)), fits: lift === 0 || base.top - lift >= minTop };
}
