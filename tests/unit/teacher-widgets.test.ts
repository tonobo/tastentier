// Teacher chat widgets without a database: note parsing of show_keyboard, score excerpts, the practice deep link
// (link builder and the presets the practice page reads back), the keyboard figure and the stub's widget calls.

import { describe, expect, it } from 'vitest';
import { getScore, CURRICULUM_SCORES } from '../../src/shared/curriculum';
import { excerptScore, playedLoop, writtenBarCount } from '../../src/shared/excerpt';
import { translator } from '../../src/shared/i18n/core';
import { fittedRange, parseNoteInput, parseNotesInput, NoteInputError } from '../../src/shared/noteInput';
import { parseScoreText } from '../../src/shared/parser';
import { measureCount } from '../../src/shared/score';
import type { ChatWidget } from '../../src/shared/teacherChat';
import { changeMsg } from '../../src/server/teacher/changes';
import { learnerMessage, stubWidgets, STUB_PIECE } from '../../src/server/teacher/stub-widgets';
import { ToolInputError } from '../../src/server/teacher/toolkit';
import { widgetToolMsg } from '../../src/server/teacher/widget-tools';
import { practicePresets } from '../../src/web/pages/practiceFlow';
import { keyboardFigureOf, practiceHref } from '../../src/web/teacher/widgets/links';
import { widgetMsg } from '../../src/web/teacher/widgets/widgets.i18n';

describe('note names in show_keyboard', () => {
  it('reads MIDI numbers, scientific names, the text format and German display names', () => {
    expect(parseNoteInput(60)).toBe(60);
    expect(parseNoteInput('60')).toBe(60);
    expect(parseNoteInput('C4')).toBe(60);
    expect(parseNoteInput('c4')).toBe(60);
    expect(parseNoteInput('F#4')).toBe(66);
    expect(parseNoteInput('F♯4')).toBe(66);
    expect(parseNoteInput('Bb3')).toBe(58);
    expect(parseNoteInput('B♭3')).toBe(58);
    expect(parseNoteInput('B4')).toBe(71);
    expect(parseNoteInput('H4')).toBe(71);
    expect(parseNoteInput('A0')).toBe(21);
    expect(parseNoteInput('C8')).toBe(108);
    // text format: c' = middle C, b = B flat, h = B natural
    expect(parseNoteInput("c'")).toBe(60);
    expect(parseNoteInput("fis'")).toBe(66);
    expect(parseNoteInput("es''")).toBe(75);
    expect(parseNoteInput('h')).toBe(59);
    expect(parseNoteInput('b')).toBe(58);
    expect(parseNoteInput('c,')).toBe(36);
    // German display (Helmholtz): c¹, great octave with a capital, contra octave with a subscript
    expect(parseNoteInput('c¹')).toBe(60);
    expect(parseNoteInput('h¹')).toBe(71);
    expect(parseNoteInput('g²')).toBe(79);
    expect(parseNoteInput('c')).toBe(48);
    expect(parseNoteInput('C')).toBe(36);
    expect(parseNoteInput('Fis')).toBe(42);
    expect(parseNoteInput('C₁')).toBe(24);
  });
  it('rejects what is not a key of the piano', () => {
    for (const bad of ['', 'x', 'C9', 'A-1', '20', '109', 'cis5x', "C'", 'c₁', 17.5]) expect(parseNoteInput(bad as string)).toBeNull();
    expect(() => parseNotesInput(['C4', 'Q', 200])).toThrow(NoteInputError);
    try {
      parseNotesInput(['C4', 'Q']);
    } catch (e) {
      expect((e as NoteInputError).tokens).toEqual(['Q']);
      expect((e as Error).message).toMatch(/"Q"/);
    }
  });
  it('fits a keyboard range of at least an octave around the notes, on white keys', () => {
    expect(fittedRange([60, 62, 64, 65, 67])).toEqual([60, 71]);
    expect(fittedRange([66])).toEqual([65, 76]);
    expect(fittedRange([48, 67])).toEqual([48, 71]);
    expect(fittedRange([21])[0]).toBe(21);
    expect(fittedRange([108])[1]).toBe(108);
  });
});

describe('score excerpts', () => {
  const haenschen = getScore('u4-haenschen')!;
  it('cuts the printed bars out of a piece, optionally one hand', () => {
    expect(writtenBarCount(haenschen)).toBe(8);
    const ex = excerptScore(haenschen, 7, 8);
    expect(measureCount(ex)).toBe(2);
    expect(ex.notes.length).toBeGreaterThan(0);
    expect(Math.min(...ex.notes.map((n) => n.start))).toBe(0);
    const left = excerptScore(haenschen, 7, 8, 'left');
    expect(left.notes.every((n) => n.hand === 'L')).toBe(true);
    expect(left.notes.length).toBeGreaterThan(0);
    expect(left.notes.length).toBeLessThan(ex.notes.length);
    expect(() => excerptScore(haenschen, 8, 9)).toThrow(RangeError);
    expect(() => excerptScore(haenschen, 3, 2)).toThrow(RangeError);
  });
  it('counts bars as printed in pieces with repeat signs', () => {
    const score = parseScoreText("R: |: c'4 d' e' f' | g'1 :| a'1 |", { id: 'rep', title: 'Rep' });
    expect(measureCount(score)).toBe(5); // played: 1 2 1 2 3
    expect(writtenBarCount(score)).toBe(3);
    const ex = excerptScore(score, 3, 3);
    expect(ex.notes.map((n) => n.pitch)).toEqual([69]);
    expect(ex.repeats).toBeUndefined();
    // the loop of bar 3 on the practice page is the fifth played measure
    expect(playedLoop(score, 3, 3)).toEqual([4, 4]);
    expect(playedLoop(score, 1, 2)).toEqual([0, 1]);
    expect(playedLoop(score, 2, 99)).toEqual([1, 4]);
  });
  it('keeps the pickup only when the excerpt starts with it', () => {
    const withPickup = [...CURRICULUM_SCORES.values()].map((c) => c.score).find((s) => (s.pickup ?? 0) > 0 && !s.repeats && writtenBarCount(s) >= 3);
    expect(withPickup).toBeDefined();
    expect(excerptScore(withPickup!, 1, 2).pickup).toBe(withPickup!.pickup);
    expect(excerptScore(withPickup!, 2, 3).pickup).toBeUndefined();
  });
});

describe('practice deep link', () => {
  const haenschen = getScore('u4-haenschen')!;
  const w: Extract<ChatWidget, { type: 'practice' }> = {
    type: 'practice', target: { kind: 'piece', scoreId: 'u4-haenschen' }, hand: 'left', fromBar: 7, toBar: 8, tempoPercent: 60, mode: 'play', label: 'Takt 7–8 links üben',
  };
  it('builds the URL of the practice page with the presets', () => {
    expect(practiceHref(w)).toBe('/ueben/u4-haenschen?mode=play&hands=L&bars=7-8&tempo=60&preset=teacher');
    expect(practiceHref({ ...w, hand: 'both', fromBar: 3, toBar: 3, mode: 'learn', tempoPercent: undefined })).toBe('/ueben/u4-haenschen?mode=learn&bars=3&preset=teacher');
    expect(practiceHref({ type: 'practice', target: { kind: 'lesson', lessonId: 'u3-c-lage-links' }, label: 'x' })).toBe('/lernpfad/u3-c-lage-links');
    expect(practiceHref({ type: 'practice', target: { kind: 'trainer', trainer: 'sightread' }, label: 'x' })).toBe('/trainer/blattspiel');
    expect(practiceHref({ type: 'practice', target: { kind: 'trainer', trainer: 'reading' }, label: 'x' })).toBe('/trainer/noten');
  });
  it('round-trips: the practice page reads back exactly the presets of the button', () => {
    const url = new URL(practiceHref(w), 'http://x');
    const p = practicePresets(url.searchParams, haenschen);
    expect(p).toEqual({ mode: 'play', hands: 'L', tempoPct: 60, bars: [7, 8], loop: [6, 7], aidsOff: false, fromTeacher: true });
  });
  it('keeps the links of plan and tips working (played measures, von/bis)', () => {
    const p = practicePresets(new URLSearchParams('modus=lern&tempo=80&von=4&bis=2&haende=R&hilfen=aus'), haenschen);
    expect(p).toEqual({ mode: 'learn', hands: 'R', tempoPct: 80, loop: [1, 3], aidsOff: true, fromTeacher: false });
    expect(practicePresets(new URLSearchParams('von=3'), haenschen).loop).toEqual([2, 7]);
    // the English names give the same presets as the older ones
    expect(practicePresets(new URLSearchParams('mode=learn&tempo=80&von=4&bis=2&hands=R&hilfen=aus'), haenschen)).toEqual(p);
    expect(practicePresets(new URLSearchParams('vorgabe=lehrer&takt=3'), haenschen)).toEqual({ aidsOff: false, fromTeacher: false });
    expect(practicePresets(new URLSearchParams(''), haenschen)).toEqual({ aidsOff: false, fromTeacher: false });
  });
  it('ignores presets that do not fit the piece', () => {
    const p = practicePresets(new URLSearchParams('tempo=300&bars=12-40&hands=X&mode=foo'), haenschen);
    expect(p.tempoPct).toBeUndefined();
    expect(p.hands).toBeUndefined();
    expect(p.mode).toBeUndefined();
    expect(p.bars).toEqual([8, 8]);
    const oneHand = parseScoreText("R: c'4 d' e' f' |", { id: 'one', title: 'One' });
    expect(practicePresets(new URLSearchParams('hands=L'), oneHand).hands).toBeUndefined();
    // bars as printed with repeats: bar 3 is the fifth played measure
    const rep = parseScoreText("R: |: c'4 d' e' f' | g'1 :| a'1 |", { id: 'rep', title: 'Rep' });
    expect(practicePresets(new URLSearchParams('bars=3'), rep).loop).toEqual([4, 4]);
  });
});

describe('keyboard widget as a lesson figure', () => {
  it('marks the keys in the colour of the hand with finger numbers', () => {
    const fig = keyboardFigureOf({ type: 'keyboard', notes: [48, 50, 52, 53, 55], fingers: [5, 4, 3, 2, 1], hand: 'left', caption: 'C-Lage links' });
    expect(fig.from).toBe(48);
    expect(fig.to).toBe(59);
    expect(fig.keys.map((k) => [k.pitch, k.label, k.group, k.hand])).toEqual([[48, '5', 2, 'L'], [50, '4', 2, 'L'], [52, '3', 2, 'L'], [53, '2', 2, 'L'], [55, '1', 2, 'L']]);
    expect(fig.caption).toBe('C-Lage links');
  });
  it('widens a given range to cover every key and to start and end on white keys', () => {
    const fig = keyboardFigureOf({ type: 'keyboard', notes: [61, 73], range: [62, 70] });
    expect(fig.from).toBe(60);
    expect(fig.to).toBe(74);
    expect(fig.keys.every((k) => k.label === undefined && k.hand === undefined && k.group === 1)).toBe(true);
  });
});

describe('stub widgets', () => {
  const run = async (message: string, fail?: string) => {
    const calls: [string, any][] = [];
    await stubWidgets(message, async (name, args) => {
      if (name === fail) throw new ToolInputError('nope');
      calls.push([name, args]);
      return {};
    }, 'de');
    return calls;
  };
  it('shows the C position on the keyboard', async () => {
    const calls = await run('Wie lege ich die Hand in die C-Lage?');
    expect(calls).toEqual([['show_keyboard', expect.objectContaining({ notes: ["c'", "d'", "e'", "f'", "g'"], fingers: [1, 2, 3, 4, 5], hand: 'right' })]]);
  });
  it('shows the named bars and a button to practise them', async () => {
    const calls = await run('Takt 7–8 links ist schwer');
    expect(calls.map((c) => c[0])).toEqual(['show_score_excerpt', 'suggest_practice']);
    expect(calls[0][1]).toEqual({ score_id: STUB_PIECE, from_bar: 7, to_bar: 8, hand: 'left' });
    expect(calls[1][1]).toMatchObject({ target: 'piece', id: STUB_PIECE, from_bar: 7, to_bar: 8, hand: 'left', mode: 'play' });
    expect((await run('Takte 3 bis 4'))[0][1]).toEqual({ score_id: STUB_PIECE, from_bar: 3, to_bar: 4 });
    expect(await run('Wie geht es dir?')).toEqual([]);
  });
  it('carries on when a tool refuses the input', async () => {
    expect((await run('Takt 99', 'show_score_excerpt')).map((c) => c[0])).toEqual(['suggest_practice']);
  });
  it('reads the learner message after the context block', () => {
    expect(learnerMessage('<context>\nTakt 3\n</context>\n\nC-Lage?')).toBe('\n\nC-Lage?');
    expect(learnerMessage('C-Lage?')).toBe('C-Lage?');
  });
});

describe('bilingual texts of the widgets and the change log', () => {
  const placeholders = (s: unknown) => (typeof s === 'string' ? [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort() : []);
  it.each([['widgetMsg', widgetMsg], ['widgetToolMsg', widgetToolMsg], ['changeMsg', changeMsg]] as const)('%s: German and English line up', (_n, bundle) => {
    expect(Object.keys(bundle.en).sort()).toEqual(Object.keys(bundle.de).sort());
    for (const k of Object.keys(bundle.de)) expect(placeholders((bundle.en as Record<string, unknown>)[k]), k).toEqual(placeholders((bundle.de as Record<string, unknown>)[k]));
  });
  it('words a change for the learner', () => {
    expect(translator(changeMsg, 'de')('focus', { until: '14. Dezember', what: 'x' })).toBe('Fokus bis 14. Dezember: x');
    expect(translator(changeMsg, 'en')('tempo', { until: '14 December', piece: 'x', pct: 70 })).toBe('Practice tempo for x until 14 December: 70%');
  });
});
