// Piano navigation, the state machine: the leader chord (the two lowest white keys pressed together) opens a command
// mode, and in it any C, D, E … of any octave chooses what happens. Pure: no DOM, no React; the timers are plain
// setTimeout so the unit tests can drive them with fake timers. The React side is PianoNav.tsx.
//
// Rules (see the unit tests in tests/unit/piano-nav.test.ts):
// - Only real MIDI note events count. The computer keyboard, the on-screen keyboard and every CC pass through untouched.
// - A leader key is held back for at most `chordMs`. When the other leader key follows in time and no third key is
//   down, both are swallowed (and their note-offs) and the mode opens; otherwise the held-back note is handed on with
//   its original time stamp, so a lone A0 still sounds on the on-screen keyboard and still counts as an answer.
// - While the mode is open every MIDI note-on is a command and is swallowed, with its note-off (also when the off
//   comes after the mode has closed). Notes held down before the mode opened let go normally.
// - Esc, the leader again or `timeoutMs` without a key closes it. While `locked` (a run is going on) or disabled the
//   machine claims nothing at all, with one exception: a run that can be aborted (`abortable`).
// - Abortable run (a practice run, "Listen", "Show me"): the two leader keys are swallowed at once with their
//   note-offs, so they never count as notes, and holding both for `holdMs` aborts the run. The page only sets
//   `abortable` when its music does not use the leader keys; otherwise everything passes through as in a locked run.
// - F opens the hint mode: the page's buttons get labels from hints.ts (one or two white keys around middle C);
//   playing a label presses its button. Cis/Dis page, an A that labels nothing leaves it.

import type { InputEvent } from '../midi/bus';
import { HINT_PAGE_SIZE, hintLabels, hintPageCount, hintPages, hintStep, type HintLabel } from './hints';

export type Menu = 'root' | 'go' | 'hint';
export type CloseReason = 'leader' | 'timeout' | 'escape' | 'command' | 'locked';
export type ActionKey = 'D' | 'E';

export type NavEffect =
  | { type: 'open' }
  | { type: 'menu'; menu: Menu }
  | { type: 'close'; reason: CloseReason }
  | { type: 'main' }
  | { type: 'back' }
  | { type: 'today' }
  | { type: 'go'; index: number }
  | { type: 'focus'; dir: -1 | 1 }
  | { type: 'action'; key: ActionKey }
  /** hint mode is open with these labels (target order on this page); `prefix` = first key of a pair played */
  | { type: 'hints'; page: number; pages: number; labels: HintLabel[]; prefix: number | null }
  | { type: 'hintPick'; index: number }
  /** a run: both leader keys are down (`on`) or one was let go before the hold was complete */
  | { type: 'hold'; on: boolean }
  | { type: 'abort' }
  | { type: 'ignored'; pitch: number };

export interface NavConfig {
  enabled: boolean;
  locked: boolean;
  /** while locked: the run can be aborted by holding the leader (and the leader keys are swallowed) */
  abortable?: boolean;
  /** the two leader keys (MIDI pitches) */
  leader: readonly [number, number];
}

export interface MachineDeps {
  config: () => NavConfig;
  /** hand a held-back event on to the rest of the app */
  deliver: (e: InputEvent) => void;
  effect: (e: NavEffect) => void;
  /** how many keys are down that the rest of the app saw (bus.held.size) */
  heldCount: () => number;
  /** does the page have something on D / E right now? (unbound keys keep the mode open) */
  hasAction?: (key: ActionKey) => boolean;
  chordMs?: number;
  timeoutMs?: number;
  holdMs?: number;
}

/** White keys of an octave by pitch class: C D E F G A H = 0 … 6. */
export const WHITE_INDEX: Readonly<Record<number, number>> = { 0: 0, 2: 1, 4: 2, 5: 3, 7: 4, 9: 5, 11: 6 };
/** pitch classes of the seven white keys, C … H */
export const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11] as const;
export const CHORD_MS = 150;
export const TIMEOUT_MS = 10_000;
/** how long both leader keys must be held during a run to abort it */
export const HOLD_MS = 600;

/** May a run abort by the leader? Only when the music on screen does not use either leader key. */
export function abortAllowed(leader: readonly [number, number], pitches: Iterable<number> | null): boolean {
  if (!pitches) return true;
  for (const p of pitches) if (p === leader[0] || p === leader[1]) return false;
  return true;
}

const isWhite = (p: number) => WHITE_INDEX[((p % 12) + 12) % 12] !== undefined;

/** The lowest two white keys of the instrument (A0 + H0 on 88 keys), or the highest two (H7 + C8) when the music
 *  in use reaches into the bottom zone (the 15 keys from the lowest white key up: A0–H1). */
export function leaderKeys(instLow: number, instHigh: number, musicLow: number | null): { keys: [number, number]; zone: 'low' | 'high' } {
  const low: number[] = [];
  for (let p = instLow; p <= instHigh && low.length < 2; p++) if (isWhite(p)) low.push(p);
  const high: number[] = [];
  for (let p = instHigh; p >= instLow && high.length < 2; p--) if (isWhite(p)) high.unshift(p);
  if (low.length < 2) return { keys: [21, 23], zone: 'low' };
  const zoneTop = low[0] + 14;
  if (musicLow !== null && musicLow <= zoneTop && high.length === 2 && high[0] > zoneTop) return { keys: [high[0], high[1]], zone: 'high' };
  return { keys: [low[0], low[1]], zone: 'low' };
}

interface Pending {
  e: Extract<InputEvent, { type: 'on' }>;
  timer: ReturnType<typeof setTimeout>;
}

export class PianoNavMachine {
  private menu: Menu | null = null;
  private pending: Pending | null = null;
  /** pitches whose note-on was swallowed: their note-off is swallowed too */
  private readonly claimed = new Set<number>();
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private readonly chordMs: number;
  private readonly timeoutMs: number;
  private readonly holdMs: number;
  /** leader keys held down during an abortable run */
  private readonly runDown = new Set<number>();
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  /** hint mode: the targets are counted by the page after the mode opened (setHintCount) */
  private hintCount = 0;
  private hintPage = 0;
  private hintPrefix: number | null = null;
  private labels: HintLabel[] = [];
  /** when the timeout runs out (performance.now based), for the countdown in the overlay */
  deadline = 0;

  constructor(private readonly deps: MachineDeps) {
    this.chordMs = deps.chordMs ?? CHORD_MS;
    this.timeoutMs = deps.timeoutMs ?? TIMEOUT_MS;
    this.holdMs = deps.holdMs ?? HOLD_MS;
  }

  /** Hint mode: how many targets the page has (called by the page once the mode is shown). */
  setHintCount(count: number): void {
    if (this.menu !== 'hint') return;
    this.hintCount = count;
    this.hintPage = 0;
    this.hintPrefix = null;
    this.layout();
  }

  /** Stop a hold that is under way (the run ended by itself). */
  cancelHold(): void {
    if (!this.holdTimer) return;
    clearTimeout(this.holdTimer);
    this.holdTimer = null;
    this.deps.effect({ type: 'hold', on: false });
  }

  get open(): boolean {
    return this.menu !== null;
  }

  get currentMenu(): Menu | null {
    return this.menu;
  }

  /** The bus interceptor: true = the event is taken (swallowed, or held back and maybe handed on later). */
  handle(e: InputEvent): boolean {
    if (e.source !== 'midi' || e.type === 'cc') return false;
    if (e.type === 'off') {
      if (this.runDown.delete(e.pitch)) {
        this.cancelHold();
        this.claimed.delete(e.pitch);
        return true;
      }
      if (this.pending?.e.pitch === e.pitch) {
        // let go before the other leader key came: no chord
        if (this.open) {
          this.claimed.delete(e.pitch);
          this.resolvePending();
          return true;
        }
        this.resolvePending();
        return false;
      }
      if (this.claimed.delete(e.pitch)) return true;
      return false;
    }
    const cfg = this.deps.config();
    const [a, b] = cfg.leader;
    const isLeader = e.pitch === a || e.pitch === b;
    if (!cfg.enabled || cfg.locked) {
      if (this.open) this.close('locked');
      this.resolvePending();
      if (cfg.enabled && cfg.locked && cfg.abortable) return this.runKey(e.pitch, isLeader, cfg.leader);
      return false;
    }
    if (this.pending) {
      const p = this.pending;
      const other = p.e.pitch === a ? b : a;
      if (isLeader && e.pitch === other && e.t - p.e.t <= this.chordMs && this.deps.heldCount() === 0) {
        clearTimeout(p.timer);
        this.pending = null;
        this.claimed.add(p.e.pitch);
        this.claimed.add(e.pitch);
        if (this.open) this.close('leader');
        else this.openMode();
        return true;
      }
      // another key inside the window: no chord (the held-back key is a note, or a command when open)
      this.resolvePending();
    }
    if (!this.open) {
      if (isLeader && this.deps.heldCount() === 0) {
        this.hold(e);
        return true;
      }
      return false;
    }
    this.claimed.add(e.pitch);
    if (isLeader) {
      // might be the leader that closes the mode: decide when the window is over
      this.hold(e);
      return true;
    }
    this.command(e.pitch);
    return true;
  }

  /** A note-on during an abortable run: the leader keys are swallowed, both held long enough abort the run. */
  private runKey(pitch: number, isLeader: boolean, leader: readonly [number, number]): boolean {
    if (!isLeader) {
      // a key between the two leader keys (a forearm on A0, B0, H0): no deliberate hold
      if (this.holdTimer && pitch > Math.min(...leader) && pitch < Math.max(...leader)) this.cancelHold();
      return false;
    }
    this.claimed.add(pitch);
    this.runDown.add(pitch);
    if (this.runDown.has(leader[0]) && this.runDown.has(leader[1]) && !this.holdTimer) {
      this.deps.effect({ type: 'hold', on: true });
      this.holdTimer = setTimeout(() => {
        this.holdTimer = null;
        const cfg = this.deps.config();
        if (!cfg.enabled || !cfg.locked || !cfg.abortable) return this.deps.effect({ type: 'hold', on: false });
        this.deps.effect({ type: 'abort' });
      }, this.holdMs);
    }
    return true;
  }

  /** Close the mode (Esc on the computer keyboard, a lock, the page going away). */
  close(reason: CloseReason): void {
    if (!this.open) return;
    this.menu = null;
    this.hintCount = 0;
    this.labels = [];
    this.hintPrefix = null;
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = null;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending = null;
    }
    this.deps.effect({ type: 'close', reason });
  }

  /** Stop all timers; held-back notes are handed on. */
  dispose(): void {
    this.close('locked');
    this.resolvePending();
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }

  private layout(): void {
    const onPage = hintPageCount(this.hintCount, this.hintPage);
    this.labels = hintLabels(onPage);
    this.deps.effect({ type: 'hints', page: this.hintPage, pages: hintPages(this.hintCount), labels: this.labels, prefix: this.hintPrefix });
  }

  private hintKey(pitch: number): void {
    const pc = ((pitch % 12) + 12) % 12;
    if (pc === 1 || pc === 3) {
      const pages = hintPages(this.hintCount);
      if (pages < 2) return this.deps.effect({ type: 'ignored', pitch });
      this.hintPage = (this.hintPage + (pc === 1 ? -1 : 1) + pages) % pages;
      this.hintPrefix = null;
      return this.layout();
    }
    const step = hintStep(this.labels, this.hintPrefix, pitch);
    if (step.kind === 'pick') {
      this.deps.effect({ type: 'hintPick', index: this.hintPage * HINT_PAGE_SIZE + step.index });
      return this.close('command');
    }
    if (step.kind === 'prefix') {
      this.hintPrefix = step.pitch;
      return this.layout();
    }
    // an A that labels nothing leaves the hint mode; any other key does nothing (a pair started is forgotten)
    if (pc === 9) return this.close('escape');
    if (this.hintPrefix !== null) {
      this.hintPrefix = null;
      this.layout();
    }
    this.deps.effect({ type: 'ignored', pitch });
  }

  private hold(e: Extract<InputEvent, { type: 'on' }>): void {
    this.pending = { e, timer: setTimeout(() => this.resolvePending(), this.chordMs) };
  }

  private resolvePending(): void {
    const p = this.pending;
    if (!p) return;
    clearTimeout(p.timer);
    this.pending = null;
    if (this.open) this.command(p.e.pitch);
    else this.deps.deliver(p.e);
  }

  private openMode(): void {
    this.menu = 'root';
    this.deps.effect({ type: 'open' });
    this.arm();
  }

  private arm(): void {
    if (this.timeout) clearTimeout(this.timeout);
    this.deadline = performance.now() + this.timeoutMs;
    this.timeout = setTimeout(() => this.close('timeout'), this.timeoutMs);
  }

  private command(pitch: number): void {
    if (!this.open) return;
    this.arm();
    const pc = ((pitch % 12) + 12) % 12;
    const white = WHITE_INDEX[pc];
    if (this.menu === 'go') {
      if (white === undefined) return this.deps.effect({ type: 'ignored', pitch });
      this.deps.effect({ type: 'go', index: white });
      return this.close('command');
    }
    if (this.menu === 'hint') return this.hintKey(pitch);
    if (pc === 1 || pc === 3) return this.deps.effect({ type: 'focus', dir: pc === 1 ? -1 : 1 });
    switch (white) {
      case 0:
        this.deps.effect({ type: 'main' });
        return this.close('command');
      case 5:
        this.deps.effect({ type: 'back' });
        return this.close('command');
      case 6:
        this.deps.effect({ type: 'today' });
        return this.close('command');
      case 1:
      case 2: {
        const key = white === 1 ? 'D' : 'E';
        if (!(this.deps.hasAction?.(key) ?? true)) return this.deps.effect({ type: 'ignored', pitch });
        this.deps.effect({ type: 'action', key });
        return this.close('command');
      }
      case 3:
        this.menu = 'hint';
        this.hintCount = 0;
        this.hintPage = 0;
        this.hintPrefix = null;
        this.labels = [];
        return this.deps.effect({ type: 'menu', menu: 'hint' });
      case 4:
        this.menu = 'go';
        return this.deps.effect({ type: 'menu', menu: 'go' });
      default:
        return this.deps.effect({ type: 'ignored', pitch });
    }
  }
}
