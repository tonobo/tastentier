// Turns score notes into a timed list of key presses and releases. Used for demo playback,
// replay, the MIDI keyboard emulator and tests.

import type { RawEvent } from './midi.js';
import type { ExpectedNote } from './score.js';

export interface PerfAction {
  /** ms relative to the origin beat */
  t: number;
  kind: 'on' | 'off';
  pitch: number;
  vel: number;
}

export interface PerformOptions {
  /** quarter note length in ms */
  beatMs: number;
  /** beat that maps to t = 0 */
  originBeat?: number;
  /** held fraction of the written duration (default 0.9) */
  articulation?: number;
  velocity?: (n: ExpectedNote, i: number) => number;
  /** timing error per note in ms (+ = late) */
  offsetMs?: (n: ExpectedNote, i: number) => number;
  /** leave a note out */
  skip?: (n: ExpectedNote, i: number) => boolean;
  /** play a different key instead */
  replacePitch?: (n: ExpectedNote, i: number) => number | undefined;
}

export function performNotes(notes: ExpectedNote[], opts: PerformOptions): PerfAction[] {
  const origin = opts.originBeat ?? 0;
  const art = opts.articulation ?? 0.9;
  const actions: PerfAction[] = [];
  notes.forEach((n, i) => {
    if (opts.skip?.(n, i)) return;
    const pitch = opts.replacePitch?.(n, i) ?? n.pitch;
    const on = (n.start - origin) * opts.beatMs + (opts.offsetMs?.(n, i) ?? 0);
    const len = Math.max(30, n.dur * opts.beatMs * (n.art === 'staccato' ? Math.min(art, 0.45) : art));
    const vel = Math.max(1, Math.min(127, Math.round(opts.velocity?.(n, i) ?? 72)));
    actions.push({ t: on, kind: 'on', pitch, vel }, { t: on + len, kind: 'off', pitch, vel: 0 });
  });
  // releases before presses at the same instant, so repeated notes re-trigger cleanly
  actions.sort((a, b) => a.t - b.t || (a.kind === b.kind ? 0 : a.kind === 'off' ? -1 : 1));
  return actions;
}

export function actionsToRaw(actions: PerfAction[]): RawEvent[] {
  return actions.map((a) => [Math.round(a.t * 10) / 10, a.kind === 'on' ? 1 : 0, a.pitch, a.vel] as RawEvent);
}
