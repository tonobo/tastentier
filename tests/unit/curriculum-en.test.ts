import { describe, expect, it } from 'vitest';
import {
  CURRICULUM_SCORES, ELEMENT_LABEL, ELEMENT_LABEL_EN, LESSONS, STRANDS, UNITS, elementLabel, lessonText, localized, localizedScore,
  scoreKindLabel, scoreTitle, type Lesson,
} from '../../src/shared/curriculum';
import { resolveLessonEn, en } from '../../src/shared/curriculum/build';
import { LICENSE_EN, SCORE_TITLE_EN } from '../../src/shared/curriculum/scores.en';
import { LESSONS_EN, UNITS_EN } from '../../src/shared/curriculum/units.en';
import { EAR_STAGES } from '../../src/shared/ear';
import { CHORDS, INTERVAL_STAGES, makeIntervalQuestion } from '../../src/shared/intervals';
import { lessonBlockErrors, splitLessonText, type LessonSegment } from '../../src/shared/lessonBlocks';
import { GENERIC_INTERVAL_NAMES, GENERIC_INTERVAL_NAMES_EN, INTERVAL_NAMES, INTERVAL_NAMES_EN, genericIntervalName, intervalName } from '../../src/shared/music';
import { RHYTHM_LEVELS, generateRhythm } from '../../src/shared/rhythm';

type Figure = Exclude<LessonSegment, { kind: 'markdown' }>;
const figures = (text: string): Figure[] => splitLessonText(text).filter((s): s is Figure => s.kind !== 'markdown');

/** Lines of a figure block that carry visible words (caption, words under the notes, key labels). */
const WORD_LINE = /^\s*(titel|title|text|T|tasten2?)\s*[:=]/;
const musicLines = (source: string) => source.split('\n').filter((l) => !WORD_LINE.test(l));

/** German that may stay in English text: original song titles and names. */
const KEPT_GERMAN = [/Kuckuck, Kuckuck, ruft’s aus dem Wald/g, /Hänschen klein/g, /Für Elise/g, /Türk/g];
const GERMAN = /[äöüßÄÖÜ„]|\b(und|oder|der|die|das|nicht|ist|mit|auf|Takt|Fingersatz|Lage|Dur|Moll|Viertel|Halbe|Achtel|Ton|Töne|Noten)\b/;
const withoutKept = (s: string) => KEPT_GERMAN.reduce((out, re) => out.replace(re, ''), s);

describe('English curriculum', () => {
  it('has English text for every unit', () => {
    expect(Object.keys(UNITS_EN).sort()).toEqual(UNITS.map((u) => u.id).sort());
    for (const u of UNITS) {
      expect(u.en, u.id).toBeDefined();
      for (const field of ['title', 'summary', 'period'] as const) {
        expect(u.en![field].trim(), `${u.id}.${field}`).not.toBe('');
        expect(u.en![field], `${u.id}.${field}`).not.toMatch(GERMAN);
      }
      expect(u.en!.title, u.id).not.toBe(u.title);
      expect(u.en!.period, u.id).toMatch(/^(Weeks?|Months?) \d+(–\d+)?$/);
      expect(u.en!.period.replace(/\D+/g, ' '), u.id).toBe(u.period.replace(/\D+/g, ' '));
    }
  });

  it('has English title, goals, text and checklist for every lesson', () => {
    expect(Object.keys(LESSONS_EN).sort()).toEqual(LESSONS.map((l) => l.id).sort());
    for (const l of LESSONS) {
      const e = l.en;
      expect(e, l.id).toBeDefined();
      expect(e!.title.trim(), l.id).not.toBe('');
      expect(e!.title, l.id).not.toBe(l.title);
      expect(e!.text.length, l.id).toBeGreaterThan(l.text.length * 0.6);
      expect(e!.goals.length, `${l.id} goals`).toBe(l.goals.length);
      for (const g of e!.goals) expect(g.trim(), `${l.id} goal`).not.toBe('');
      // ticked checklist items are stored by index, so the lists must line up
      expect(e!.checklist?.length, `${l.id} checklist`).toBe(l.checklist?.length);
      for (const c of e!.checklist ?? []) expect(c.trim(), `${l.id} checklist`).not.toBe('');
    }
  });

  it('leaves no German in the English texts', () => {
    for (const l of LESSONS) {
      const e = l.en!;
      for (const s of [e.title, ...e.goals, ...(e.checklist ?? []), e.text]) {
        const prose = withoutKept(s.replace(/^```[\s\S]*?^```$/gm, ''));
        expect(prose.match(GERMAN)?.[0], `${l.id}: ${prose.slice(0, 60)}`).toBeUndefined();
      }
      // German octave names (c¹, c²) only appear where the lesson explains them
      if (l.id !== 'u3-klaviersystem') expect(e.text.replace(/^```[\s\S]*?^```$/gm, ''), l.id).not.toMatch(/[a-h][¹²³]/);
    }
  });

  it('shows the same figures in both languages', () => {
    let count = 0;
    for (const l of LESSONS) {
      expect(lessonBlockErrors(l.en!.text), l.id).toEqual([]);
      const de = figures(l.text);
      const enFigs = figures(l.en!.text);
      expect(enFigs.map((f) => f.kind), l.id).toEqual(de.map((f) => f.kind));
      de.forEach((d, i) => {
        const e = enFigs[i];
        const where = `${l.id}, figure ${i + 1}`;
        count++;
        // everything but the visible words is the same text
        expect(musicLines(e.source), where).toEqual(musicLines(d.source));
        if (d.kind === 'noten' && e.kind === 'noten') {
          const { score: ds, caption: dc, ...dOpts } = d.figure!;
          const { score: es, caption: ec, ...eOpts } = e.figure!;
          expect(eOpts, where).toEqual(dOpts);
          expect({ ...es, title: '', lyrics: undefined }, where).toEqual({ ...ds, title: '', lyrics: undefined });
          expect(es.lyrics?.map((x) => x.start), where).toEqual(ds.lyrics?.map((x) => x.start));
          for (const [j, word] of (es.lyrics ?? []).entries()) expect(word.text, where).not.toBe(ds.lyrics![j].text);
          expect(!!ec, where).toBe(!!dc);
          if (dc) expect(ec, where).not.toBe(dc);
          if (ec) expect(withoutKept(ec), where).not.toMatch(GERMAN);
        } else if (d.kind === 'tastatur' && e.kind === 'tastatur') {
          const strip = (f: NonNullable<typeof d.figure>) => ({ from: f.from, to: f.to, names: f.names, keys: f.keys.map(({ label: _label, ...k }) => k) });
          expect(strip(e.figure!), where).toEqual(strip(d.figure!));
          // finger numbers stay, words and note names are translated
          d.figure!.keys.forEach((k, j) => {
            const label = e.figure!.keys[j].label;
            if (k.label === undefined || /^\d+$/.test(k.label)) expect(label, where).toBe(k.label);
            else expect(label, where).toBeTruthy();
          });
          expect(!!e.figure!.caption, where).toBe(!!d.figure!.caption);
          if (d.figure!.caption) expect(e.figure!.caption, where).not.toBe(d.figure!.caption);
          if (e.figure!.caption) expect(withoutKept(e.figure!.caption), where).not.toMatch(GERMAN);
        }
      });
    }
    expect(count).toBeGreaterThan(90);
  });

  it('writes English note names in figure labels', () => {
    const labels = LESSONS.flatMap((l) => figures(l.en!.text)).flatMap((f) => (f.kind === 'tastatur' ? f.figure!.keys.map((k) => k.label ?? '') : []));
    expect(labels).toContain('F♯');
    expect(labels).toContain('C4');
    expect(labels).toContain('B');
    for (const label of labels) expect(label).not.toMatch(/^(H|Fis|c¹|c²)$/);
  });

  it('keeps ids, scores and structure shared between the languages', () => {
    for (const l of LESSONS) {
      const e = localized(l, 'en');
      expect(e).not.toBe(l);
      expect({ ...e, title: '', goals: [], text: '', checklist: undefined }).toEqual({ ...l, title: '', goals: [], text: '', checklist: undefined });
      expect(e.scores).toBe(l.scores);
      expect(e.title).toBe(l.en!.title);
      expect(lessonText(l, 'en')).toBe(l.en!.text);
    }
    for (const u of UNITS) {
      const e = localized(u, 'en');
      expect(e.lessons).toBe(u.lessons);
      expect([e.id, e.n, e.title, e.period]).toEqual([u.id, u.n, u.en!.title, u.en!.period]);
    }
  });

  it('defaults to German and returns stable objects', () => {
    const l = LESSONS[0];
    expect(localized(l)).toBe(l);
    expect(localized(l, 'de')).toBe(l);
    expect(lessonText(l)).toBe(l.text);
    expect(localized(l, 'en')).toBe(localized(l, 'en'));
    const plain = { title: 'Nur Deutsch' } as { title: string; en?: { title: string } };
    expect(localized(plain, 'en')).toBe(plain);
  });

  it('fails loudly when figures and English captions do not line up', () => {
    const lesson: Pick<Lesson, 'id' | 'text'> = { id: 'x', text: 'A\n\n```noten\ntitel: Bild\nR: c\'4 d\' e\' f\' |\nT: Wort:1 |\n```\n\n```tastatur\ntasten: c\'=1 fis\'=Fis\n```' };
    const ok = resolveLessonEn(lesson, en('T', [], (f) => `${f('Picture', { words: 'Word:1 |' })}\n${f(undefined, { keys: 'c\'=1 fis\'=F♯' })}`));
    expect(ok.text).toContain('titel: Picture');
    expect(ok.text).toContain('T: Word:1 |');
    expect(ok.text).toContain('fis\'=F♯');
    expect(ok.text).not.toMatch(/Bild|Wort|Fis/);
    expect(lessonBlockErrors(ok.text)).toEqual([]);
    expect(() => resolveLessonEn(lesson, en('T', [], (f) => f('Picture', { words: 'Word:1 |' })))).toThrow(/uses 1 of 2 figures/);
    expect(() => resolveLessonEn(lesson, en('T', [], (f) => `${f(undefined, { words: 'Word:1 |' })}${f(undefined, { keys: 'c\'=1' })}`))).toThrow(/no caption/);
    expect(() => resolveLessonEn(lesson, en('T', [], (f) => `${f('Picture')}${f(undefined, { keys: 'c\'=1' })}`))).toThrow(/no words/);
    expect(() => resolveLessonEn(lesson, en('T', [], (f) => `${f('Picture', { words: 'Word:1 |' })}${f()}`))).toThrow(/no keys/);
    expect(() => resolveLessonEn(lesson, en('T', [], (f) => `${f('Picture', { words: 'Word:1 |' })}${f('Caption', { keys: 'c\'=1' })}`))).toThrow(/no such line/);
    expect(() => resolveLessonEn(lesson, en('T', [], (f) => `${f('Picture', { words: 'Word:1 |' })}${f(undefined, { keys: 'c\'=1' })}${f()}`))).toThrow(/more figures/);
  });
});

describe('English score titles', () => {
  it('has an English title and licence line for every score', () => {
    expect(Object.keys(SCORE_TITLE_EN).sort()).toEqual([...CURRICULUM_SCORES.keys()].sort());
    for (const [id, c] of CURRICULUM_SCORES) {
      const e = localizedScore(c.score, 'en');
      expect(e.title.trim(), id).not.toBe('');
      expect(withoutKept(e.title), id).not.toMatch(GERMAN);
      expect(c.score.license, id).toBeTruthy();
      expect(LICENSE_EN[c.score.license!], `${id}: ${c.score.license}`).toBeTruthy();
      expect(e.license, id).toBe(LICENSE_EN[c.score.license!]);
      expect(e.license, id).not.toMatch(GERMAN);
      // everything else is the very same data
      expect(e.notes, id).toBe(c.score.notes);
      expect({ ...e, title: '', license: '' }, id).toEqual({ ...c.score, title: '', license: '' });
      expect(scoreTitle(id, 'en'), id).toBe(e.title);
      expect(scoreTitle(id), id).toBe(c.score.title);
    }
  });

  it('uses the well-known English song titles and English note names', () => {
    expect(scoreTitle('u2-lamm', 'en')).toBe('Mary Had a Little Lamb');
    expect(scoreTitle('u2-freude', 'en')).toMatch(/^Ode to Joy/);
    expect(scoreTitle('u5-weihnachtsmann', 'en')).toMatch(/^Twinkle, Twinkle, Little Star/);
    expect(scoreTitle('u4-haenschen', 'en')).toMatch(/^Lightly Row/);
    expect(scoreTitle('u1-weisse-tasten', 'en')).toBe('C D E – F G A B');
    expect(scoreTitle('u5-lamm-d', 'en')).toBe('Mary Had a Little Lamb in the D position');
    expect(scoreTitle('nope', 'en')).toBeUndefined();
  });

  it('defaults to German, is stable, and leaves foreign scores alone', () => {
    const score = CURRICULUM_SCORES.get('u2-lamm')!.score;
    expect(localizedScore(score)).toBe(score);
    expect(localizedScore(score, 'en')).toBe(localizedScore(score, 'en'));
    // a copy of a curriculum score (e.g. one hand only) is still translated
    expect(localizedScore({ ...score, notes: [] }, 'en').title).toBe('Mary Had a Little Lamb');
    // a custom score that reuses an id, or has its own licence text, keeps its words
    const custom = { ...score, title: 'Mein Stück', license: 'privat' };
    expect(localizedScore(custom, 'en')).toBe(custom);
    expect(localizedScore(generateRhythm(0, 1), 'en').license).toBe('generated');
  });
});

describe('English names of curriculum terms', () => {
  it('names every notation element, score kind and strand', () => {
    expect(Object.keys(ELEMENT_LABEL_EN)).toEqual(Object.keys(ELEMENT_LABEL));
    for (const id of Object.keys(ELEMENT_LABEL)) {
      expect(elementLabel(id), id).toBe(ELEMENT_LABEL[id]);
      expect(elementLabel(id, 'en'), id).toBe(ELEMENT_LABEL_EN[id]);
      expect(elementLabel(id, 'en'), id).not.toMatch(GERMAN);
    }
    expect(elementLabel('note:viertel', 'en')).toBe('quarter note');
    expect(elementLabel('vorzeichnung:-2', 'en')).toContain('B♭ major');
    expect(elementLabel('unknown', 'en')).toBe('unknown');
    expect(scoreKindLabel('lesestueck')).toBe('Lesestück');
    expect(scoreKindLabel('lesestueck', 'en')).toBe('Reading piece');
    for (const s of STRANDS) {
      expect(localized(s, 'en').title, s.id).not.toBe(s.title);
      expect(localized(s, 'en').blurb, s.id).not.toMatch(GERMAN);
      expect(localized(s).title, s.id).toBe(s.title);
    }
  });

  it('names intervals', () => {
    expect(Object.keys(INTERVAL_NAMES_EN)).toEqual(Object.keys(INTERVAL_NAMES));
    expect(Object.keys(GENERIC_INTERVAL_NAMES_EN)).toEqual(Object.keys(GENERIC_INTERVAL_NAMES));
    expect(intervalName(3)).toBe('kleine Terz');
    expect(intervalName(3, 'en')).toBe('minor third');
    expect(intervalName(7, 'en')).toBe('perfect fifth');
    expect(intervalName(13, 'en')).toBe('');
    expect(genericIntervalName(3)).toBe('Terz');
    expect(genericIntervalName(3, 'en')).toBe('Third');
    expect(genericIntervalName(8, 'en')).toBe('Octave');
  });

  it('names trainer stages, rhythm levels and chords', () => {
    for (const s of [...INTERVAL_STAGES, ...EAR_STAGES, ...RHYTHM_LEVELS]) {
      const e = localized(s, 'en');
      expect(e.title, s.id).not.toBe(s.title);
      expect(e.title, s.id).not.toMatch(GERMAN);
      expect([e.id, e.requires], s.id).toEqual([s.id, s.requires]);
    }
    for (const lv of RHYTHM_LEVELS) {
      const e = localized(lv, 'en');
      expect(e.news, lv.id).not.toMatch(GERMAN);
      expect(e.count, lv.id).not.toMatch(GERMAN);
      expect(e.cells, lv.id).toBe(lv.cells);
    }
    expect(localized(RHYTHM_LEVELS[6], 'en').count).toBe('1 e and a 2 e and a');
    for (const c of CHORDS) {
      expect(localized(c, 'en').explain, c.symbol).not.toMatch(GERMAN);
      expect(localized(c, 'en').explain, c.symbol).toMatch(/^[A-G]\d – /);
    }
  });

  it('produces chord explanations and rhythm titles in the requested language', () => {
    const unlocked = new Set(['akkorde']);
    const rng = () => 0.1;
    const de = makeIntervalQuestion('akkorde', unlocked, rng)!;
    const enQ = makeIntervalQuestion('akkorde', unlocked, rng, {}, 'en')!;
    expect(enQ.itemId).toBe(de.itemId);
    expect(de.explain).toBe(CHORDS.find((c) => c.explain === de.explain)!.explain);
    expect(enQ.explain).toBe(CHORDS.find((c) => c.explain === de.explain)!.en!.explain);
    expect(generateRhythm(2, 7).title).toBe('Rhythmus Stufe 3');
    expect(generateRhythm(2, 7, undefined, 'en').title).toBe('Rhythm level 3');
    expect(generateRhythm(2, 7, undefined, 'en').notes).toEqual(generateRhythm(2, 7).notes);
  });

  it('reports figure errors in the requested language', () => {
    const broken = '```tastatur\nvon: x\n```\n\n```noten quatsch\nR: c\'1 |\n```\n\n```tastatur\nvon: c';
    expect(lessonBlockErrors(broken)).toEqual([
      'tastatur: von: „x“ ist kein Ton (Beispiele: c, c\', fis\', b).',
      'noten: Unbekannte Option „quatsch“ (erlaubt: namen, namen=oktave, zaehlen, ohne-finger, ohne-takt).',
      'tastatur: Der Block „tastatur“ wird nicht mit ``` geschlossen.',
    ]);
    expect(lessonBlockErrors(broken, 'en')).toEqual([
      'tastatur: von: “x” is not a note (examples: c, c\', fis\', b).',
      'noten: Unknown option “quatsch” (allowed: namen, namen=oktave, zaehlen, ohne-finger, ohne-takt).',
      'tastatur: The block “tastatur” is not closed with ```.',
    ]);
  });
});
