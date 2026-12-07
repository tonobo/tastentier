import { describe, expect, it } from 'vitest';
import { LESSONS } from '../../src/shared/curriculum';
import { EAR_POSITIONS, makeEarItem } from '../../src/shared/ear';
import { unlockedStageIds } from '../../src/shared/gating';
import { CHORDS, intervalSizes, makeIntervalQuestion } from '../../src/shared/intervals';
import { diatonicInterval } from '../../src/shared/music';
import { mulberry32 } from '../../src/shared/rhythm';
import { measureCount, measureOf, totalBeats } from '../../src/shared/score';
import { generateSightread, sightreadParamsFor, type SightreadParams } from '../../src/shared/sightread';

const order = LESSONS.map((l) => l.id);
const upTo = (id: string) => order.slice(0, order.indexOf(id) + 1);
const base: SightreadParams = { seed: 1, hands: 'R', range: { R: [60, 67], L: [48, 55] }, difficulty: 0 };

describe('sight-reading generator', () => {
  it('is deterministic for a parameter set and different for another seed', () => {
    const a = generateSightread({ ...base, seed: 42 });
    expect(generateSightread({ ...base, seed: 42 })).toEqual(a);
    expect(generateSightread(JSON.parse(JSON.stringify({ ...base, seed: 42 })))).toEqual(a);
    const others = Array.from({ length: 20 }, (_, i) => JSON.stringify(generateSightread({ ...base, seed: 100 + i }).notes));
    expect(new Set(others).size).toBeGreaterThan(15);
  });

  it('writes four full bars in the given range, moving in steps and thirds only', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const s = generateSightread({ ...base, seed, difficulty: seed % 4, maxLeap: 2 });
      expect(measureCount(s)).toBe(4);
      expect(totalBeats(s)).toBe(16);
      expect(s.timeSig).toEqual([4, 4]);
      expect(s.notes.every((n) => n.hand === 'R' && n.pitch >= 60 && n.pitch <= 67 && [0, 2, 4, 5, 7, 9, 11].includes(n.pitch % 12))).toBe(true);
      for (let i = 1; i < s.notes.length; i++) expect(diatonicInterval(s.notes[i - 1].pitch, s.notes[i].pitch)).toBeLessThanOrEqual(3);
      // starts and ends on the lowest note of the position, with a long closing note
      expect(s.notes[0].pitch).toBe(60);
      expect(s.notes[s.notes.length - 1]).toMatchObject({ pitch: 60, dur: 2, start: 14 });
    }
  });

  it('stays with steps when thirds are not known yet', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const s = generateSightread({ ...base, seed, maxLeap: 1 });
      for (let i = 1; i < s.notes.length; i++) expect(diatonicInterval(s.notes[i - 1].pitch, s.notes[i].pitch)).toBeLessThanOrEqual(2);
    }
  });

  it('uses the rhythms of the given difficulty and nothing above', () => {
    const durs = (difficulty: number) => new Set(Array.from({ length: 60 }, (_, i) => generateSightread({ ...base, seed: i + 1, difficulty }).notes.map((n) => n.dur)).flat());
    expect([...durs(0)].sort()).toEqual([1, 2]);
    expect(durs(1).has(4)).toBe(true);
    expect(durs(1).has(0.5)).toBe(false);
    expect(durs(2).has(0.5)).toBe(true);
  });

  it('distributes the line over both hands without playing them together', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = generateSightread({ ...base, seed, hands: 'both' });
      const handOfMeasure = [0, 1, 2, 3].map((m) => new Set(s.notes.filter((n) => measureOf(s, n.start) === m).map((n) => n.hand)));
      expect(handOfMeasure.every((h) => h.size === 1)).toBe(true);
      const hs = handOfMeasure.map((h) => [...h][0]);
      expect(hs[0]).toBe(hs[1]);
      expect(hs[2]).toBe(hs[3]);
      expect(hs[0]).not.toBe(hs[2]);
      for (const n of s.notes) expect(n.hand === 'R' ? n.pitch >= 60 && n.pitch <= 67 : n.pitch >= 48 && n.pitch <= 55).toBe(true);
    }
    const left = generateSightread({ ...base, hands: 'L' });
    expect(left.notes.every((n) => n.hand === 'L' && n.pitch >= 48 && n.pitch <= 55)).toBe(true);
  });

  it('can be biased by an adaptive layer: focus notes, focus rhythms, range, key, tempo', () => {
    const count = (p: Partial<SightreadParams>, pred: (n: { pitch: number; dur: number }) => boolean) =>
      Array.from({ length: 80 }, (_, i) => generateSightread({ ...base, seed: i + 1, ...p }).notes.filter(pred).length).reduce((a, b) => a + b, 0);
    expect(count({ focusNotes: [65] }, (n) => n.pitch === 65)).toBeGreaterThan(count({}, (n) => n.pitch === 65) * 1.3);
    expect(count({ focusRhythms: [[0.5, 0.5, 1]] }, (n) => n.dur === 0.5)).toBeGreaterThan(40);
    expect(count({}, (n) => n.dur === 0.5)).toBe(0);
    // cells that are not whole beats or longer than a bar are ignored instead of breaking the bar
    expect(totalBeats(generateSightread({ ...base, focusRhythms: [[0.5], [8], []] }))).toBe(16);
    const g = generateSightread({ ...base, range: { R: [67, 74], L: [55, 62] }, keySig: 1, tempo: 72, measures: 2, timeSig: [3, 4] });
    expect(g.notes.every((n) => n.pitch >= 67 && n.pitch <= 74)).toBe(true);
    expect(g).toMatchObject({ keySig: 1, tempo: 72, timeSig: [3, 4] });
    expect(totalBeats(g)).toBe(6);
    // G major: no f, but f sharp may appear in a wider range
    expect(generateSightread({ ...base, range: { R: [62, 79], L: [48, 55] }, keySig: 1 }).notes.every((n) => n.pitch % 12 !== 5)).toBe(true);
  });

  it('derives range, hands and rhythm from the completed lessons', () => {
    expect(sightreadParamsFor([], 3, 1)).toBeNull();
    expect(sightreadParamsFor(upTo('u2-violinschluessel'), 3, 1)).toBeNull();
    expect(sightreadParamsFor(upTo('u2-schritte'), 0, 1)).toMatchObject({ hands: 'R', range: { R: [60, 67] }, difficulty: 0, maxLeap: 1 });
    expect(sightreadParamsFor(upTo('u2-stuecke'), 1, 1)).toMatchObject({ hands: 'R', maxLeap: 2, difficulty: 0 });
    // rhythm one level below the rhythm trainer, never above the rest level
    expect(sightreadParamsFor(upTo('u2-stuecke'), 3, 1)!.difficulty).toBe(2);
    expect(sightreadParamsFor(upTo('u2-stuecke'), 6, 1)!.difficulty).toBe(3);
    const hands = (done: string[]) => new Set(Array.from({ length: 60 }, (_, i) => sightreadParamsFor(done, 0, i + 1)!.hands));
    expect([...hands(upTo('u2-stuecke'))]).toEqual(['R']);
    expect([...hands(upTo('u3-c-lage-links'))].sort()).toEqual(['L', 'R']);
    expect(hands(upTo('u4-zusammen')).has('both')).toBe(true);
    const ranges = (done: string[]) => new Set(Array.from({ length: 60 }, (_, i) => sightreadParamsFor(done, 0, i + 1)!.range.R[0]));
    expect([...ranges(upTo('u4-stuecke'))]).toEqual([60]);
    expect([...ranges(upTo('u5-g-lage'))].sort()).toEqual([60, 67]);
    expect(sightreadParamsFor(new Set(upTo('u2-schritte')), 0, 7)).toEqual(sightreadParamsFor(upTo('u2-schritte'), 0, 7));
  });
});

describe('ear training items', () => {
  it('starts with two or three notes in steps from the first note of the C position', () => {
    const rng = mulberry32(2);
    const open = unlockedStageIds('gehoer', upTo('u2-schritte'));
    for (let i = 0; i < 100; i++) {
      const it = makeEarItem(open, rng);
      if (it.type !== 'melodie') throw new Error('melody expected');
      expect(it.notes.length).toBeGreaterThanOrEqual(2);
      expect(it.notes.length).toBeLessThanOrEqual(3);
      expect(it.notes[0]).toBe(60);
      expect(it.id).toBe(`mel:${it.notes.join('-')}`);
      for (let k = 1; k < it.notes.length; k++) expect(diatonicInterval(it.notes[k - 1], it.notes[k])).toBe(2);
      expect(it.notes.every((p) => (EAR_POSITIONS.C as readonly number[]).includes(p))).toBe(true);
    }
  });

  it('grows to five notes with thirds, the G position and major/minor', () => {
    const rng = mulberry32(3);
    const all = unlockedStageIds('gehoer', order);
    const items = Array.from({ length: 300 }, () => makeEarItem(all, rng));
    const mel = items.flatMap((i) => (i.type === 'melodie' ? [i] : []));
    const dm = items.flatMap((i) => (i.type === 'dur-moll' ? [i] : []));
    expect(Math.max(...mel.map((m) => m.notes.length))).toBe(5);
    expect(Math.min(...mel.map((m) => m.notes.length))).toBe(3);
    expect(mel.some((m) => m.position === 'G')).toBe(true);
    expect(mel.some((m) => m.notes.some((p, k) => k > 0 && diatonicInterval(m.notes[k - 1], p) === 3))).toBe(true);
    expect(mel.every((m) => m.notes.every((p, k) => k === 0 || diatonicInterval(m.notes[k - 1], p) <= 3))).toBe(true);
    expect(dm.length).toBeGreaterThan(40);
    for (const d of dm) expect(d.notes[1] - d.notes[0]).toBe(d.quality === 'dur' ? 4 : 3);
    expect(new Set(dm.map((d) => d.quality)).size).toBe(2);
    // before unit 8 there is no major/minor question
    const early = unlockedStageIds('gehoer', upTo('u5-g-lage'));
    expect(Array.from({ length: 200 }, () => makeEarItem(early, rng)).every((i) => i.type === 'melodie')).toBe(true);
    expect(makeEarItem(all, rng, { length: 2 })).toMatchObject({ type: 'melodie' });
  });
});

describe('interval questions', () => {
  it('asks only what the lessons have covered', () => {
    const rng = mulberry32(9);
    const early = unlockedStageIds('intervalle', upTo('u2-terzen'));
    expect(intervalSizes(early)).toEqual([2, 3]);
    for (let i = 0; i < 200; i++) {
      const q = makeIntervalQuestion('intervalle', early, rng)!;
      expect(q.clef).toBe('treble');
      expect([2, 3]).toContain(q.size);
      expect(q.options).toEqual([2, 3]);
      expect(diatonicInterval(q.pitches[0], q.pitches[1])).toBe(q.size);
      expect(q.group).toBe(`int:${q.size}`);
    }
    expect(makeIntervalQuestion('akkorde', early, rng)).toBeNull();
    expect(makeIntervalQuestion('intervalle', new Set(), rng)).toBeNull();
    const mid = unlockedStageIds('intervalle', upTo('u5-quarte-quinte'));
    const qs = Array.from({ length: 300 }, () => makeIntervalQuestion('intervalle', mid, rng)!);
    expect(new Set(qs.map((q) => q.size))).toEqual(new Set([2, 3, 4, 5]));
    expect(new Set(qs.map((q) => q.clef))).toEqual(new Set(['treble', 'bass']));
  });

  it('opens the main chords with unit 6 and can feature weak items', () => {
    const rng = mulberry32(10);
    const u6 = unlockedStageIds('intervalle', upTo('u6-f-dur'));
    const symbols = new Set(Array.from({ length: 200 }, () => makeIntervalQuestion('akkorde', u6, rng)!.symbol));
    expect(symbols).toEqual(new Set(['C', 'F', 'G7']));
    const all = unlockedStageIds('intervalle', order);
    expect(new Set(Array.from({ length: 400 }, () => makeIntervalQuestion('akkorde', all, rng)!.symbol)).size).toBe(new Set(CHORDS.map((c) => c.symbol)).size);
    const q = makeIntervalQuestion('akkorde', all, rng)!;
    expect(q.options).toContain(q.symbol);
    expect(q.options.length).toBe(4);
    const share = (weak: Record<string, number>) => Array.from({ length: 600 }, () => makeIntervalQuestion('intervalle', all, rng, weak)!).filter((x) => x.size === 5).length / 600;
    expect(share({ 'int:5': 3 })).toBeGreaterThan(share({}) * 1.8);
  });
});
