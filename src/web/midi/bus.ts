// Central input bus: Web MIDI, the on-screen keyboard and the computer keyboard all emit the
// same events here. Kept outside React so that timing-critical handlers run without re-renders.

export type InputSource = 'midi' | 'virtual';

export type InputEvent =
  | { type: 'on'; pitch: number; vel: number; t: number; source: InputSource }
  | { type: 'off'; pitch: number; t: number; source: InputSource }
  | { type: 'cc'; cc: number; value: number; t: number; source: InputSource };

type Listener = (e: InputEvent) => void;

class InputBus {
  private listeners = new Set<Listener>();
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

  emit(e: InputEvent): void {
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
