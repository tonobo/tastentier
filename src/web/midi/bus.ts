// Central input bus: Web MIDI, the on-screen keyboard and the computer keyboard all emit the
// same events here. Kept outside React so that timing-critical handlers run without re-renders.

export type InputSource = 'midi' | 'virtual';

export type InputEvent =
  | { type: 'on'; pitch: number; vel: number; t: number; source: InputSource }
  | { type: 'off'; pitch: number; t: number; source: InputSource }
  | { type: 'cc'; cc: number; value: number; t: number; source: InputSource };

type Listener = (e: InputEvent) => void;
/**
 * Runs before everything else for every event. Returns true when it takes the event: then `held`, the stats and the
 * listeners never see it, unless the interceptor hands it on later with `deliver()` (piano navigation, src/web/pianoNav).
 */
export type Interceptor = (e: InputEvent) => boolean;

class InputBus {
  private listeners = new Set<Listener>();
  private interceptor: Interceptor | null = null;
  /** keys currently held (any source) */
  readonly held = new Map<number, InputSource>();
  sustain = false;
  soft = false;
  sostenuto = false;
  /** counters for diagnostics (settings page, tests) */
  stats = { notes: 0, lastPitch: null as number | null, lastVelocity: null as number | null, lastSource: null as InputSource | null, dropped: 0 };

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** At most one interceptor; returns the function that removes it again. */
  intercept(fn: Interceptor): () => void {
    this.interceptor = fn;
    return () => {
      if (this.interceptor === fn) this.interceptor = null;
    };
  }

  emit(e: InputEvent): void {
    const claim = this.interceptor;
    if (claim) {
      let taken = false;
      try {
        taken = claim(e);
      } catch (err) {
        console.error('input interceptor failed', err);
      }
      if (taken) return;
    }
    this.deliver(e);
  }

  /** Hand an event to `held` and the listeners without asking the interceptor (also for events it held back). */
  deliver(e: InputEvent): void {
    if (e.type === 'on') {
      this.held.set(e.pitch, e.source);
      this.stats.notes++;
      this.stats.lastPitch = e.pitch;
      this.stats.lastVelocity = e.vel;
      this.stats.lastSource = e.source;
    } else if (e.type === 'off') {
      this.held.delete(e.pitch);
    } else if (e.cc === 64) this.sustain = e.value >= 64;
    else if (e.cc === 66) this.sostenuto = e.value >= 64;
    else if (e.cc === 67) this.soft = e.value >= 64;
    for (const fn of [...this.listeners]) {
      try {
        fn(e);
      } catch (err) {
        console.error('input listener failed', err);
      }
    }
  }
}

export const bus = new InputBus();
