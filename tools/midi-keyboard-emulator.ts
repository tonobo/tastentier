#!/usr/bin/env -S npx tsx
// Generic MIDI keyboard emulator on top of the snd-virmidi kernel module.
//
// Bytes written to /dev/snd/midiC<card>D<n> appear as MIDI input on the matching ALSA sequencer
// port ("VirMIDI <card>-<n>"), which Chromium's Web MIDI exposes as an input device.
//
// By default it behaves like a typical digital piano:
//   - key press   = Note-On with velocity 1..127
//   - key release = Note-On with velocity 0
//   - Active Sensing (0xFE) roughly every 300 ms
//   - sustain pedal = CC64 with 127 / 0
// and can be configured to behave like other instruments (see EmulatorOptions):
//   - no touch response: every note with one fixed velocity
//   - key release as a real Note-Off (0x8n)
//   - running status (status byte left out while it repeats)
//   - a limited key range (25/49/61 … keys), any MIDI channel
//
// Library:  import { MidiKeyboardEmulator } from './tools/midi-keyboard-emulator'
// CLI:      npm run emulator -- help

import { closeSync, existsSync, openSync, readFileSync, writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CURRICULUM_SCORES } from '../src/shared/curriculum/index.js';
import { performNotes, type PerfAction, type PerformOptions } from '../src/shared/perform.js';
import { measureCount, measureLength, measureStart, selectNotes, type HandSel, type Score } from '../src/shared/score.js';
import { KEYBOARD_SIZES } from '../src/shared/settings.js';

/** Wall-clock time in ms with sub-millisecond resolution; comparable with the browser's performance.timeOrigin + performance.now(). */
export function nowEpoch(): number {
  return performance.timeOrigin + performance.now();
}

export interface VirMidiDevice {
  path: string;
  card: number;
  device: number;
  /** name of the port as Web MIDI shows it */
  portName: string;
}

/** Find the VirMIDI card (override with MIDI_EMU_DEV=/dev/snd/midiCxDy). */
export function findVirMidiDevice(index = 0): VirMidiDevice {
  const override = process.env.MIDI_EMU_DEV;
  if (override) {
    const m = /midiC(\d+)D(\d+)$/.exec(override);
    if (!existsSync(override)) throw new Error(`MIDI_EMU_DEV=${override} does not exist`);
    return { path: override, card: m ? Number(m[1]) : -1, device: m ? Number(m[2]) : 0, portName: m ? `VirMIDI ${m[1]}-${m[2]}` : 'VirMIDI' };
  }
  let cards = '';
  try {
    cards = readFileSync('/proc/asound/cards', 'utf8');
  } catch {
    throw new Error('Cannot read /proc/asound/cards – is ALSA available?');
  }
  const m = /^\s*(\d+)\s+\[VirMIDI\s*\]/m.exec(cards);
  if (!m) throw new Error('No VirMIDI card found. Load the kernel module snd-virmidi or set MIDI_EMU_DEV.');
  const card = Number(m[1]);
  const path = `/dev/snd/midiC${card}D${index}`;
  if (!existsSync(path)) throw new Error(`${path} does not exist`);
  return { path, card, device: index, portName: `VirMIDI ${card}-${index}` };
}

export interface EmulatorOptions {
  device?: string | VirMidiDevice;
  /** MIDI channel 1..16 (default 1) */
  channel?: number;
  /** touch response: false = every note is sent with `fixedVelocity` (default true) */
  velocity?: boolean;
  /** the velocity of an instrument without touch response (default 100) */
  fixedVelocity?: number;
  /** how a key release is sent: Note-On with velocity 0 (default) or a real Note-Off 0x8n */
  noteOff?: 'note-on-zero' | 'note-off';
  /** release velocity of a real Note-Off (default 64) */
  releaseVelocity?: number;
  /** leave out the status byte while it repeats (default false) */
  runningStatus?: boolean;
  /** lowest and highest key; keys outside do not exist and send nothing (default: all) */
  range?: [number, number];
  /** send 0xFE every `activeSensingMs` (default on, 300 ms) */
  activeSensing?: boolean;
  activeSensingMs?: number;
  /** seed for the velocity/timing humaniser */
  seed?: number;
}

export interface SequenceOptions {
  /** epoch ms (see nowEpoch) that corresponds to t = 0 of the actions; default: now + 50 ms */
  startAt?: number;
  /** random timing jitter (± ms, uniform) on every action */
  jitterMs?: number;
}

export interface ScorePlayOptions extends SequenceOptions, Omit<PerformOptions, 'beatMs' | 'originBeat'> {
  bpm?: number;
  hands?: HandSel;
  fromMeasure?: number;
  toMeasure?: number;
  /** realistic velocity variation around this value (default 72) */
  baseVelocity?: number;
  /**
   * Tread the sustain pedal at the written pedal marks (legato pedal: down `downMs` after a mark begins, at a change
   * up 40 ms after the new notes and down again; up 60 ms before a mark ends that is not followed by another).
   * `skipMarks` leaves out the pedal (or the change) at these marks (indices into the marks of the selection).
   */
  pedal?: { downMs?: number; skipMarks?: number[] };
  /** notes with a fermata are held this many times their written value (default: like every other note) */
  fermataHold?: number;
}

/** A key action or a pedal action. */
export type EmulatorAction = PerfAction | { t: number; kind: 'pedal'; down: boolean };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class MidiKeyboardEmulator {
  readonly device: VirMidiDevice;
  private fd: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private readonly status: number;
  private rngState: number;
  private readonly opts: EmulatorOptions;
  readonly held = new Set<number>();
  stats = { bytes: 0, noteOns: 0, noteOffs: 0, activeSensing: 0, maxLateMs: 0, outOfRange: 0 };
  /** status byte of the last channel message (running status) */
  private lastStatus = 0;

  constructor(opts: EmulatorOptions = {}) {
    this.opts = opts;
    this.device = typeof opts.device === 'object' ? opts.device : opts.device ? { path: opts.device, card: -1, device: 0, portName: 'VirMIDI' } : findVirMidiDevice();
    const ch = Math.min(16, Math.max(1, opts.channel ?? 1));
    this.status = 0x90 | (ch - 1);
    this.rngState = (opts.seed ?? 42) >>> 0;
  }

  open(): this {
    if (this.fd !== null) return this;
    this.fd = openSync(this.device.path, 'w');
    if (this.opts.activeSensing !== false) {
      this.timer = setInterval(() => {
        this.send([0xfe]);
        this.stats.activeSensing++;
      }, this.opts.activeSensingMs ?? 300);
      this.timer.unref();
    }
    return this;
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.fd !== null) {
      for (const p of [...this.held]) this.noteOff(p);
      closeSync(this.fd);
    }
    this.fd = null;
  }

  /** Write raw MIDI bytes. */
  send(bytes: number[]): void {
    if (this.fd === null) throw new Error('emulator is not open');
    writeSync(this.fd, Buffer.from(bytes));
    this.stats.bytes += bytes.length;
    // raw bytes may contain anything: realtime leaves running status alone, everything else ends it
    if (bytes.some((b) => b < 0xf8)) this.lastStatus = 0;
  }

  /** One channel message; with `runningStatus` the status byte is left out while it repeats. */
  private channelMessage(status: number, a: number, b: number): void {
    const running = this.opts.runningStatus && status === this.lastStatus;
    this.send(running ? [a, b] : [status, a, b]);
    this.lastStatus = status;
  }

  /** Does the emulated instrument have this key? */
  hasKey(pitch: number): boolean {
    const r = this.opts.range;
    return !r || (pitch >= r[0] && pitch <= r[1]);
  }

  noteOn(pitch: number, velocity = 72): void {
    if (!this.hasKey(pitch)) {
      this.stats.outOfRange++;
      return;
    }
    const vel = this.opts.velocity === false ? (this.opts.fixedVelocity ?? 100) : Math.max(1, Math.min(127, Math.round(velocity)));
    this.channelMessage(this.status, pitch & 0x7f, vel);
    this.held.add(pitch);
    this.stats.noteOns++;
  }

  /** Key release: Note-On with velocity 0 (default) or a real Note-Off, depending on `noteOff`. */
  noteOff(pitch: number): void {
    if (!this.hasKey(pitch)) return;
    if (this.opts.noteOff === 'note-off') this.channelMessage(0x80 | (this.status & 0x0f), pitch & 0x7f, this.opts.releaseVelocity ?? 64);
    else this.channelMessage(this.status, pitch & 0x7f, 0);
    this.held.delete(pitch);
    this.stats.noteOffs++;
  }

  /** Sustain pedal (CC64): a footswitch sends 127 and 0. */
  sustain(down: boolean): void {
    this.channelMessage(0xb0 | (this.status & 0x0f), 64, down ? 127 : 0);
  }

  private rand(): number {
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = this.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** A plausible human key velocity around `base` (roughly ±10). */
  humanVelocity(base = 72): number {
    const g = (this.rand() + this.rand() + this.rand() - 1.5) / 1.5; // ~ normal, -1..1
    return Math.max(8, Math.min(120, Math.round(base + g * 10)));
  }

  /** Sleep until the given epoch time; the last few ms are busy-waited for precision. */
  async waitUntil(epochMs: number): Promise<void> {
    for (;;) {
      const left = epochMs - nowEpoch();
      if (left <= 0) break;
      if (left > 6) await sleep(left - 5);
      else {
        while (nowEpoch() < epochMs) {
          /* spin */
        }
      }
    }
    const late = nowEpoch() - epochMs;
    if (late > this.stats.maxLateMs) this.stats.maxLateMs = late;
  }

  async playNote(pitch: number, opts: { velocity?: number; holdMs?: number } = {}): Promise<void> {
    this.noteOn(pitch, opts.velocity ?? this.humanVelocity());
    await sleep(opts.holdMs ?? 180);
    this.noteOff(pitch);
  }

  async playChord(pitches: number[], opts: { velocity?: number; holdMs?: number; spreadMs?: number } = {}): Promise<void> {
    for (const p of pitches) {
      this.noteOn(p, opts.velocity ?? this.humanVelocity());
      if (opts.spreadMs) await sleep(opts.spreadMs);
    }
    await sleep(opts.holdMs ?? 250);
    for (const p of pitches) this.noteOff(p);
  }

  /** Play timed actions with precise scheduling. Resolves when the last action was sent. */
  async playSequence(actions: EmulatorAction[], opts: SequenceOptions = {}): Promise<{ startAt: number }> {
    const startAt = opts.startAt ?? nowEpoch() + 50;
    const jitter = opts.jitterMs ?? 0;
    const timed = actions.map((a) => ({ ...a, at: startAt + a.t + (jitter ? (this.rand() * 2 - 1) * jitter : 0) })).sort((a, b) => a.at - b.at);
    for (const a of timed) {
      await this.waitUntil(a.at);
      if (a.kind === 'pedal') this.sustain(a.down);
      else if (a.kind === 'on') this.noteOn(a.pitch, a.vel);
      else this.noteOff(a.pitch);
    }
    return { startAt };
  }

  /** Timed actions for a score selection (beat 0 of `fromMeasure` is t = 0). */
  scoreActions(score: Score, opts: ScorePlayOptions = {}): PerfAction[] {
    const bpm = opts.bpm ?? score.tempo;
    const beatMs = 60_000 / bpm;
    const fromMeasure = opts.fromMeasure ?? 0;
    const toMeasure = opts.toMeasure ?? measureCount(score) - 1;
    const notes = selectNotes(score, { hands: opts.hands ?? 'both', fromMeasure, toMeasure });
    const base = opts.baseVelocity ?? 72;
    const origin = measureStart(score, fromMeasure);
    const keys = performNotes(notes, {
      articulation: opts.articulation,
      offsetMs: opts.offsetMs,
      skip: opts.skip,
      replacePitch: opts.replacePitch,
      velocity: opts.velocity ?? (() => this.humanVelocity(base)),
      beatMs,
      originBeat: origin,
    });
    if (opts.fermataHold) {
      // hold fermata notes longer: move their release
      notes.forEach((n, i) => {
        if (!n.fermata) return;
        const at = (n.start - origin) * beatMs + (opts.offsetMs?.(n, i) ?? 0);
        const on = keys.find((a) => a.kind === 'on' && a.pitch === n.pitch && Math.abs(a.t - at) < 1);
        const off = on && keys.find((a) => a.kind === 'off' && a.pitch === n.pitch && a.t > on.t);
        if (off) off.t = on.t + n.dur * beatMs * opts.fermataHold!;
      });
      keys.sort((a, b) => a.t - b.t);
    }
    return keys;
  }

  /** Pedal actions for the written pedal marks of a selection (see `ScorePlayOptions.pedal`). */
  pedalActions(score: Score, opts: ScorePlayOptions = {}): EmulatorAction[] {
    if (!opts.pedal) return [];
    const beatMs = 60_000 / (opts.bpm ?? score.tempo);
    const fromMeasure = opts.fromMeasure ?? 0;
    const toMeasure = opts.toMeasure ?? measureCount(score) - 1;
    const origin = measureStart(score, fromMeasure);
    const last = measureStart(score, toMeasure) + measureLength(score, toMeasure);
    const marks = [...(score.pedals ?? [])].filter((p) => p.start >= origin - 1e-6 && p.start < last - 1e-6).sort((a, b) => a.start - b.start);
    const downMs = opts.pedal.downMs ?? 150;
    const skip = new Set(opts.pedal.skipMarks ?? []);
    const out: EmulatorAction[] = [];
    marks.forEach((m, i) => {
      const t = (m.start - origin) * beatMs;
      const change = i > 0 && Math.abs(marks[i - 1].end - m.start) < 1e-6;
      // a skipped mark: no pedal at all there, or (at a change) held straight through
      if (!skip.has(i)) {
        if (change) out.push({ t: t + 40, kind: 'pedal', down: false });
        out.push({ t: t + downMs, kind: 'pedal', down: true });
      }
      const followed = marks[i + 1] && Math.abs(marks[i + 1].start - m.end) < 1e-6;
      if (!followed) out.push({ t: (Math.min(m.end, last) - origin) * beatMs - 60, kind: 'pedal', down: false });
    });
    return out;
  }

  /** Play a score at a given tempo; `offsetMs`, `skip` and `replacePitch` simulate early/late/missing/wrong notes. */
  async playScore(score: Score, opts: ScorePlayOptions = {}): Promise<{ startAt: number }> {
    return this.playSequence([...this.scoreActions(score, opts), ...this.pedalActions(score, opts)], opts);
  }
}

// ------------------------------------------------------------------ CLI

const NOTE_NAMES: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, h: 11, b: 11 };

function parsePitch(s: string): number {
  if (/^\d+$/.test(s)) return Number(s);
  const m = /^([a-hA-H])(#|is|b|es)?(-?\d)$/.exec(s);
  if (!m) throw new Error(`Cannot parse pitch "${s}" (use MIDI numbers or names like c4, fis3, bb2)`);
  const acc = m[2] === '#' || m[2] === 'is' ? 1 : m[2] ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + NOTE_NAMES[m[1].toLowerCase()] + acc;
}

/** Boolean switch: removes `--name` from the arguments and tells whether it was there. */
function toggle(args: string[], name: string): boolean {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
}

/** The instrument described by the global CLI switches. */
function instrumentFromArgs(args: string[]): EmulatorOptions {
  const opts: EmulatorOptions = {};
  const fixed = flag(args, 'fixed-velocity');
  if (toggle(args, 'no-velocity') || fixed !== undefined) {
    opts.velocity = false;
    if (fixed !== undefined) opts.fixedVelocity = fixed;
  }
  if (toggle(args, 'note-off')) opts.noteOff = 'note-off';
  if (toggle(args, 'running-status')) opts.runningStatus = true;
  const channel = flag(args, 'channel');
  if (channel !== undefined) opts.channel = channel;
  const keys = flag(args, 'keys');
  if (keys !== undefined) {
    const size = KEYBOARD_SIZES.find((k) => k.keys === keys);
    if (!size) throw new Error(`Unknown keyboard size ${keys} (use one of ${KEYBOARD_SIZES.map((k) => k.keys).join(', ')} or --low/--high)`);
    opts.range = [size.low, size.high];
  }
  const low = flag(args, 'low');
  const high = flag(args, 'high');
  if (low !== undefined || high !== undefined) opts.range = [low ?? opts.range?.[0] ?? 0, high ?? opts.range?.[1] ?? 127];
  return opts;
}

function flag(args: string[], name: string, fallback?: number): number | undefined {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = Number(args[i + 1]);
  args.splice(i, 2);
  return v;
}

const HELP = `MIDI keyboard emulator (snd-virmidi)

  npm run emulator -- info                         show the device that would be used
  npm run emulator -- note c4 [velocity] [ms]      press one key
  npm run emulator -- chord c3 e3 g3 [--ms 800]    press several keys together
  npm run emulator -- scale [--bpm 100]            C major, one octave up and down
  npm run emulator -- score <id> [--tempo 80] [--offset 0] [--jitter 8] [--hands R|L|both] [--countin 1]
                                                   play a curriculum piece (tempo in % of its target tempo,
                                                   offset/jitter in ms)
  npm run emulator -- sustain down|up              pedal
  npm run emulator -- idle <seconds>               only Active Sensing
  npm run emulator -- scores                       list piece ids

Instrument (any command, default: digital piano with touch response, 88 keys, channel 1):
  --no-velocity            no touch response: every note with one fixed velocity
  --fixed-velocity <n>     that velocity (default 100; implies --no-velocity)
  --note-off               release keys with a real Note-Off (0x8n) instead of Note-On velocity 0
  --running-status         leave out repeated status bytes
  --keys <n>               key count: 25, 32, 37, 49, 61, 73, 76 or 88 (keys outside send nothing)
  --low <n> --high <n>     or the lowest/highest key as MIDI numbers
  --channel <1..16>        MIDI channel

Environment: MIDI_EMU_DEV=/dev/snd/midiC1D0 overrides the autodetected device.`;

async function cli(argv: string[]): Promise<void> {
  const [cmd, ...args] = argv;
  const instrument = instrumentFromArgs(args);
  if (!cmd || cmd === 'help' || cmd === '--help') {
    console.log(HELP);
    return;
  }
  if (cmd === 'scores') {
    for (const [id, c] of CURRICULUM_SCORES) console.log(`${id.padEnd(30)} ${c.score.title}`);
    return;
  }
  const emu = new MidiKeyboardEmulator(instrument);
  if (cmd === 'info') {
    console.log(`${emu.device.path}  →  Web MIDI input "${emu.device.portName}"`);
    return;
  }
  emu.open();
  try {
    await sleep(100);
    switch (cmd) {
      case 'note':
        await emu.playNote(parsePitch(args[0] ?? 'c4'), { velocity: args[1] ? Number(args[1]) : undefined, holdMs: args[2] ? Number(args[2]) : 400 });
        break;
      case 'chord': {
        const ms = flag(args, 'ms', 800)!;
        await emu.playChord(args.map(parsePitch), { holdMs: ms });
        break;
      }
      case 'scale': {
        const bpm = flag(args, 'bpm', 100)!;
        await emu.playScore(CURRICULUM_SCORES.get('u8-c-dur-rechts')!.score, { bpm });
        break;
      }
      case 'score': {
        const tempo = flag(args, 'tempo', 100)!;
        const offset = flag(args, 'offset', 0)!;
        const jitter = flag(args, 'jitter', 8)!;
        const countin = flag(args, 'countin', 0)!;
        const hi = args.indexOf('--hands');
        const hands = (hi >= 0 ? args.splice(hi, 2)[1] : 'both') as HandSel;
        const entry = CURRICULUM_SCORES.get(args[0] ?? '');
        if (!entry) throw new Error(`Unknown score "${args[0]}". See: npm run emulator -- scores`);
        const bpm = (entry.score.tempo * tempo) / 100;
        const lead = countin * entry.score.timeSig[0] * (4 / entry.score.timeSig[1]) * (60_000 / bpm);
        console.log(`${entry.score.title} at ${Math.round(bpm)} bpm on ${emu.device.portName}`);
        await emu.playScore(entry.score, { bpm, hands, jitterMs: jitter, offsetMs: () => offset, startAt: nowEpoch() + 100 + lead });
        break;
      }
      case 'sustain':
        emu.sustain(args[0] !== 'up');
        break;
      case 'idle':
        await sleep(Number(args[0] ?? 5) * 1000);
        break;
      default:
        throw new Error(`Unknown command "${cmd}".\n\n${HELP}`);
    }
    await sleep(50);
    console.log(`sent ${emu.stats.bytes} bytes (${emu.stats.noteOns} note-ons, ${emu.stats.activeSensing}× active sensing)`);
  } finally {
    emu.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  cli(process.argv.slice(2)).catch((err) => {
    console.error(String(err?.message ?? err));
    process.exit(1);
  });
}
