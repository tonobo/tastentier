import { describe, expect, it } from 'vitest';
import { CURRICULUM_SCORES, LESSONS, SCALE_2_OCT_ID, SCALE_SCORE_ID, SCORE_ORDER, STRANDS, UNITS, getCurriculumScore, getLesson, getScore, lessonForScore } from '../../src/shared/curriculum';
import { parseScoreText } from '../../src/shared/parser';
import { buildEvents, handsOf, measureCount, totalBeats } from '../../src/shared/score';
import { generateRhythm, RHYTHM_LEVELS } from '../../src/shared/rhythm';

describe('curriculum structure', () => {
  it('has 16 units with real content, none of them a mere outline', () => {
    expect(UNITS.map((u) => u.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    expect(UNITS.filter((u) => u.scaffold)).toEqual([]);
    for (const u of UNITS) {
      expect(u.lessons.length, u.id).toBeGreaterThanOrEqual(3);
      expect(new Set(u.lessons.flatMap((l) => l.scores)).size, u.id).toBeGreaterThanOrEqual(3);
      expect(u.summary.length, u.id).toBeGreaterThan(40);
    }
    expect(LESSONS.length).toBeGreaterThanOrEqual(70);
  });

  it('covers all five strands in the first months and keeps rhythm and theory alive afterwards', () => {
    const strandsOf = (from: number, to: number) => new Set(UNITS.filter((u) => u.n >= from && u.n <= to).flatMap((u) => u.lessons.map((l) => l.strand)));
    expect([...strandsOf(1, 8)].sort()).toEqual(STRANDS.map((s) => s.id).sort());
    expect([...strandsOf(9, 16)].sort()).toEqual(STRANDS.map((s) => s.id).sort());
    // months 5–12: a piece of theory in every unit
    for (const u of UNITS.filter((x) => x.n >= 9)) expect(u.lessons.some((l) => l.strand === 'theorie'), u.id).toBe(true);
  });

  it('puts music into week 1 and orders unit 2 as leading notes, steps, first song, thirds, Beethoven', () => {
    const u1 = UNITS[0].lessons;
    expect(u1.map((l) => l.id)).toEqual(['u1-haltung', 'u1-schwarze-tasten', 'u1-tastatur', 'u1-puls']);
    expect(getCurriculumScore('u1-schwarze-tasten')!.kind).toBe('stueck');
    expect(u1[1].checklist!.join(' ')).toMatch(/frei/);
    expect(UNITS[1].lessons.map((l) => l.id)).toEqual(['u2-violinschluessel', 'u2-schritte', 'u2-erstes-lied', 'u2-terzen', 'u2-stuecke', 'u2-dynamik']);
    expect(getLesson('u2-erstes-lied')!.scores[0]).toBe('u2-lamm');
    expect(getLesson('u2-stuecke')!.scores[0]).toBe('u2-freude');
    // the tempo ladder and the bar line are explained where they are first used
    expect(getLesson('u1-puls')!.text).toMatch(/Tempo-Leiter/);
    expect(getLesson('u1-puls')!.text).toMatch(/Taktstrich/);
    expect(getLesson('u2-takt')).toBeUndefined();
  });

  it('carries the corrections of the reviews in the lesson texts', () => {
    expect(getLesson('u5-g-lage')!.text).toMatch(/c²\*\* im dritten Zwischenraum von unten/);
    expect(getLesson('u5-quarte-quinte')!.text).toMatch(/Sie umfasst vier Töne \(c d e f\)/);
    expect(getLesson('u5-fis')!.text).toMatch(/in dieser Oktave bis zum nächsten Taktstrich/);
    expect(getLesson('u6-g7')!.text).toMatch(/vereinfachten Griff ohne das d/);
    expect(getLesson('u6-g7')!.text).toMatch(/In Pop-Leadsheets steht meist/);
    expect(getLesson('u11-g-f-dur')!.text).toMatch(/♩ ≈ 72–80/);
    expect(getLesson('u16-ausblick')!.text).toMatch(/Langzeitziel/);
    for (const l of LESSONS) {
      expect(l.text, l.id).not.toMatch(/vom Blatt spielen/);
      expect(l.text, l.id).not.toMatch(/♩ = 120/);
    }
  });

  it('has unique lesson ids, goals and real text everywhere', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
    for (const l of LESSONS) {
      expect(l.goals.length, l.id).toBeGreaterThan(0);
      expect(l.text.length, l.id).toBeGreaterThan(150);
      expect(l.text, l.id).not.toMatch(/TODO|Lorem/i);
    }
  });

  it('keeps lessons without scoring short and rare: theory to read, things to invent', () => {
    const free = LESSONS.filter((l) => l.scores.length === 0);
    expect(free.length).toBeLessThanOrEqual(8);
    for (const l of free) expect(['theorie', 'begleiten'], l.id).toContain(l.strand);
    // improvisation tasks in units 1, 3, 6 and 13; counting checklists with the rhythm lessons
    for (const id of ['u1-schwarze-tasten', 'u3-abwechselnd', 'u6-improvisieren', 'u13-eigene-begleitung']) expect(getLesson(id)!.checklist?.length, id).toBeGreaterThan(0);
    for (const id of ['u1-puls', 'u4-achtel', 'u4-dreiertakt', 'u7-punktiert', 'u14-sechzehntel']) expect(getLesson(id)!.checklist!.join(' '), id).toMatch(/gezählt/);
  });

  it('references only existing scores, and uses every score', () => {
    for (const l of LESSONS) for (const s of l.scores) expect(CURRICULUM_SCORES.has(s), `${l.id} -> ${s}`).toBe(true);
    for (const id of CURRICULUM_SCORES.keys()) expect(lessonForScore(id), id).toBeDefined();
    expect(SCORE_ORDER).toHaveLength(CURRICULUM_SCORES.size);
    expect(getScore(SCALE_SCORE_ID)).toBeDefined();
    expect(getScore(SCALE_2_OCT_ID)).toBeDefined();
  });
});

describe('curriculum scores', () => {
  it('all have title, licence, sane tempo and a playable range', () => {
    expect(CURRICULUM_SCORES.size).toBeGreaterThanOrEqual(60);
    for (const [id, c] of CURRICULUM_SCORES) {
      const s = c.score;
      expect(s.id).toBe(id);
      expect(s.title.length, id).toBeGreaterThan(2);
      expect(s.license, id).toBeTruthy();
      expect(s.tempo, id).toBeGreaterThanOrEqual(50);
      expect(s.tempo, id).toBeLessThanOrEqual(120);
      expect(measureCount(s), id).toBeGreaterThanOrEqual(2);
      for (const n of s.notes) {
        expect(n.pitch, id).toBeGreaterThanOrEqual(36);
        expect(n.pitch, id).toBeLessThanOrEqual(96);
      }
    }
  });

  it('keep each hand within reach (no chord wider than an octave) and hands do not cross wildly', () => {
    for (const [id, c] of CURRICULUM_SCORES) {
      for (const hand of handsOf(c.score)) {
        for (const e of buildEvents(c.score, { hands: hand })) {
          const ps = e.notes.map((n) => n.pitch);
          expect(Math.max(...ps) - Math.min(...ps), `${id} ${hand} @${e.start}`).toBeLessThanOrEqual(12);
        }
      }
      const r = c.score.notes.filter((n) => n.hand === 'R').map((n) => n.pitch);
      const l = c.score.notes.filter((n) => n.hand === 'L').map((n) => n.pitch);
      if (r.length && l.length) expect(Math.min(...r), id).toBeGreaterThanOrEqual(Math.min(...l));
    }
  });

  it('carry fingerings on the first note of each hand', () => {
    for (const u of UNITS) {
      for (const sid of u.lessons.flatMap((l) => l.scores)) {
        const s = getScore(sid)!;
        for (const hand of handsOf(s)) {
          const first = s.notes.filter((n) => n.hand === hand).sort((a, b) => a.start - b.start)[0];
          expect(first.finger, `${sid} ${hand}`).toBeDefined();
        }
      }
    }
  });

  it('round-trip through the parser from their stored source', () => {
    for (const [id, c] of CURRICULUM_SCORES) {
      if (c.variantOf) continue; // transposed copies are checked against transposeScore in curriculum-order.test.ts
      const again = parseScoreText(c.source, { id, title: c.score.title, timeSig: c.score.timeSig, keySig: c.score.keySig, tempo: c.score.tempo, pickup: c.score.pickup });
      expect(again.notes, id).toEqual(c.score.notes);
    }
  });

  it('melodies are what they claim to be (spot checks)', () => {
    const r = (id: string) => getScore(id)!.notes.filter((n) => n.hand === 'R').sort((a, b) => a.start - b.start).map((n) => n.pitch);
    expect(r('u2-freude').slice(0, 15)).toEqual([64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 64]);
    expect(r('u4-jakob').slice(0, 8)).toEqual([60, 62, 64, 60, 60, 62, 64, 60]);
    expect(r('u5-weihnachtsmann').slice(0, 7)).toEqual([60, 60, 67, 67, 69, 69, 67]);
    expect(r('u8-c-dur-rechts').slice(0, 8)).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
    expect(r('u16-elise').slice(0, 9)).toEqual([76, 75, 76, 75, 76, 71, 74, 72, 69]);
    expect(getScore('u8-c-dur-rechts')!.notes.slice(0, 8).map((n) => n.finger)).toEqual([1, 2, 3, 1, 2, 3, 4, 5]);
    expect(getScore('u7-saints')!.pickup).toBe(3);
    expect(getScore('u4-kuckuck')!.timeSig).toEqual([3, 4]);
    expect(getScore('u6-c-g7')!.chords!.map((c) => c.symbol)).toEqual(['C', 'G7', 'C', 'G7', 'C']);
  });

  it('follows the sources for the two melodies the reviewers disagreed on (B2)', () => {
    const r = (id: string) => getScore(id)!.notes.filter((n) => n.hand === 'R').sort((a, b) => a.start - b.start);
    // Kuckuck after Stork, Großer Schulliederschatz (1868) no. 579: two quarters and a quarter rest for the
    // first calls, half + quarter for "Frühling, Frühling", dotted halves at the phrase ends
    const k = r('u4-kuckuck');
    expect(k.slice(0, 4).map((n) => [n.pitch, n.start, n.dur])).toEqual([[67, 0, 1], [64, 1, 1], [67, 3, 1], [64, 4, 1]]);
    expect(k.filter((n) => n.start >= 24 && n.start < 30).map((n) => [n.pitch, n.dur])).toEqual([[67, 2], [64, 1], [67, 2], [64, 1]]);
    expect(k.filter((n) => n.dur === 3).map((n) => n.pitch)).toEqual([60, 60]);
    // Saints after the notation in the Wikipedia articles and Wikibooks: "... when the saints go marching in"
    // = e f | g e | c d | c, the last note held into the short closing bar
    const s = r('u7-saints');
    expect(s.slice(-7).map((n) => n.pitch)).toEqual([64, 65, 67, 64, 60, 62, 60]);
    expect(s.slice(-7).map((n) => n.dur)).toEqual([1, 1, 2, 2, 2, 2, 5]);
    expect(s[s.length - 1].start % 4).toBe(3); // on the one of its bar (pickup of three quarters)
    // the corrections of review 2 that can be read off the notes
    expect(getScore('u13-grundton-quinte')!.chords!.map((c) => c.symbol)).toEqual(['C', 'F', 'C', 'G7', 'C']);
    expect(getScore('u6-weihnachtsmann-akkorde')!.tempo).toBe(76);
    expect(getScore('u10-kadenz-g')!.notes.some((n) => n.hand === 'R')).toBe(true);
    expect(getScore('u16-elise')!.notes.filter((n) => n.hand === 'R').slice(9, 12).map((n) => n.finger)).toEqual([1, 2, 3]);
    expect(getScore('u11-arpeggio-c')!.notes.filter((n) => n.hand === 'L').slice(0, 4).map((n) => n.finger)).toEqual([5, 4, 2, 1]);
  });

  it('never needs one key in both hands at once, and the left hand stays below the right (music check)', () => {
    // one key press can only be matched to one expected note, so such a spot could never be played clean
    const problems: string[] = [];
    for (const [id, c] of CURRICULUM_SCORES) {
      const R = c.score.notes.filter((n) => n.hand === 'R');
      const L = c.score.notes.filter((n) => n.hand === 'L');
      for (const x of R) for (const y of L) {
        const overlap = x.start < y.start + y.dur - 1e-6 && y.start < x.start + x.dur - 1e-6;
        if (overlap && x.pitch <= y.pitch) problems.push(`${id}: R ${x.pitch} / L ${y.pitch} at beat ${Math.max(x.start, y.start)}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('has the corrections of the music check', () => {
    const hand = (id: string, h: 'R' | 'L') => getScore(id)!.notes.filter((n) => n.hand === h).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    // Amazing Grace, third line "I once was lost, but now am found" (New Britain; in F: c'' a' c'' a' | f' c' | d' f' f' d' | c')
    const grace = hand('u13-amazing-grace', 'R').filter((n) => n.start >= 25 && n.start < 36);
    expect(grace.map((n) => [n.pitch, n.dur])).toEqual([[72, 1.5], [69, 0.5], [72, 0.5], [69, 0.5], [65, 2], [60, 1], [62, 1.5], [65, 0.5], [65, 0.5], [62, 0.5], [60, 2]]);
    expect(Math.max(...hand('u13-amazing-grace', 'L').map((n) => n.pitch))).toBeLessThan(60);
    // contrary motion: the shared middle C is written once (right hand), the left thumb starts with a rest
    expect(hand('u8-c-dur-gegen', 'L').map((n) => n.pitch)).toEqual([59, 57, 55, 53, 52, 50, 48, 50, 52, 53, 55, 57, 59]);
    expect(hand('u8-c-dur-gegen', 'R').map((n) => n.finger)).toEqual([1, 2, 3, 1, 2, 3, 4, 5, 4, 3, 2, 1, 3, 2, 1]);
    // no finger crosses another one without the thumb: "early in the morning" runs 4 3 2 1, then 2 over the thumb
    expect(hand('u10-sailor', 'R').slice(-10).map((n) => n.finger)).toEqual([2, 3, 4, 5, 4, 3, 2, 1, 2, undefined]);
    // cadences without a minor ninth c'/h, on the G7 (beat 3 of the bar before last)
    for (const id of ['u6-lese-10', 'u12-alberti-stueck']) expect(hand(id, 'R').slice(-5).map((n) => n.pitch), id).toEqual([64, 67, 65, 62, 60]);
    // the canon closes dominant – tonic instead of in parallel octaves d–c
    expect(hand('u12-kanon', 'R').slice(-3).map((n) => n.pitch)).toEqual([64, 67, 60]);
  });
});

describe('rhythm generator', () => {
  it('is deterministic per seed and fills whole measures', () => {
    for (let level = 0; level < RHYTHM_LEVELS.length; level++) {
      for (let seed = 1; seed <= 25; seed++) {
        const a = generateRhythm(level, seed);
        const b = generateRhythm(level, seed);
        expect(a.notes).toEqual(b.notes);
        expect(measureCount(a)).toBe(RHYTHM_LEVELS[level].measures);
        const last = a.notes[a.notes.length - 1];
        expect(last.start + last.dur).toBe(totalBeats(a));
        expect(a.notes[0].start).toBe(0);
        for (let i = 1; i < a.notes.length; i++) expect(a.notes[i].start).toBeGreaterThanOrEqual(a.notes[i - 1].start + a.notes[i - 1].dur - 1e-9);
      }
    }
  });
  it('uses only simple values on level 1 and shorter ones later', () => {
    const durs = (lv: number) => new Set(Array.from({ length: 30 }, (_, s) => generateRhythm(lv, s + 1).notes.map((n) => n.dur)).flat());
    expect([...durs(0)].every((d) => d === 1 || d === 2)).toBe(true);
    expect(durs(1).has(4)).toBe(true);
    expect(durs(2).has(0.5)).toBe(true);
    expect(durs(4).has(3)).toBe(true);
    expect(durs(5).has(1.5)).toBe(true);
  });
});
