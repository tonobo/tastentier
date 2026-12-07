// Sound output: a small WebAudio synth and metronome click, or the piano itself via MIDI-Out.
// All scheduling uses performance.now() timestamps (ms).

import { midiToFreq } from '../../shared/music';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

interface Voice {
  gain: GainNode;
  oscs: OscillatorNode[];
}
const voices = new Map<number, Voice[]>();

export function audioContext(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC({ latencyHint: 'interactive' });
    master = ctx.createGain();
    master.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Browsers start the AudioContext suspended until a user gesture. */
export function resumeAudio(): void {
  const c = audioContext();
  if (c && c.state === 'suspended') void c.resume().catch(() => {});
}

function audioTime(c: AudioContext, whenPerf?: number): number {
  if (whenPerf === undefined) return c.currentTime;
  return Math.max(c.currentTime, c.currentTime + (whenPerf - performance.now()) / 1000);
}

function synthOn(pitch: number, vel: number, whenPerf?: number): void {
  const c = audioContext();
  if (!c || !master) return;
  const t = audioTime(c, whenPerf);
  const f = midiToFreq(pitch);
  const level = 0.08 + 0.5 * Math.pow(vel / 127, 1.6);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.006);
  gain.gain.exponentialRampToValueAtTime(level * 0.35, t + 0.35);
  gain.gain.exponentialRampToValueAtTime(0.0008, t + 2.6 + (84 - Math.min(84, pitch)) * 0.03);
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(Math.min(9000, f * (3 + (vel / 127) * 5)), t);
  filter.frequency.exponentialRampToValueAtTime(Math.min(4000, f * 2.2), t + 0.6);
  const oscs: OscillatorNode[] = [];
  const partials: [OscillatorType, number, number][] = [['triangle', 1, 1], ['sine', 2.001, 0.28], ['sine', 3.002, 0.1]];
  for (const [type, mult, amp] of partials) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = f * mult;
    const g = c.createGain();
    g.gain.value = amp;
    o.connect(g).connect(filter);
    o.start(t);
    o.stop(t + 6);
    oscs.push(o);
  }
  filter.connect(gain).connect(master);
  const list = voices.get(pitch) ?? [];
  list.push({ gain, oscs });
  voices.set(pitch, list);
  oscs[0].onended = () => {
    const l = voices.get(pitch);
    if (l) voices.set(pitch, l.filter((v) => v.gain !== gain));
    gain.disconnect();
  };
}

function synthOff(pitch: number, whenPerf?: number): void {
  const c = audioContext();
  if (!c) return;
  const t = audioTime(c, whenPerf);
  const v = voices.get(pitch)?.shift();
  if (!v) return;
  try {
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setTargetAtTime(0.0001, t, 0.06);
    for (const o of v.oscs) o.stop(t + 0.5);
  } catch {
    /* already stopped */
  }
}

function synthClick(accent: boolean, whenPerf: number | undefined, volume: number): void {
  const c = audioContext();
  if (!c || !master || volume <= 0) return;
  const t = audioTime(c, whenPerf);
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'square';
  o.frequency.setValueAtTime(accent ? 1760 : 1175, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5 * volume, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.08);
}

export interface OutputTarget {
  /** MIDI output to use instead of the synth (null = WebAudio) */
  midi: MIDIOutput | null;
  /** 0-based MIDI channel */
  channel: number;
  metronomeVolume: number;
}

const target: OutputTarget = { midi: null, channel: 0, metronomeVolume: 0.7 };

export function setOutputTarget(t: Partial<OutputTarget>): void {
  Object.assign(target, t);
}

export function outputKind(): 'midi' | 'audio' {
  return target.midi ? 'midi' : 'audio';
}

export const out = {
  noteOn(pitch: number, vel = 72, whenPerf?: number): void {
    if (target.midi) {
      try {
        target.midi.send([0x90 | target.channel, pitch, Math.max(1, Math.min(127, Math.round(vel)))], whenPerf);
        return;
      } catch {
        /* fall through to the synth */
      }
    }
    synthOn(pitch, vel, whenPerf);
  },
  noteOff(pitch: number, whenPerf?: number): void {
    if (target.midi) {
      try {
        target.midi.send([0x90 | target.channel, pitch, 0], whenPerf);
        return;
      } catch {
        /* fall through */
      }
    }
    synthOff(pitch, whenPerf);
  },
  /** Metronome click. Through MIDI-Out it is a short, very high key so it stands out from the music. */
  click(accent: boolean, whenPerf?: number): void {
    if (target.metronomeVolume <= 0) return;
    if (target.midi) {
      try {
        const pitch = accent ? 108 : 103;
        const vel = Math.round(40 + 70 * target.metronomeVolume);
        target.midi.send([0x90 | target.channel, pitch, vel], whenPerf);
        target.midi.send([0x90 | target.channel, pitch, 0], (whenPerf ?? performance.now()) + 60);
        return;
      } catch {
        /* fall through */
      }
    }
    synthClick(accent, whenPerf, target.metronomeVolume);
  },
  allOff(): void {
    for (const pitch of [...voices.keys()]) while (voices.get(pitch)?.length) synthOff(pitch);
    if (target.midi) {
      try {
        target.midi.send([0xb0 | target.channel, 123, 0]);
      } catch {
        /* ignore */
      }
    }
  },
};

/**
 * Schedules timed callbacks slightly ahead of time (look-ahead scheduler), so that audio stays
 * tight even when the main thread is busy. Times are performance.now() ms.
 */
export class Scheduler {
  private items: { at: number; fn: (at: number) => void }[] = [];
  private timer: number | null = null;
  constructor(private lookAheadMs = 120, private tickMs = 25) {}

  add(at: number, fn: (at: number) => void): void {
    this.items.push({ at, fn });
    this.items.sort((a, b) => a.at - b.at);
    if (this.timer === null) {
      this.timer = window.setInterval(() => this.tick(), this.tickMs);
      this.tick();
    }
  }

  private tick(): void {
    const horizon = performance.now() + this.lookAheadMs;
    while (this.items.length && this.items[0].at <= horizon) {
      const it = this.items.shift()!;
      it.fn(it.at);
    }
    if (!this.items.length) this.stop();
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.items = [];
  }
}
