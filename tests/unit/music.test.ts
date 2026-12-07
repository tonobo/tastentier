import { describe, expect, it } from 'vitest';
import { chordSymbolName, diatonicInterval, noteName, pitchClassName, spell, vexKey } from '../../src/shared/music';
import { notesFromRaw, parseMidiMessage, type RawEvent } from '../../src/shared/midi';

describe('note naming', () => {
  it('uses H and B in German, B and B♭ in English', () => {
    expect(pitchClassName(71, 'de')).toBe('H');
    expect(pitchClassName(70, 'de')).toBe('B');
    expect(pitchClassName(71, 'en')).toBe('B');
    expect(pitchClassName(70, 'en')).toBe('B♭');
  });
  it('spells black keys by key signature', () => {
    expect(pitchClassName(66, 'de', 1)).toBe('Fis');
    expect(pitchClassName(66, 'de', -5)).toBe('Ges');
    expect(pitchClassName(63, 'de', 0)).toBe('Es');
    expect(pitchClassName(63, 'de', 3)).toBe('Dis');
    expect(pitchClassName(68, 'de', 0)).toBe('Gis');
    expect(pitchClassName(68, 'de', -3)).toBe('As');
    expect(pitchClassName(61, 'de', -1)).toBe('Cis');
  });
  it('writes octaves in Helmholtz (de) and scientific (en) notation', () => {
    expect(noteName(60, 'de')).toBe('c¹');
    expect(noteName(48, 'de')).toBe('c');
    expect(noteName(36, 'de')).toBe('C');
    expect(noteName(72, 'de')).toBe('c²');
    expect(noteName(59, 'de')).toBe('h');
    expect(noteName(60, 'en')).toBe('C4');
    expect(noteName(58, 'en')).toBe('B♭3');
  });
  it('builds VexFlow keys', () => {
    expect(vexKey(60)).toEqual({ key: 'c/4', acc: 0 });
    expect(vexKey(66, 1)).toEqual({ key: 'f#/4', acc: 1 });
    expect(vexKey(70, -1)).toEqual({ key: 'bb/4', acc: -1 });
    expect(spell(59)).toEqual({ letter: 6, acc: 0, octave: 3 });
  });
  it('translates chord symbols with the B/H trap', () => {
    expect(chordSymbolName('B7', 'de')).toBe('H7');
    expect(chordSymbolName('Bb', 'de')).toBe('B');
    expect(chordSymbolName('Bbm', 'de')).toBe('Bm');
    expect(chordSymbolName('F#m', 'de')).toBe('Fism');
    expect(chordSymbolName('Eb', 'de')).toBe('Es');
    expect(chordSymbolName('Bb', 'en')).toBe('B♭');
    expect(chordSymbolName('G7', 'de')).toBe('G7');
  });
  it('computes diatonic intervals', () => {
    expect(diatonicInterval(60, 62)).toBe(2);
    expect(diatonicInterval(60, 64)).toBe(3);
    expect(diatonicInterval(65, 60)).toBe(4);
    expect(diatonicInterval(60, 67)).toBe(5);
    expect(diatonicInterval(60, 72)).toBe(8);
  });
});

describe('MIDI parsing (device-agnostic)', () => {
  it('treats note-on with velocity 0 as note-off', () => {
    expect(parseMidiMessage([0x90, 60, 0])).toEqual({ type: 'off', pitch: 60, ch: 0 });
    expect(parseMidiMessage([0x90, 60, 77])).toEqual({ type: 'on', pitch: 60, vel: 77, ch: 0 });
    expect(parseMidiMessage([0x83, 60, 64])).toEqual({ type: 'off', pitch: 60, ch: 3 });
  });
  it('drops active sensing, clock and other system messages', () => {
    expect(parseMidiMessage([0xfe])).toBeNull();
    expect(parseMidiMessage([0xf8])).toBeNull();
    expect(parseMidiMessage([0xf0, 1, 2, 0xf7])).toBeNull();
    expect(parseMidiMessage([])).toBeNull();
  });
  it('parses pedals as control changes', () => {
    expect(parseMidiMessage([0xb0, 64, 127])).toEqual({ type: 'cc', cc: 64, value: 127, ch: 0 });
    expect(parseMidiMessage([0xb0, 67, 0])).toEqual({ type: 'cc', cc: 67, value: 0, ch: 0 });
  });
  it('reconstructs key and sounding durations including the sustain pedal', () => {
    const raw: RawEvent[] = [
      [0, 1, 60, 80], [100, 2, 64, 127], [200, 0, 60, 0], [300, 1, 62, 70], [400, 0, 62, 0], [900, 2, 64, 0], [1000, 1, 64, 60],
    ];
    const notes = notesFromRaw(raw);
    expect(notes).toHaveLength(3);
    expect(notes[0]).toMatchObject({ pitch: 60, t: 0, off: 200, soundOff: 900 });
    expect(notes[1]).toMatchObject({ pitch: 62, t: 300, off: 400, soundOff: 900 });
    expect(notes[2].off).toBeUndefined();
  });
  it('closes a note that is struck again without a release', () => {
    const notes = notesFromRaw([[0, 1, 60, 80], [500, 1, 60, 80], [700, 0, 60, 0]]);
    expect(notes.map((n) => n.off)).toEqual([500, 700]);
  });
});
