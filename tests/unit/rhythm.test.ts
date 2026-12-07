import { describe, expect, it } from 'vitest';
import { RHYTHM_LEVELS, fillCells, generateRhythm, mulberry32, rhythmCells, rhythmSignature } from '../../src/shared/rhythm';
import { measureCount, measureLen, measureOf, totalBeats } from '../../src/shared/score';

const many = (level: number, n = 60) => Array.from({ length: n }, (_, s) => generateRhythm(level, s + 1));

describe('rhythm levels', () => {
  it('fills every measure exactly and never ties across a bar line', () => {
    for (let level = 0; level < RHYTHM_LEVELS.length; level++) {
      for (const score of many(level, 40)) {
        const len = measureLen(score);
        expect(score.timeSig).toEqual(RHYTHM_LEVELS[level].timeSig);
        expect(measureCount(score)).toBe(RHYTHM_LEVELS[level].measures);
        for (const n of score.notes) {
          expect(n.dur).toBeGreaterThan(0);
          // a note ends inside its own measure
          expect(n.start + n.dur).toBeLessThanOrEqual((measureOf(score, n.start) + 1) * len + 1e-9);
        }
        expect(score.notes[0].start).toBe(0);
        const last = score.notes[score.notes.length - 1];
        expect(last.dur).toBe(RHYTHM_LEVELS[level].ending);
        expect(last.start + last.dur).toBe(totalBeats(score));
      }
    }
  });

  it('introduces the note values in the order of the curriculum', () => {
    const durs = (lv: number) => new Set(many(lv).flatMap((s) => s.notes.map((n) => n.dur)));
    expect([...durs(0)].sort()).toEqual([1, 2]);
    expect([...durs(1)].sort()).toEqual([1, 2, 4]);
    expect(durs(2).has(0.5)).toBe(true);
    expect(durs(2).has(1.5)).toBe(false);
    // rests appear from the rest level on
    const hasRest = (lv: number) => many(lv).some((s) => s.notes.reduce((sum, n) => sum + n.dur, 0) < totalBeats(s) - 1e-9);
    expect(hasRest(0)).toBe(false);
    expect(hasRest(2)).toBe(false);
    expect(hasRest(3)).toBe(true);
    expect(durs(5).has(1.5)).toBe(true);
    expect(durs(4).has(0.25)).toBe(false);
    expect(durs(6).has(0.25)).toBe(true);
  });

  it('has a 3/4 level with dotted halves', () => {
    const lv = RHYTHM_LEVELS.findIndex((l) => l.id === 'dreiertakt');
    for (const s of many(lv)) {
      expect(s.timeSig).toEqual([3, 4]);
      expect(totalBeats(s)).toBe(12);
      expect(Math.max(...s.notes.map((n) => n.dur))).toBe(3);
    }
    expect(rhythmCells(lv, 3).every((c) => c.reduce((a, d) => a + Math.abs(d), 0) <= 3)).toBe(true);
  });

  it('starts slowly, tells how to count and what is new', () => {
    expect(RHYTHM_LEVELS[0].tempo).toBe(60);
    expect(RHYTHM_LEVELS[0].count).toBe('1 – 2 – 3 – 4');
    expect(RHYTHM_LEVELS.find((l) => l.id === 'achtel')!.count).toContain('und');
    expect(RHYTHM_LEVELS.find((l) => l.id === 'dreiertakt')!.count).toContain('1 – 2 – 3');
    for (const l of RHYTHM_LEVELS) expect(l.news.length).toBeGreaterThan(20);
  });

  it('identifies a pattern by its content, not by its seed', () => {
    const sigs = many(0, 200).map(rhythmSignature);
    const distinct = new Set(sigs);
    // level 1 has only a handful of patterns: different seeds produce the same one
    expect(distinct.size).toBeLessThan(sigs.length);
    expect(distinct.size).toBeGreaterThanOrEqual(6);
    expect(rhythmSignature(generateRhythm(2, 5))).toBe(rhythmSignature(generateRhythm(2, 5)));
    expect(rhythmSignature(generateRhythm(4, 5))).toMatch(/^3\/4:/);
  });

  it('fills beats from a pool and never starts with a rest unless allowed', () => {
    const rng = mulberry32(4);
    for (let i = 0; i < 100; i++) {
      const durs = fillCells(rng, { pool: [[1], [-1, 1], [2]], fresh: [[-1, 1]], beats: 4 });
      expect(durs.reduce((s, d) => s + Math.abs(d), 0)).toBe(4);
      expect(durs[0]).toBeGreaterThan(0);
    }
  });
});
