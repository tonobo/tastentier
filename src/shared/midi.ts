// MIDI byte parsing shared by the browser input layer, the MIDI keyboard emulator and tests.
// Device-agnostic: both Note-Off styles, any channel, running status, instruments without velocity.

export type MidiEvent =
  | { type: 'on'; pitch: number; vel: number; ch: number }
  | { type: 'off'; pitch: number; ch: number }
  | { type: 'cc'; cc: number; value: number; ch: number };

/**
 * Normalise one MIDI message.
 * - Both ways of releasing a key are a Note-Off: 0x8n and Note-On with velocity 0 (many digital pianos
 *   never send 0x8n).
 * - The channel is reported but never filtered: keyboards transmit on any of the 16 channels.
 * - Active Sensing (0xFE), clock and other system messages are dropped (null).
 */
export function parseMidiMessage(data: ArrayLike<number>): MidiEvent | null {
  if (!data || data.length === 0) return null;
  const status = data[0];
  if (status >= 0xf0) return null;
  const kind = status & 0xf0;
  const ch = status & 0x0f;
  if (kind === 0x90 && data.length >= 3) {
    const vel = data[2] & 0x7f;
    return vel === 0 ? { type: 'off', pitch: data[1] & 0x7f, ch } : { type: 'on', pitch: data[1] & 0x7f, vel, ch };
  }
  if (kind === 0x80 && data.length >= 3) return { type: 'off', pitch: data[1] & 0x7f, ch };
  if (kind === 0xb0 && data.length >= 3) return { type: 'cc', cc: data[1] & 0x7f, value: data[2] & 0x7f, ch };
  return null;
}

/** Number of data bytes that follow a channel status byte. */
function dataLength(status: number): number {
  const kind = status & 0xf0;
  return kind === 0xc0 || kind === 0xd0 ? 1 : 2;
}

/**
 * Stateful parser for a raw MIDI byte stream. Web MIDI normally hands over complete messages, but
 * some drivers and adapters pass several messages in one packet or use running status (the status
 * byte is left out while it stays the same). Realtime bytes (clock, Active Sensing) may appear
 * anywhere, even in the middle of a message, and SysEx is skipped.
 */
export class MidiStreamParser {
  private status = 0;
  private data: number[] = [];
  private inSysex = false;
  /** system and realtime bytes/messages that were skipped */
  dropped = 0;

  /** Feed bytes; returns the note and controller events they complete. */
  push(bytes: ArrayLike<number>): MidiEvent[] {
    const out: MidiEvent[] = [];
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i] & 0xff;
      if (b >= 0xf8) {
        this.dropped++; // realtime: does not touch running status
        continue;
      }
      if (b >= 0xf0) {
        // system common cancels running status; 0xF0 opens a SysEx that ends with 0xF7 or any status byte
        if (b !== 0xf7 || !this.inSysex) this.dropped++;
        this.inSysex = b === 0xf0;
        this.status = 0;
        this.data = [];
        continue;
      }
      if (b >= 0x80) {
        this.inSysex = false;
        this.status = b;
        this.data = [];
        continue;
      }
      if (this.inSysex || !this.status) continue; // SysEx payload or data without a status
      this.data.push(b);
      if (this.data.length >= dataLength(this.status)) {
        const ev = parseMidiMessage([this.status, ...this.data]);
        if (ev) out.push(ev);
        this.data = []; // the status stays: running status
      }
    }
    return out;
  }

  reset(): void {
    this.status = 0;
    this.data = [];
    this.inSysex = false;
  }
}

/**
 * Does an instrument send touch (velocity)? Keyboards without velocity-sensitive keys – or with the
 * touch response switched to "fixed" – send the same value for every note.
 * - 'sensitive' as soon as three different values were seen,
 * - 'fixed' after `minNotes` notes that all carry one value,
 * - 'unknown' otherwise.
 */
export type VelocitySensitivity = 'sensitive' | 'fixed' | 'unknown';
export const VELOCITY_DETECT_NOTES = 16;

/** The verdict from the number of different velocity values among `notes` notes. */
export function velocityVerdict(distinct: number, notes: number, minNotes = VELOCITY_DETECT_NOTES): VelocitySensitivity {
  if (distinct >= 3) return 'sensitive';
  if (distinct === 1 && notes >= minNotes) return 'fixed';
  return 'unknown';
}

export function detectVelocitySensitivity(velocities: number[], minNotes = VELOCITY_DETECT_NOTES): VelocitySensitivity {
  return velocityVerdict(new Set(velocities).size, velocities.length, minNotes);
}

/**
 * Can touch be judged from the notes of one recording? Not when every note arrived with the same
 * velocity (instrument without touch response, or keys clicked on the screen).
 */
export function velocityMeasurable(velocities: number[]): boolean {
  return velocities.length < 4 || new Set(velocities).size > 1;
}

export const CC_SUSTAIN = 64;
export const CC_SOSTENUTO = 66;
export const CC_SOFT = 67;

/** Compact raw event stored with every attempt: [timeMs, kind, a, b]. kind: 1 on, 0 off, 2 cc. */
export type RawEvent = [number, 0 | 1 | 2, number, number];

export interface PlayedNote {
  pitch: number;
  /** ms relative to beat 0 */
  t: number;
  vel: number;
  /** key release time (ms), undefined while still held at the end of the recording */
  off?: number;
  /** release time taking the sustain pedal into account */
  soundOff?: number;
  /** the key was released while the sustain pedal was down and the pedal was not lifted before the recording ended: still sounding */
  sustained?: boolean;
}

/** Convert the raw event log into played notes with key and sounding durations. */
export function notesFromRaw(events: RawEvent[]): PlayedNote[] {
  const sorted = [...events].sort((a, b) => a[0] - b[0]);
  const notes: PlayedNote[] = [];
  const open = new Map<number, PlayedNote>();
  let pedal = false;
  let pedalHeld: PlayedNote[] = [];
  for (const [t, kind, a, b] of sorted) {
    if (kind === 1) {
      const prev = open.get(a);
      if (prev && prev.off === undefined) {
        prev.off = t;
        prev.soundOff = t;
      }
      const n: PlayedNote = { pitch: a, t, vel: b };
      notes.push(n);
      open.set(a, n);
    } else if (kind === 0) {
      const n = open.get(a);
      if (n && n.off === undefined) {
        n.off = t;
        if (pedal) pedalHeld.push(n);
        else n.soundOff = t;
        open.delete(a);
      }
    } else if (kind === 2 && a === CC_SUSTAIN) {
      const down = b >= 64;
      if (pedal && !down) {
        for (const n of pedalHeld) if (n.soundOff === undefined) n.soundOff = t;
        pedalHeld = [];
      }
      pedal = down;
    }
  }
  // released under the pedal, pedal never lifted: the note rings to the end of the recording
  for (const n of pedalHeld) if (n.soundOff === undefined) n.sustained = true;
  return notes;
}

/** A stretch of time with the sustain pedal down (ms, same time base as the raw events). */
export interface PedalInterval {
  down: number;
  /** null: still down when the recording ended */
  up: number | null;
}

/** Did the recording contain any sustain pedal message? (A keyboard without a pedal never sends one.) */
export function hasPedalEvents(events: RawEvent[]): boolean {
  return events.some((e) => e[1] === 2 && e[2] === CC_SUSTAIN);
}

/** The stretches with the sustain pedal down (CC 64 ≥ 64 = down; half pedal counts as up). */
export function pedalIntervals(events: RawEvent[]): PedalInterval[] {
  const out: PedalInterval[] = [];
  let open: PedalInterval | null = null;
  for (const [t, kind, a, b] of [...events].sort((x, y) => x[0] - y[0])) {
    if (kind !== 2 || a !== CC_SUSTAIN) continue;
    const down = b >= 64;
    if (down && !open) {
      open = { down: t, up: null };
      out.push(open);
    } else if (!down && open) {
      open.up = t;
      open = null;
    }
  }
  return out;
}
