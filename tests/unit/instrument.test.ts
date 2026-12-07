// Device-agnostic MIDI: any keyboard or digital piano, with or without touch response, any key count.
import { describe, expect, it } from 'vitest';
import { LESSONS } from '../../src/shared/curriculum';
import { dynamicsReport } from '../../src/shared/engine/dynamics';
import { scorePlay, timeNotes } from '../../src/shared/engine/play';
import { MidiStreamParser, detectVelocitySensitivity, notesFromRaw, parseMidiMessage, velocityMeasurable, velocityVerdict, type RawEvent } from '../../src/shared/midi';
import { parseScoreText } from '../../src/shared/parser';
import { selectNotes } from '../../src/shared/score';
import { DEFAULT_SETTINGS, KEYBOARD_SIZES, hasVelocity, instrumentRange, mergeSettings, pitchesOutOfRange, velocityOverride } from '../../src/shared/settings';
import { TEACHER_SYSTEM_PROMPT, teacherSystemPrompt } from '../../src/server/teacher/prompt';
import { instrumentSummary } from '../../src/server/teacher/toolkit';
import { keyboardRange } from '../../src/web/lib/keyboardRange';
import { isThrough, pickPorts } from '../../src/web/midi/ports';

describe('MIDI messages of different instruments', () => {
  it('accepts both note-off styles on any channel', () => {
    for (let ch = 0; ch < 16; ch++) {
      expect(parseMidiMessage([0x90 | ch, 61, 100])).toEqual({ type: 'on', pitch: 61, vel: 100, ch });
      expect(parseMidiMessage([0x80 | ch, 61, 64])).toEqual({ type: 'off', pitch: 61, ch });
      expect(parseMidiMessage([0x80 | ch, 61, 0])).toEqual({ type: 'off', pitch: 61, ch });
      expect(parseMidiMessage([0x90 | ch, 61, 0])).toEqual({ type: 'off', pitch: 61, ch });
      expect(parseMidiMessage([0xb0 | ch, 64, 127])).toEqual({ type: 'cc', cc: 64, value: 127, ch });
    }
  });

  it('ignores channel messages the app has no use for', () => {
    expect(parseMidiMessage([0xe0, 0, 64])).toBeNull(); // pitch bend
    expect(parseMidiMessage([0xc0, 5])).toBeNull(); // program change
    expect(parseMidiMessage([0xd0, 90])).toBeNull(); // channel pressure
    expect(parseMidiMessage([0xa0, 60, 90])).toBeNull(); // poly aftertouch
  });
});

describe('MidiStreamParser', () => {
  it('parses complete messages like parseMidiMessage', () => {
    const p = new MidiStreamParser();
    expect(p.push([0x90, 60, 80])).toEqual([{ type: 'on', pitch: 60, vel: 80, ch: 0 }]);
    expect(p.push([0x80, 60, 64])).toEqual([{ type: 'off', pitch: 60, ch: 0 }]);
    expect(p.push(new Uint8Array([0xb2, 64, 127]))).toEqual([{ type: 'cc', cc: 64, value: 127, ch: 2 }]);
  });

  it('handles running status, also across packets', () => {
    const p = new MidiStreamParser();
    // one status byte, three notes; the third one is a release (velocity 0)
    expect(p.push([0x91, 60, 70, 64, 71, 60, 0])).toEqual([
      { type: 'on', pitch: 60, vel: 70, ch: 1 }, { type: 'on', pitch: 64, vel: 71, ch: 1 }, { type: 'off', pitch: 60, ch: 1 },
    ]);
    // the next packet starts with data bytes
    expect(p.push([67, 90])).toEqual([{ type: 'on', pitch: 67, vel: 90, ch: 1 }]);
    // a message split over two packets
    expect(p.push([64])).toEqual([]);
    expect(p.push([0])).toEqual([{ type: 'off', pitch: 64, ch: 1 }]);
  });

  it('lets realtime bytes pass anywhere without breaking a message', () => {
    const p = new MidiStreamParser();
    expect(p.push([0xfe, 0x90, 0xf8, 60, 0xfe, 77, 0xfe])).toEqual([{ type: 'on', pitch: 60, vel: 77, ch: 0 }]);
    expect(p.dropped).toBe(4);
    expect(p.push([62, 0xfe, 50])).toEqual([{ type: 'on', pitch: 62, vel: 50, ch: 0 }]); // running status survives realtime
    expect(p.push([0xfe])).toEqual([]);
    expect(p.dropped).toBe(6);
  });

  it('several messages in one packet, mixed kinds', () => {
    const p = new MidiStreamParser();
    expect(p.push([0x90, 60, 80, 0xb0, 64, 127, 0x80, 60, 0, 0xc0, 5, 0x90, 62, 1])).toEqual([
      { type: 'on', pitch: 60, vel: 80, ch: 0 }, { type: 'cc', cc: 64, value: 127, ch: 0 }, { type: 'off', pitch: 60, ch: 0 }, { type: 'on', pitch: 62, vel: 1, ch: 0 },
    ]);
  });

  it('skips SysEx and system common; they end running status', () => {
    const p = new MidiStreamParser();
    expect(p.push([0x90, 60, 80, 0xf0, 0x43, 0x10, 60, 80, 0xf7, 61, 80])).toEqual([{ type: 'on', pitch: 60, vel: 80, ch: 0 }]);
    expect(p.push([0x90, 61, 80])).toEqual([{ type: 'on', pitch: 61, vel: 80, ch: 0 }]);
    expect(p.push([0xf2, 1, 2, 62, 80])).toEqual([]); // song position, then orphaned data bytes
    p.reset();
    expect(p.push([60, 80])).toEqual([]); // data without status
  });

  it('a 0x80 keyboard gives the same played notes as a note-on-zero piano', () => {
    const feed = (bytes: number[][]): RawEvent[] => {
      const p = new MidiStreamParser();
      const raw: RawEvent[] = [];
      bytes.forEach((b, i) => {
        for (const e of p.push(b)) raw.push(e.type === 'on' ? [i * 100, 1, e.pitch, e.vel] : e.type === 'off' ? [i * 100, 0, e.pitch, 0] : [i * 100, 2, e.cc, e.value]);
      });
      return raw;
    };
    const piano = notesFromRaw(feed([[0x90, 60, 80], [0x90, 60, 0], [0x90, 62, 80], [0x90, 62, 0]]));
    const keyboard = notesFromRaw(feed([[0x93, 60, 80], [0x83, 60, 64], [0x93, 62, 80], [0x83, 62, 64]]));
    expect(keyboard).toEqual(piano);
    expect(keyboard.map((n) => n.off)).toEqual([100, 300]);
  });
});

describe('touch response detection', () => {
  it('needs enough notes to call an instrument fixed', () => {
    expect(detectVelocitySensitivity([])).toBe('unknown');
    expect(detectVelocitySensitivity(Array(15).fill(100))).toBe('unknown');
    expect(detectVelocitySensitivity(Array(16).fill(100))).toBe('fixed');
    expect(detectVelocitySensitivity(Array(40).fill(64))).toBe('fixed');
  });
  it('sees touch as soon as three different values arrive', () => {
    expect(detectVelocitySensitivity([70, 71])).toBe('unknown');
    expect(detectVelocitySensitivity([70, 71, 70, 72])).toBe('sensitive');
    expect(detectVelocitySensitivity([...Array(30).fill(100), 99, 98])).toBe('sensitive');
    // two values (e.g. a keyboard with a loud/soft switch) stay undecided
    expect(detectVelocitySensitivity([...Array(20).fill(100), ...Array(20).fill(60)])).toBe('unknown');
    expect(velocityVerdict(1, 16)).toBe('fixed');
    expect(velocityVerdict(3, 3)).toBe('sensitive');
  });
  it('one recording: not measurable when every note has the same velocity', () => {
    expect(velocityMeasurable([100, 100, 100, 100])).toBe(false);
    expect(velocityMeasurable([100, 100, 100, 99])).toBe(true);
    expect(velocityMeasurable([100, 100])).toBe(true); // too few notes to tell
    expect(velocityMeasurable([])).toBe(true);
  });
});

describe('instrument profile in the settings', () => {
  it('defaults to a full keyboard with automatic touch detection and keeps old stored settings valid', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ instrumentLow: 21, instrumentHigh: 108, velocityMode: 'auto', velocityDetected: null });
    const old = mergeSettings({ naming: 'en', name: 'Mira' });
    expect(old).toMatchObject({ naming: 'en', name: 'Mira', instrumentLow: 21, instrumentHigh: 108, velocityMode: 'auto' });
    expect(instrumentRange(old)).toEqual({ low: 21, high: 108, keys: 88 });
  });
  it('knows the usual keyboard sizes', () => {
    for (const k of KEYBOARD_SIZES) expect(k.high - k.low + 1).toBe(k.keys);
    expect(KEYBOARD_SIZES.map((k) => k.keys)).toEqual([25, 32, 37, 49, 61, 73, 76, 88]);
    for (const k of KEYBOARD_SIZES) expect(k.low <= 60 && k.high >= 72).toBe(true); // middle C and the octave above exist everywhere
  });
  it('is robust against swapped or broken values', () => {
    expect(instrumentRange({ instrumentLow: 96, instrumentHigh: 36 })).toEqual({ low: 36, high: 96, keys: 61 });
    expect(instrumentRange({ instrumentLow: NaN, instrumentHigh: 500 })).toEqual({ low: 21, high: 127, keys: 107 });
    expect(instrumentRange({})).toEqual({ low: 21, high: 108, keys: 88 });
  });
  it('finds the pitches an instrument does not have', () => {
    expect(pitchesOutOfRange([60, 62, 64], { low: 48, high: 72 })).toEqual([]);
    expect(pitchesOutOfRange([36, 60, 84, 36, 43], { low: 48, high: 72 })).toEqual([36, 43, 84]);
  });
  it('touch: manual switch wins, otherwise the detection', () => {
    expect(hasVelocity({ velocityMode: 'auto', velocityDetected: null })).toBe(true);
    expect(hasVelocity({ velocityMode: 'auto', velocityDetected: 'fixed' })).toBe(false);
    expect(hasVelocity({ velocityMode: 'on', velocityDetected: 'fixed' })).toBe(true);
    expect(hasVelocity({ velocityMode: 'off', velocityDetected: 'sensitive' })).toBe(false);
    expect(velocityOverride({ velocityMode: 'auto' })).toBeUndefined();
    expect(velocityOverride({ velocityMode: 'on' })).toBe(true);
    expect(velocityOverride({ velocityMode: 'off' })).toBe(false);
  });
  it('is summarised for the teacher', () => {
    expect(instrumentSummary(DEFAULT_SETTINGS)).toEqual({ keys: 88, range: 'A₂ to c⁵', touch_sensitive: 'unknown so far' });
    // the range is named the way the learner names notes
    expect(instrumentSummary({ ...DEFAULT_SETTINGS, naming: 'en' }).range).toBe('A0 to C8');
    const small = instrumentSummary({ ...DEFAULT_SETTINGS, instrumentLow: 36, instrumentHigh: 84, velocityDetected: 'fixed' });
    expect(small.keys).toBe(49);
    expect(small.touch_sensitive).toMatch(/^no .*cannot be measured/);
    expect(instrumentSummary({ ...DEFAULT_SETTINGS, velocityMode: 'on', velocityDetected: 'fixed' }).touch_sensitive).toMatch(/^yes/);
  });
});

describe('evaluation without touch response', () => {
  const score = parseScoreText("R: c'4 d' e' f' | c'4 d' e' f'\nD: f:1 | p:1");
  it('dynamics are "not measurable" instead of failed when every note has one velocity', () => {
    const r = dynamicsReport(score, score.notes.map((_, idx) => ({ idx, vel: 100 })))!;
    expect(r).toMatchObject({ measurable: false, contrast: null, loud: 100, quiet: 100 });
  });
  it('the manual switch overrides the data in both directions', () => {
    const contrast = score.notes.map((_, idx) => ({ idx, vel: idx < 4 ? 90 : 50 }));
    expect(dynamicsReport(score, contrast)).toMatchObject({ measurable: true, contrast: true });
    expect(dynamicsReport(score, contrast, { velocity: false })).toMatchObject({ measurable: false, contrast: null });
    expect(dynamicsReport(score, score.notes.map((_, idx) => ({ idx, vel: 100 })), { velocity: true })).toMatchObject({ measurable: true, contrast: false });
  });
  it('play scoring: no evenness and no ghost notes from a fixed velocity', () => {
    const expected = timeNotes(selectNotes(score), 600);
    // a keyboard that sends velocity 20 for everything, played short: these are real notes, not brushed keys
    const fixed = expected.map((e) => ({ pitch: e.pitch, t: e.timeMs, vel: 20, off: e.timeMs + 60 }));
    const wrong = { pitch: 80, t: 300, vel: 20, off: 350 };
    const r = scorePlay(expected, [...fixed, wrong], { beatMs: 600 });
    expect(r.counts.perfekt).toBe(8);
    expect(r).toMatchObject({ velocityMean: 20, velocityStd: null, ghostNotes: 0, wrongNotes: 1 });
    expect(r.byHand.R).toMatchObject({ velocityMean: 20, velocityStd: null });
    // with touch the same soft short extra key is a ghost note
    const touch = expected.map((e, i) => ({ pitch: e.pitch, t: e.timeMs, vel: 60 + i, off: e.timeMs + 300 }));
    const t = scorePlay(expected, [...touch, wrong], { beatMs: 600 });
    expect(t).toMatchObject({ ghostNotes: 1, wrongNotes: 0 });
    expect(t.velocityStd).toBeGreaterThan(0);
  });
});

describe('choosing MIDI ports', () => {
  const through = { id: 't', name: 'Midi Through Port-0' };
  const piano = { id: 'a', name: 'Digital Piano' };
  const ctrl = { id: 'b', name: 'Launchkey Mini MK3 MIDI' };
  it('automatic: every real instrument, never a loopback port, no brand preferred', () => {
    expect(pickPorts([through, ctrl, piano], 'auto')).toEqual({ ports: [ctrl, piano], missing: false });
    expect(pickPorts([through], 'auto')).toEqual({ ports: [], missing: false });
    expect(isThrough('Midi Through Port-0')).toBe(true);
    expect(isThrough('Digital Piano')).toBe(false);
  });
  it('remembers the device by name, even when its port id changes', () => {
    expect(pickPorts([through, ctrl, { id: 'new-id', name: 'Digital Piano' }], 'Digital Piano').ports).toEqual([{ id: 'new-id', name: 'Digital Piano' }]);
    // a loopback port can be chosen on purpose
    expect(pickPorts([through, ctrl], 'Midi Through Port-0').ports).toEqual([through]);
  });
  it('still understands a choice stored as port id by an older version', () => {
    expect(pickPorts([through, ctrl, piano], 'a')).toEqual({ ports: [piano], missing: false });
  });
  it('falls back to automatic while the remembered device is unplugged', () => {
    expect(pickPorts([through, ctrl], 'Digital Piano')).toEqual({ ports: [ctrl], missing: true });
  });
});

describe('on-screen keyboard range', () => {
  it('pads around the piece on a full keyboard as before', () => {
    expect(keyboardRange([])).toEqual({ from: 48, to: 84 });
    const r = keyboardRange([60, 67]);
    expect(r.to - r.from).toBeGreaterThanOrEqual(30);
    expect(keyboardRange([60, 67], 2, { low: 21, high: 108 })).toEqual(r);
  });
  it('does not show keys a small keyboard does not have, unless the piece needs them', () => {
    expect(keyboardRange([60, 67], 2, { low: 48, high: 72 })).toEqual({ from: 48, to: 72 });
    const wide = keyboardRange([36, 67], 2, { low: 48, high: 72 });
    expect(wide).toEqual({ from: 36, to: 69 });
  });
});

describe('nothing is tailored to one instrument or person', () => {
  const BRANDS = /\b(Yamaha|Roland|Casio|Kawai|Korg|Steinway|Bechstein)\b/i;
  it('lesson texts', () => {
    for (const l of LESSONS) expect(`${l.title} ${l.text}`, l.id).not.toMatch(BRANDS);
  });
  it('teacher prompt: generic learner, instrument from the profile', () => {
    expect(TEACHER_SYSTEM_PROMPT).not.toMatch(BRANDS);
    expect(TEACHER_SYSTEM_PROMPT).toMatch(/get_profile/);
    expect(TEACHER_SYSTEM_PROMPT).toMatch(/whether the instrument sends touch/);
    expect(TEACHER_SYSTEM_PROMPT).toMatch(/inside the range of the instrument/);
    expect(teacherSystemPrompt('de')).not.toMatch(BRANDS);
  });
});
