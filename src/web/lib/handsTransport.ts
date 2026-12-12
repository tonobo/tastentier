// Transport of the hand simulation ("Show me"): plays the grips of a passage one after the other, slowly and with
// sound, with pause, step back/forward and three speeds. Framework-free: renderers (the 2D hands on the keyboard,
// later a 3D hand) subscribe to the state; `useTransport` is the React binding.
//
// Timeline of one step (a grip = one event of the passage):
//   prepare  the hand still where it was, a ghost shows the next position (only when the hand has to move)
//   glide    the hand travels to the new position
//   press    the keys go down and sound; the next step follows after the written time to the next onset
// A move that falls into a rest uses the rest for prepare + glide, otherwise the music waits for it (it is a demo).

import { useSyncExternalStore } from 'react';

export type SimPhase = 'ready' | 'prepare' | 'glide' | 'press';

export interface SimNote {
  pitch: number;
  /** written length in beats */
  dur: number;
  vel: number;
}

export interface SimStep {
  /** index into HandPlan.events */
  planIndex: number;
  /** onset in beats */
  start: number;
  notes: SimNote[];
  /** some hand has to move before this grip (shift, jump, thumb under …) */
  moves: boolean;
}

export interface TransportState {
  /** current step (index into the steps) */
  index: number;
  phase: SimPhase;
  playing: boolean;
  /** percent of the written tempo */
  speed: number;
  total: number;
  /** played to the end (stays on the last grip) */
  ended: boolean;
  /** pitches sounding right now */
  sounding: number[];
}

export interface SoundOut {
  noteOn: (pitch: number, vel: number) => void;
  noteOff: (pitch: number) => void;
}

export const SIM_SPEEDS = [40, 60, 80] as const;
/** time for the ghost alone, then for the hand to travel (ms, independent of the speed) */
export const PREPARE_MS = 750;
export const GLIDE_MS = 650;
const READY_MS = 700;

export class HandsTransport {
  private state: TransportState;
  private listeners = new Set<() => void>();
  private timers: number[] = [];
  private offTimers = new Map<number, number>();

  constructor(private steps: SimStep[], private tempo: number, private sound: SoundOut, speed = 60) {
    this.state = { index: 0, phase: 'ready', playing: false, speed, total: steps.length, ended: false, sounding: [] };
  }

  getState = (): TransportState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<TransportState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  private beatMs(): number {
    return 60_000 / ((this.tempo * this.state.speed) / 100);
  }

  private later(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, Math.max(0, ms)));
  }

  private clearTimers(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers = [];
  }

  private releaseAll(): void {
    for (const [pitch, id] of this.offTimers) {
      window.clearTimeout(id);
      this.sound.noteOff(pitch);
    }
    this.offTimers.clear();
    if (this.state.sounding.length) this.set({ sounding: [] });
  }

  /** time from the onset of step i to the next onset (the last step: its own length) */
  private gapMs(i: number): number {
    const s = this.steps[i];
    const next = this.steps[i + 1];
    const len = Math.max(...s.notes.map((n) => n.dur));
    return (next ? next.start - s.start : len) * this.beatMs();
  }

  private soundMs(i: number): number {
    const s = this.steps[i];
    return Math.max(...s.notes.map((n) => n.dur)) * this.beatMs();
  }

  private press(i: number, auto: boolean): void {
    const step = this.steps[i];
    this.releaseAll();
    for (const n of step.notes) {
      this.sound.noteOn(n.pitch, n.vel);
      const ms = n.dur * this.beatMs() * 0.92;
      this.offTimers.set(n.pitch, window.setTimeout(() => {
        this.offTimers.delete(n.pitch);
        this.sound.noteOff(n.pitch);
        this.set({ sounding: this.state.sounding.filter((p) => p !== n.pitch) });
      }, auto ? ms : Math.min(ms, 900)));
    }
    this.set({ index: i, phase: 'press', sounding: step.notes.map((n) => n.pitch), ended: false });
    if (!auto) return;
    const next = this.steps[i + 1];
    if (!next) {
      this.later(this.gapMs(i), () => {
        this.releaseAll();
        this.set({ playing: false, ended: true });
      });
      return;
    }
    // a move into the next grip takes the rest (if any) and otherwise lets the music wait
    const wait = next.moves ? Math.min(this.gapMs(i), this.soundMs(i)) : this.gapMs(i);
    const restMs = this.gapMs(i) - wait;
    this.later(wait, () => this.enter(i + 1, true, restMs));
  }

  /** go to step i: prepare and glide when a hand moves, then press */
  private enter(i: number, auto: boolean, restMs = 0): void {
    const step = this.steps[i];
    if (!step.moves) {
      this.press(i, auto);
      return;
    }
    const total = Math.max(PREPARE_MS + GLIDE_MS, restMs);
    const prepare = total - GLIDE_MS;
    this.set({ index: i, phase: 'prepare', ended: false });
    this.later(prepare, () => {
      this.releaseAll();
      this.set({ phase: 'glide' });
      this.later(GLIDE_MS, () => this.press(i, auto));
    });
  }

  play(): void {
    if (this.state.playing || !this.steps.length) return;
    this.clearTimers();
    const restart = this.state.ended || this.state.phase === 'ready';
    this.set({ playing: true, ended: false });
    if (restart) {
      this.set({ index: 0, phase: 'ready' });
      this.later(READY_MS, () => this.enter(0, true));
    } else {
      // resume: the current grip again, so the hand is seen doing it
      this.enter(this.state.index, true);
    }
  }

  pause(): void {
    this.clearTimers();
    this.releaseAll();
    if (this.state.playing) this.set({ playing: false });
  }

  toggle(): void {
    if (this.state.playing) this.pause();
    else this.play();
  }

  /** one grip back (-1) or on (+1); pauses the playback */
  step(delta: number): void {
    if (!this.steps.length) return;
    this.pause();
    const base = this.state.phase === 'ready' ? (delta > 0 ? -1 : 0) : this.state.index;
    const i = Math.max(0, Math.min(this.steps.length - 1, base + delta));
    this.enter(i, false);
  }

  setSpeed(speed: number): void {
    this.set({ speed });
  }

  /** stop for good: timers off, sound off */
  dispose(): void {
    this.clearTimers();
    this.releaseAll();
    this.listeners.clear();
  }
}

/** React binding: the current transport state (re-renders on every change). */
export function useTransport(tr: HandsTransport | null): TransportState | null {
  return useSyncExternalStore(
    (fn) => (tr ? tr.subscribe(fn) : () => {}),
    () => (tr ? tr.getState() : null),
    () => (tr ? tr.getState() : null),
  );
}
