// Piano navigation, what the pages tell it: their main action, D, E and "back" (usePianoActions), when the leader
// must stay out of the way (usePianoNavLock: a run, the range learning in Settings) and how such a run is aborted
// from the keys, the notes of the music in use (usePianoRange: a piece down in the bass moves the leader to the top
// keys; a piece that uses the leader keys cannot be aborted by them) and "any key = next" in the trainers.

import { useEffect, useRef } from 'react';
import { bus } from '../midi/bus';

export interface PianoAction {
  label: string;
  run: () => void;
}

export interface PianoActions {
  /** the page's primary button (C); null = the page has none right now */
  main?: PianoAction | null;
  /** A; leave out for the default (one step back in the history, or the start page) */
  back?: PianoAction | null;
  /** D and E: a second and third action (Practice: "Show me" and learn ⇄ play); null or left out = nothing */
  keyD?: PianoAction | null;
  keyE?: PianoAction | null;
}

type Entry = { get: () => PianoActions };

const stack: Entry[] = [];
/** every lock with how to abort what it locks for (null: cannot be aborted from the keys) */
const locks = new Map<symbol, { abort: (() => void) | null }>();
const ranges: { low: number | null; pitches: ReadonlySet<number> }[] = [];
const lockListeners = new Set<() => void>();
let enabled = true;

/** The actions of the page shown last (pages mount below the shell, the last registration wins). */
export function currentActions(): PianoActions | null {
  return stack.at(-1)?.get() ?? null;
}

export function usePianoActions(actions: PianoActions): void {
  const ref = useRef(actions);
  ref.current = actions;
  useEffect(() => {
    const entry: Entry = { get: () => ref.current };
    stack.push(entry);
    return () => {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  }, []);
}

export function isPianoNavLocked(): boolean {
  return locks.size > 0;
}

export function onPianoNavLock(fn: () => void): () => void {
  lockListeners.add(fn);
  return () => lockListeners.delete(fn);
}

/**
 * How to abort what is going on, when every lock allows it (a practice run, "Listen", "Show me"); null when nothing
 * is locked or a lock cannot be aborted (a timed run in a trainer, the range learning).
 */
export function pianoNavAbort(): (() => void) | null {
  if (!locks.size) return null;
  let abort: (() => void) | null = null;
  for (const l of locks.values()) {
    if (!l.abort) return null;
    abort = l.abort;
  }
  return abort;
}

/**
 * Lock the leader (the notes then pass through exactly as without piano navigation); returns the release. With
 * `abort`, holding the leader aborts what is going on, and the leader keys are swallowed meanwhile.
 */
export function lockPianoNav(abort?: () => void): () => void {
  const id = Symbol('lock');
  locks.set(id, { abort: abort ?? null });
  for (const fn of lockListeners) fn();
  return () => {
    if (!locks.delete(id)) return;
    for (const fn of lockListeners) fn();
  };
}

/** `abort`: what holding the leader does while `active` (leave out: the leader keys pass through, nothing aborts). */
export function usePianoNavLock(active: boolean, abort?: (() => void) | null): void {
  const ref = useRef(abort);
  ref.current = abort;
  const abortable = !!abort;
  useEffect(() => (active ? lockPianoNav(abortable ? () => ref.current?.() : undefined) : undefined), [active, abortable]);
}

/** Lowest pitch of the music on screen (null = none). */
export function musicLow(): number | null {
  return ranges.at(-1)?.low ?? null;
}

/** Every pitch of the music on screen (null = none). */
export function musicPitches(): ReadonlySet<number> | null {
  return ranges.at(-1)?.pitches ?? null;
}

export function usePianoRange(pitches: readonly number[] | null): void {
  const key = pitches?.length ? [...new Set(pitches)].sort((a, b) => a - b).join(',') : '';
  useEffect(() => {
    const set = new Set(key ? key.split(',').map(Number) : []);
    const entry = { low: set.size ? Math.min(...set) : null, pitches: set };
    ranges.push(entry);
    return () => {
      const i = ranges.indexOf(entry);
      if (i >= 0) ranges.splice(i, 1);
    };
  }, [key]);
}

/** The learner's setting "control from the piano keys"; kept here so non-React code (any key = next) can read it. */
export function setPianoNavEnabled(on: boolean): void {
  enabled = on;
}

export function pianoNavEnabled(): boolean {
  return enabled;
}

/** ms after the answer before a key may go on: the explanation is read first, and the answer's own keys are let go */
export const NEXT_SETTLE_MS = 400;

/**
 * "Any key = next": while `active`, a key on the instrument that is pressed at least NEXT_SETTLE_MS after `active`
 * became true runs `next` (once). A key that is still held from the answer sends no new note-on, so it never skips.
 */
export function useAnyKeyNext(active: boolean, next: () => void): void {
  const ref = useRef(next);
  ref.current = next;
  useEffect(() => {
    if (!active) return;
    const since = performance.now();
    let fired = false;
    return bus.subscribe((e) => {
      if (fired || e.type !== 'on' || e.source !== 'midi' || !enabled) return;
      if (e.t < since + NEXT_SETTLE_MS || performance.now() < since + NEXT_SETTLE_MS) return;
      fired = true;
      ref.current();
    });
  }, [active]);
}
