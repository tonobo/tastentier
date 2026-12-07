// The "nothing unexplained" guarantee: walk the curriculum in order and make sure that no score and no
// figure shows a notation element (time signature, clef, note or rest value, accidental, key signature,
// ledger lines, articulation, pedal …) before the lesson that introduces it.

import { describe, expect, it } from 'vitest';
import { CURRICULUM_SCORES, ELEMENT_LABEL, LESSONS, UNITS, getCurriculumScore, getUnit, notationElements, type Lesson } from '../../src/shared/curriculum';
import { splitLessonText } from '../../src/shared/lessonBlocks';
import { parseScoreText } from '../../src/shared/parser';
import { transposeScore } from '../../src/shared/transpose';

const figures = (l: Lesson) => splitLessonText(l.text).filter((s) => s.kind !== 'markdown');

/** elements shown by the figures of a lesson */
function figureElements(l: Lesson): Set<string> {
  const out = new Set<string>();
  for (const seg of figures(l)) {
    if (seg.kind === 'noten' && seg.figure) for (const e of notationElements(seg.figure.score, { hideTime: seg.figure.hideTime })) out.add(e);
  }
  return out;
}

describe('notation elements of a score', () => {
  const el = (text: string, opts = {}) => [...notationElements(parseScoreText(text, { id: 'x', title: 'x', ...opts }))].sort();
  it('finds clefs, meter, values and rests as they are engraved', () => {
    expect(el("R: c'4 d' e'2 | r1 | e'2 e'2 |")).toEqual(['hl:violin:unten:1', 'note:halbe', 'note:viertel', 'pause:ganze', 'system:violin', 'takt:4/4']);
    expect(el('L: c4 r c8 c r4 | c2. r4 |')).toEqual(['note:achtel', 'note:punktierte-halbe', 'note:viertel', 'pause:viertel', 'system:bass', 'takt:4/4']);
    expect(el("R: g'2. | r2. | g'2. |", { timeSig: [3, 4] })).toContain('pause:ganze'); // an empty bar shows a whole rest in every meter
    expect(el("R: e'1 |\nL: r1 |")).not.toContain('klaviersystem'); // a staff without notes is not drawn
    expect(el("R: e'2 r2 |\nL: r2 c2 |")).toEqual(expect.arrayContaining(['klaviersystem']));
    expect(el("R: e'2 r2 |\nL: r2 c2 |")).not.toContain('haende-zusammen');
    expect(el("R: e'1 |\nL: c2 c2 |")).toContain('haende-zusammen');
  });
  it('finds accidentals, naturals and key signatures', () => {
    expect(el("R: g'4 fis' g' fis' |")).toContain('kreuz');
    expect(el("R: g'4 fis' g' fis' |")).not.toContain('aufloesung');
    expect(el("R: g'4 fis' f' g' |")).toContain('aufloesung');
    expect(el("R: g'4 fis' g'2 | f'1 |")).not.toContain('aufloesung'); // the bar line cancels the sharp
    expect(el("R: a'4 b' a'2 |")).toContain('be');
    expect(el("R: g'4 fis' g'2 |", { keySig: 1 })).toEqual(['note:halbe', 'note:viertel', 'system:violin', 'takt:4/4', 'vorzeichnung:1']);
    expect(el("R: g'4 f' g'2 |", { keySig: 1 })).toContain('aufloesung');
  });
  it('finds ledger lines by clef and side', () => {
    expect(el("R: d'1 | g''1 |").filter((e) => e.startsWith('hl:'))).toEqual([]);
    expect(el("R: c'2 h | a2 g |").filter((e) => e.startsWith('hl:'))).toEqual(['hl:violin:unten:1', 'hl:violin:unten:2']);
    expect(el("R: a''2 h'' | c'''1 |").filter((e) => e.startsWith('hl:'))).toEqual(['hl:violin:oben:1', 'hl:violin:oben:2']);
    expect(el('L: h2 f, | g,1 |').filter((e) => e.startsWith('hl:'))).toEqual([]);
    expect(el("L: c'2 d' | e'1 |").filter((e) => e.startsWith('hl:'))).toEqual(['hl:bass:oben:1', 'hl:bass:oben:2']);
    expect(el('L: e,2 d, | c,1 |').filter((e) => e.startsWith('hl:'))).toEqual(['hl:bass:unten:1', 'hl:bass:unten:2']);
  });
  it('finds ties, articulation, chords and the rest', () => {
    expect(el("R: c''1~ | c''1 |")).toContain('haltebogen');
    expect(el("R: c''1 | c''1 |")).not.toContain('haltebogen');
    expect(el("R: g'4( a' h'2) | g'4-. g'-> g'-- g'-^ |")).toEqual(expect.arrayContaining(['bindebogen', 'staccato', 'akzent', 'tenuto', 'fermate']));
    expect(el("R: <e' g'>1 |\nA: C:1")).toEqual(expect.arrayContaining(['zusammenklang', 'akkordsymbole']));
    expect(el("R: g'1 | g'1 |\nD: p:1 | cresc:2 mf:2\nP: ped:1 | _:1")).toEqual(expect.arrayContaining(['dynamik:p', 'dynamik:mf', 'gabeln', 'pedal']));
    expect(el("R: |: g'1 | [1 g'1 :| [2 e'1 |")).toEqual(expect.arrayContaining(['wiederholung', 'klammern']));
    expect(el("R: g'4 | g'2. |", { pickup: 1 })).toContain('auftakt');
  });
  it('has a readable name for every element of the curriculum', () => {
    for (const [id, c] of CURRICULUM_SCORES) for (const e of notationElements(c.score)) expect(ELEMENT_LABEL[e], `${id}: ${e}`).toBeTruthy();
  });
});

describe('nothing unexplained: the path introduces every notation element before it is used', () => {
  it('walks all lessons in order', () => {
    const known = new Set<string>();
    const problems: string[] = [];
    for (const l of LESSONS) {
      for (const e of l.introduces ?? []) known.add(e);
      const allowed = new Set([...known, ...(l.preview ?? [])]);
      for (const id of l.scores) {
        for (const e of notationElements(getCurriculumScore(id)!.score)) {
          if (!allowed.has(e)) problems.push(`${l.id}: „${id}“ zeigt ${ELEMENT_LABEL[e] ?? e} (${e}) vor der Einführung`);
        }
      }
      for (const e of figureElements(l)) if (!allowed.has(e)) problems.push(`${l.id}: eine Abbildung zeigt ${ELEMENT_LABEL[e] ?? e} (${e}) vor der Einführung`);
    }
    expect(problems).toEqual([]);
  });

  it('uses only known element ids and introduces each one exactly once', () => {
    const seen = new Map<string, string>();
    for (const l of LESSONS) {
      for (const e of [...(l.introduces ?? []), ...(l.preview ?? [])]) expect(ELEMENT_LABEL[e], `${l.id}: ${e}`).toBeTruthy();
      for (const e of l.introduces ?? []) {
        expect(seen.get(e), `${e} in ${l.id}`).toBeUndefined();
        seen.set(e, l.id);
      }
    }
  });

  it('shows every new element in the lesson that introduces it: in a figure, and at once in a figure or an exercise', () => {
    for (const l of LESSONS.filter((x) => x.introduces?.length)) {
      expect(figures(l).length, `${l.id} führt Zeichen ein und braucht eine Abbildung`).toBeGreaterThan(0);
      const shown = figureElements(l);
      for (const id of l.scores) for (const e of notationElements(getCurriculumScore(id)!.score)) shown.add(e);
      for (const e of l.introduces!) expect(shown.has(e), `${l.id}: ${e} wird eingeführt, kommt aber in keiner Abbildung und keiner Übung der Lektion vor`).toBe(true);
    }
  });

  it('allows previews only before reading starts (unit 1), and each preview is introduced properly later', () => {
    const introducedAt = new Map<string, number>();
    LESSONS.forEach((l, i) => (l.introduces ?? []).forEach((e) => introducedAt.set(e, i)));
    LESSONS.forEach((l, i) => {
      if (!l.preview) return;
      expect(getUnit(l.unitId)!.n, l.id).toBe(1);
      expect(l.text, l.id).toMatch(/noch nicht|nicht lesen|folge einfach/i);
      for (const e of l.preview) expect(introducedAt.get(e) ?? -1, `${l.id}: ${e}`).toBeGreaterThanOrEqual(i);
    });
  });

  it('gives every reading lesson of units 1–8 a picture', () => {
    for (const u of UNITS.filter((x) => x.n <= 8)) {
      for (const l of u.lessons.filter((x) => x.strand === 'lesen' || x.strand === 'theorie' || x.strand === 'rhythmus')) {
        expect(figures(l).length, l.id).toBeGreaterThan(0);
      }
    }
    // and every lesson of the whole path that explains notation at all
    for (const l of LESSONS) expect(figures(l).length, l.id).toBeGreaterThan(0);
  });
});

describe('reading pieces, transposed variants and duration exercises', () => {
  it('has 12–15 short unknown reading pieces spread over units 2–8', () => {
    const lese = [...CURRICULUM_SCORES].filter(([, c]) => c.kind === 'lesestueck');
    expect(lese.length).toBeGreaterThanOrEqual(12);
    expect(lese.length).toBeLessThanOrEqual(15);
    const units = new Set(lese.map(([id]) => LESSONS.find((l) => l.scores.includes(id))!.unitId));
    expect([...units].sort()).toEqual(['u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8']);
    for (const [id, c] of lese) {
      expect(c.score.title, id).toMatch(/^Lesestück \d+: /);
      expect(c.score.composer, id).toBeUndefined();
    }
  });

  it('builds the variants with transposeScore from their original', () => {
    const variants = [...CURRICULUM_SCORES].filter(([, c]) => c.variantOf);
    expect(variants.map(([id]) => id)).toEqual(expect.arrayContaining(['u4-lamm-g', 'u5-lamm-d', 'u5-freude-f']));
    for (const [id, c] of variants) {
      const base = getCurriculumScore(c.variantOf!.id)!;
      const moved = transposeScore(base.score, c.variantOf!.semitones);
      expect(c.score.notes, id).toEqual(moved.notes);
      expect(c.score.notes.map((n) => n.finger), id).toEqual(base.score.notes.map((n) => n.finger));
      // the original comes first in the path
      const order = LESSONS.flatMap((l) => l.scores);
      expect(order.indexOf(c.variantOf!.id), id).toBeLessThan(order.indexOf(id));
    }
    const g = getCurriculumScore('u4-lamm-g')!.score;
    expect(g.keySig).toBe(0);
    expect(g.notes.slice(0, 4).map((n) => n.pitch)).toEqual([71, 69, 67, 69]);
    expect(getCurriculumScore('u5-lamm-d')!.score.keySig).toBe(2);
    expect(getCurriculumScore('u5-freude-f')!.score.keySig).toBe(-1);
    expect(getCurriculumScore('u5-freude-f')!.score.notes[2]).toMatchObject({ pitch: 70, acc: -1 });
  });

  it('marks the exercises whose topic is note duration', () => {
    const flagged = [...CURRICULUM_SCORES].filter(([, c]) => c.score.durationCounts).map(([id]) => id);
    expect(flagged.sort()).toEqual(['u12-legato-staccato', 'u2-fuenfton', 'u4-haltebogen', 'u4-pausen', 'u5-bindebogen', 'u5-staccato']);
    // the lesson says so
    for (const id of flagged) expect(LESSONS.find((l) => l.scores.includes(id))!.text, id).toMatch(/Dauer|zu früh loslässt/);
  });
});
