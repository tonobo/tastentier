// Reactions travel through this bus, so pages only say what happened (`mascotBus.emit('cleanRun')`) and the
// mascot that is on screen decides how to show it. A "primary" mascot (the big one on Today or Progress) takes
// the events while it is mounted; otherwise the small companion in the corner shows them.

import type { MascotEvent } from './moves';

export interface MascotMessage {
  event: MascotEvent;
  /** tempo for beat moves */
  bpm?: number;
  /** epoch ms of beat 0, to dance in phase with the metronome */
  beatEpoch?: number;
  /** an attempt is running: calm moves only */
  subtle?: boolean;
  /** ends an ambient loop (listening, playing, waiting) instead of starting it */
  stop?: boolean;
}

type Handler = (m: MascotMessage) => void;

class MascotBus {
  private primary: Handler[] = [];
  private secondary = new Set<Handler>();
  /** last messages, for tests and the gallery */
  readonly log: MascotMessage[] = [];

  subscribe(fn: Handler, opts: { primary?: boolean } = {}): () => void {
    if (opts.primary) {
      this.primary.push(fn);
      return () => {
        this.primary = this.primary.filter((f) => f !== fn);
      };
    }
    this.secondary.add(fn);
    return () => this.secondary.delete(fn);
  }

  hasPrimary(): boolean {
    return this.primary.length > 0;
  }

  emit(event: MascotEvent, extra: Omit<MascotMessage, 'event'> = {}): void {
    const m: MascotMessage = { event, ...extra };
    this.log.push(m);
    if (this.log.length > 50) this.log.shift();
    // the newest primary mascot wins; secondary ones only hear what no primary takes
    const targets = this.primary.length ? [this.primary[this.primary.length - 1]!] : [...this.secondary];
    for (const fn of targets) {
      try {
        fn(m);
      } catch (err) {
        console.error('mascot handler failed', err);
      }
    }
  }
}

export const mascotBus = new MascotBus();
