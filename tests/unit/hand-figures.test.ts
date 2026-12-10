// Hand diagrams in lesson texts (```tastatur with `rechts:` / `links:`), the beginner content that uses them,
// and the road to the songs on the learning path.

import { describe, expect, it } from 'vitest';
import { getCurriculumScore, getLesson, LESSONS, songRoad, songsOf, upcomingSongs, UNITS } from '../../src/shared/curriculum';
import { resolveLessonEn } from '../../src/shared/curriculum/build';
import { layoutScore } from '../../src/shared/layout';
import { parseTastaturBlock, splitLessonText, type KeyboardFigure } from '../../src/shared/lessonBlocks';

const keyboards = (text: string): KeyboardFigure[] =>
  splitLessonText(text).flatMap((s) => (s.kind === 'tastatur' && s.figure ? [s.figure] : []));
const handsOf = (fig: KeyboardFigure, hand: 'R' | 'L') => fig.keys.filter((k) => k.hand === hand).map((k) => [k.pitch, k.label]);

describe('hand diagrams', () => {
  it('parses right and left hand keys with finger numbers', () => {
    const fig = parseTastaturBlock("von: c\nbis: c''\nlinks: c=5 g=1\nrechts: c'=1 g'=5\nnamen: oktave");
    expect(fig.keys).toEqual([
      { pitch: 48, label: '5', group: 2, hand: 'L' },
      { pitch: 55, label: '1', group: 2, hand: 'L' },
      { pitch: 60, label: '1', group: 1, hand: 'R' },
      { pitch: 67, label: '5', group: 1, hand: 'R' },
    ]);
    expect(fig.names).toBe('oktave');
    // the plain colour lines stay as they were: no hand
    expect(parseTastaturBlock("tasten: c'\ntasten2: d'").keys.every((k) => k.hand === undefined)).toBe(true);
  });

  it('names the new keys in its error messages', () => {
    expect(() => parseTastaturBlock('hand: c')).toThrow(/rechts, links/);
    expect(() => parseTastaturBlock('hand: c', 'en')).toThrow(/rechts, links/);
    expect(() => parseTastaturBlock("rechts: x9")).toThrow(/rechts/);
  });

  it('keeps finger numbers in English figures and refuses words on hand keys', () => {
    const de = "Text\n\n```tastatur\nrechts: c'=1 d'=2\ntext: Rechts\n```";
    expect(resolveLessonEn({ id: 'x', text: de }, { title: 'X', goals: [], text: (f) => f('Right') }).text).toContain("rechts: c'=1 d'=2");
    const words = "```tastatur\nrechts: c'=Daumen\ntext: Rechts\n```";
    expect(() => resolveLessonEn({ id: 'x', text: words }, { title: 'X', goals: [], text: (f) => f('Right') })).toThrow(/finger numbers/);
  });
});

describe('beginner content: where the hands go', () => {
  it('unit 1, first piece: left hand on the twins, right hand on the triplets – as in the score', () => {
    const l = getLesson('u1-schwarze-tasten')!;
    const figs = keyboards(l.text);
    const hands = figs.find((f) => f.keys.some((k) => k.hand))!;
    expect(handsOf(hands, 'L')).toEqual([[49, '3'], [51, '2']]); // cis, dis: the twins below middle C
    expect(handsOf(hands, 'R')).toEqual([[66, '2'], [68, '3'], [70, '4']]); // fis' gis' ais': the triplets above it
    // every key of the score is one of these keys, with the same finger
    const score = getCurriculumScore('u1-schwarze-tasten')!.score;
    const fingerOf = new Map(hands.keys.map((k) => [k.pitch, k.label]));
    for (const n of score.notes.filter((x) => x.finger !== undefined)) expect(fingerOf.get(n.pitch), `pitch ${n.pitch}`).toBe(String(n.finger));
    for (const n of score.notes) expect(fingerOf.has(n.pitch), `pitch ${n.pitch}`).toBe(true);
    // the sharp and the flat are explained with a picture: one key to the right, one key to the left
    expect(l.text).toMatch(/♯ \(Kreuz\)\*\*.*rechts daneben/);
    expect(l.text).toMatch(/♭ \(Be\)\*\*.*links daneben/);
    expect(l.text).toMatch(/oberen\*\* Notensystem.*Drillingen/);
    expect(l.en!.text).toMatch(/upper\*\* staff.*triplets/);
  });

  it('unit 1 keeps its measure count (stored passages refer to bars)', () => {
    expect(layoutScore(getCurriculumScore('u1-schwarze-tasten')!.score)).toHaveLength(8);
  });

  it('the C position lesson says how to find C, what a position is and that the thumb is not always on C', () => {
    const l = getLesson('u2-violinschluessel')!;
    expect(l.text).toMatch(/Was ist eine Lage\?/);
    expect(l.text).toMatch(/direkt links\*\* davon ist das \*\*mittlere C/);
    expect(l.text).toMatch(/Liegt der Daumen immer auf C\?\*\* Nein/);
    const both = keyboards(l.text).find((f) => handsOf(f, 'L').length && handsOf(f, 'R').length)!;
    expect(handsOf(both, 'R')[0]).toEqual([60, '1']); // right thumb on middle C
    expect(handsOf(both, 'L')[0]).toEqual([48, '5']); // left little finger on the C an octave lower
    expect(l.en!.text).toMatch(/Is the thumb always on C\?\*\* No/);
  });

  it('every lesson that brings a new hand position shows where the hands go', () => {
    const expected: Record<string, ('R' | 'L')[]> = {
      'u1-haltung': ['R'], 'u1-schwarze-tasten': ['R', 'L'], 'u1-tastatur': ['R'], 'u2-violinschluessel': ['R', 'L'], 'u3-c-lage-links': ['L'],
      'u4-gegenbewegung': ['R', 'L'], 'u4-versetzen': ['R'], 'u5-g-lage': ['R', 'L'], 'u5-f-lage': ['R', 'L'], 'u8-a-moll': ['R', 'L'],
    };
    for (const [id, hands] of Object.entries(expected)) {
      const figs = keyboards(getLesson(id)!.text);
      for (const h of hands) expect(figs.some((f) => handsOf(f, h).length === 5 || (id === 'u1-schwarze-tasten' && handsOf(f, h).length > 0) || (id === 'u1-tastatur' && handsOf(f, h).length > 0)), `${id} ${h}`).toBe(true);
    }
  });

  it('hand diagrams use fingers 1–5 once per hand position and the left hand stays below the right', () => {
    for (const l of LESSONS) {
      for (const f of keyboards(l.text)) {
        const r = f.keys.filter((k) => k.hand === 'R');
        const left = f.keys.filter((k) => k.hand === 'L');
        for (const k of [...r, ...left]) expect(k.label, l.id).toMatch(/^[1-5]$/);
        if (r.length && left.length) expect(Math.max(...left.map((k) => k.pitch)), l.id).toBeLessThan(Math.min(...r.map((k) => k.pitch)));
      }
    }
  });
});

describe('the road to the songs', () => {
  it('lists the songs of the path in order, without transposed variants', () => {
    const road = songRoad();
    expect(road[0]).toMatchObject({ scoreId: 'u1-schwarze-tasten', unitId: 'u1' });
    expect(road.map((s) => s.scoreId)).toContain('u2-lamm');
    expect(road.map((s) => s.scoreId)).not.toContain('u4-lamm-g');
    for (const s of road) expect(getCurriculumScore(s.scoreId)!.kind).toBe('stueck');
    const idx = road.map((s) => s.lessonIdx);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    expect(songsOf({ unitId: 'u2' })).toEqual(['u2-lamm', 'u2-freude']);
    expect(songsOf({ lessonId: 'u2-erstes-lied' })).toEqual(['u2-lamm']);
    expect(UNITS.filter((u) => songsOf({ unitId: u.id }).length > 0).length).toBeGreaterThan(10);
  });

  it('shows what is still ahead: songs of completed lessons are behind you', () => {
    expect(upcomingSongs([], 2).map((s) => s.scoreId)).toEqual(['u1-schwarze-tasten', 'u2-lamm']);
    const u1 = UNITS[0].lessons.map((l) => l.id);
    expect(upcomingSongs(u1, 1)[0].scoreId).toBe('u2-lamm');
    expect(upcomingSongs(LESSONS.map((l) => l.id))).toEqual([]);
  });
});
