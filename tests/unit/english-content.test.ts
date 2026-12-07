// With English as the language no German may reach the learner: every text of the curriculum and of the shared
// text producers is scanned with the German detector (tests/support/german.ts). The end-to-end suite does the
// same on the rendered pages.

import { describe, expect, it } from 'vitest';
import { CURRICULUM_SCORES, LESSONS, STRANDS, UNITS, elementLabel, localized, localizedScore, notationElements, scoreKindLabel } from '../../src/shared/curriculum';
import { EAR_STAGES } from '../../src/shared/ear';
import { DRILL_KINDS, drillStages, drillTitle, gateText } from '../../src/shared/gating';
import { INTERVAL_STAGES } from '../../src/shared/intervals';
import { splitLessonText } from '../../src/shared/lessonBlocks';
import { lessonTitle, scoreTitle, stageTitle } from '../../src/shared/localTitles';
import { mascotStages, milestones } from '../../src/shared/milestones';
import { genericIntervalName, intervalName } from '../../src/shared/music';
import { parseScoreText, ScoreParseError } from '../../src/shared/parser';
import { MASCOT_LINES } from '../../src/shared/plan.i18n';
import { planKindLabel } from '../../src/shared/plan';
import { generateRhythm, RHYTHM_LEVELS } from '../../src/shared/rhythm';
import { generateSightread, SIGHTREAD_STAGES } from '../../src/shared/sightread';
import { errorClassLabel, READING_STAGES, readingStageText } from '../../src/shared/srs';
import { germanWords } from '../support/german';

/** The text a learner sees of a lesson: markdown, figure captions, key labels and words under the notes. */
function visibleLessonText(text: string): string {
  return splitLessonText(text, 'en')
    .map((s) => {
      if (s.kind === 'markdown') return s.text;
      if (s.error || !s.figure) return s.error ?? '';
      if (s.kind === 'noten') return [s.figure.caption, ...(s.figure.score.lyrics ?? []).map((l) => l.text)].join('\n');
      return [s.figure.caption, ...s.figure.keys.map((k) => k.label)].join('\n');
    })
    .join('\n');
}

describe('German detector', () => {
  it('finds German and lets English and the allowed names pass', () => {
    expect(germanWords('Spiele die Töne mit der rechten Hand.')).toEqual(['Töne', 'mit', 'der', 'rechten']);
    expect(germanWords('Takt 3, linke Hand')).toEqual(['Takt', 'linke']);
    expect(germanWords('Play the notes with your right hand, one finger per key. Der Tag')).toEqual(['Der']);
    expect(germanWords('Für Elise (opening) · Lightly Row (Hänschen klein, part 1) · Deutsch')).toEqual([]);
    expect(germanWords('takt: 3/4', ['takt:'])).toEqual([]);
  });
});

describe('English content has no German', () => {
  it('units, lessons and strands', () => {
    const found: Record<string, string[]> = {};
    const check = (where: string, text: string) => {
      const g = germanWords(text);
      if (g.length) found[where] = g;
    };
    for (const s of STRANDS) check(`strand ${s.id}`, `${localized(s, 'en').title}\n${localized(s, 'en').blurb}`);
    for (const u of UNITS) {
      const x = localized(u, 'en');
      expect(x, u.id).not.toBe(u); // every unit is translated
      check(`unit ${u.id}`, [x.title, x.summary, x.period].join('\n'));
    }
    for (const l of LESSONS) {
      const x = localized(l, 'en');
      expect(x, l.id).not.toBe(l);
      check(`lesson ${l.id}`, [x.title, ...x.goals, ...(x.checklist ?? []), visibleLessonText(x.text)].join('\n'));
      expect(lessonTitle(l, 'en')).toBe(x.title);
      expect(lessonTitle(l.id, 'en')).toBe(x.title);
      expect(lessonTitle(l, 'de')).toBe(l.title);
    }
    expect(found).toEqual({});
  });

  it('scores: titles, licence lines, words under the notes, kinds and notation elements', () => {
    const found: Record<string, string[]> = {};
    for (const [id, c] of CURRICULUM_SCORES) {
      const s = localizedScore(c.score, 'en');
      const g = germanWords([s.title, s.license, s.composer, scoreKindLabel(c.kind, 'en'), ...[...notationElements(c.score)].map((e) => elementLabel(e, 'en'))].join('\n'));
      if (g.length) found[id] = g;
      expect(scoreTitle(id, 'en')).toBe(s.title);
      expect(scoreTitle(id, 'de')).toBe(c.score.title);
    }
    expect(found).toEqual({});
    expect(scoreTitle('custom-1', 'en', { 'custom-1': 'Mein Lied' })).toBe('Mein Lied');
    expect(scoreTitle('unknown', 'en')).toBe('unknown');
  });

  it('trainer stages, gates and generated exercises', () => {
    const texts: string[] = [];
    for (const kind of DRILL_KINDS) {
      texts.push(drillTitle(kind, 'en'));
      for (const s of drillStages(kind)) texts.push(stageTitle(s, 'en'), localized(s, 'en').title, gateText(s, 'en'));
    }
    for (const s of [...READING_STAGES, ...RHYTHM_LEVELS, ...SIGHTREAD_STAGES, ...INTERVAL_STAGES, ...EAR_STAGES]) {
      expect(stageTitle(s, 'en'), s.id).not.toBe(s.title);
      expect(stageTitle(s, 'de')).toBe(s.title);
      texts.push(stageTitle(s, 'en'));
    }
    READING_STAGES.forEach((_s, i) => texts.push(readingStageText(i, 'en').title, readingStageText(i, 'en').hint));
    for (const l of RHYTHM_LEVELS) texts.push(localized(l, 'en').news, localized(l, 'en').count);
    RHYTHM_LEVELS.forEach((_l, i) => texts.push(generateRhythm(i, 7, undefined, 'en').title));
    texts.push(generateSightread({ seed: 3, hands: 'R', range: { R: [60, 67], L: [48, 55] }, difficulty: 0 }, 'en').title);
    for (let n = 1; n <= 8; n++) texts.push(genericIntervalName(n, 'en'));
    for (let n = 0; n <= 12; n++) texts.push(intervalName(n, 'en'));
    for (const cls of ['octave', 'clef', 'neighbor', 'accidental', 'other'] as const) texts.push(errorClassLabel(cls, 'en'));
    expect(germanWords(texts.join('\n'))).toEqual([]);
  });

  it('milestones, mascot and plan labels', () => {
    const texts = [
      ...milestones('en').flatMap((m) => [m.title, m.description]),
      ...mascotStages('en').flatMap((s) => [s.name, s.accessory]),
      ...Object.values(MASCOT_LINES.en).flat(),
      ...(['warmup', 'reading', 'rhythm', 'intervals', 'sightread', 'ear', 'piece', 'review', 'new', 'boss', 'extra'] as const).map((k) => planKindLabel(k, 'en')),
    ];
    expect(germanWords(texts.join('\n'))).toEqual([]);
  });
});

describe('score text format errors in both languages', () => {
  const error = (text: string): ScoreParseError => {
    try {
      parseScoreText(text);
    } catch (e) {
      if (e instanceof ScoreParseError) return e;
      throw e;
    }
    throw new Error('expected a parse error');
  };

  it('keeps the German message and offers the English one', () => {
    const short = error("takt: 3/4\nR: c'4 d' |");
    expect(short.message).toBe('Takt 1 (rechte Hand): 2 statt 3 Viertel.');
    expect(short.localized('de')).toBe(short.message);
    expect(short.localized('en')).toBe('Bar 1 (right hand): 2 instead of 3 quarter notes.');

    const dotted = error("R: c'4. d'4 e'4 f'4 |");
    expect(dotted.message).toBe('Takt 1 (rechte Hand): 4,5 statt 4 Viertel.');
    expect(dotted.localized('en')).toBe('Bar 1 (right hand): 4.5 instead of 4 quarter notes.');

    const token = error("L: c1 | x4 |");
    expect(token.message).toBe("Takt 2 (linke Hand), „x4“: nicht lesbar. Beispiele: c'4, fis8., r2, <c e g>1, d'4-2.");
    expect(token.localized('en')).toBe("Bar 2 (left hand), “x4”: cannot read this. Examples: c'4, fis8., r2, <c e g>1, d'4-2.");

    expect(error('tempo: 999\nR: c1 |').localized('en')).toBe('Invalid tempo “999” (20–300).');
    expect(error('nothing here').localized('en')).toBe('No voice found. Start a line with “R:” (right hand) or “L:” (left hand).');
  });

  it('repeat errors are translated too', () => {
    const volta = error("R: |: c'1 | [1 d'1 | [2 e'1 |");
    expect(volta.message).toBe('Klammer 1 muss mit einem Wiederholungszeichen „:|“ enden.');
    expect(volta.localized('en')).toBe('The first ending must end with a repeat sign “:|”.');
  });

  it('no English message contains German', () => {
    const samples = ["takt: 3/4\nR: c'4 d' |", "L: c1 | x4 |", 'tonart: X\nR: c1 |', 'takt: 9\nR: c1 |', "R: c'4. d'4 e'4 f'4 |", 'R: <c e 1 |', "R: c'1) |", "R: r4-1 r r r |", "R: c''''''''1 |", "D: laut | \nR: c1 |"];
    for (const s of samples) expect(germanWords(error(s).localized('en'), ['fis']), s).toEqual([]);
  });
});
