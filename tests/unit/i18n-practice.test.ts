import { describe, expect, it } from 'vitest';
import { translator, type Bundle, type Messages } from '../../src/shared/i18n/core';
import { scoreMsg, tendencyText } from '../../src/web/components/ScoreView.i18n';
import { practiceMsg } from '../../src/web/pages/Practice.i18n';
import { echoMsg } from '../../src/web/pages/Echo.i18n';
import { earMsg, hubMsg, intervalMsg, partsMsg, readingMsg, rhythmMsg, sightreadMsg, trainerMsg } from '../../src/web/pages/trainers.i18n';

const bundles: Record<string, Bundle<Messages>> = { scoreMsg, practiceMsg, echoMsg, trainerMsg, hubMsg, partsMsg, readingMsg, rhythmMsg, intervalMsg, earMsg, sightreadMsg };

describe('practice and trainer message bundles', () => {
  it('have the same keys and the same placeholders in German and English', () => {
    const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const [name, b] of Object.entries(bundles)) {
      expect(Object.keys(b.en).sort(), name).toEqual(Object.keys(b.de).sort());
      for (const key of Object.keys(b.de)) {
        const de = b.de[key];
        const en = b.en[key];
        expect(typeof en, `${name}.${key}`).toBe(typeof de);
        if (typeof de === 'string' && typeof en === 'string') expect(placeholders(en), `${name}.${key}`).toEqual(placeholders(de));
      }
    }
  });

  it('keeps the German sentences of the practice page as they were', () => {
    const t = translator(practiceMsg, 'de');
    expect(t('nextRunsLeft', { n: 1 })).toBe('Noch 1 sauberer Durchlauf in Folge bis zur nächsten Stufe.');
    expect(t('nextRunsLeft', { n: 2 })).toBe('Noch 2 saubere Durchläufe in Folge bis zur nächsten Stufe.');
    expect(t('firstStarNeeds', { keys: 1, hints: 2, guided: 0 })).toBe('Für den ersten Stern: das ganze Stück mit höchstens 1 falschen Taste und höchstens 2 Markierungen. Kein Zeitdruck – erst schauen, dann greifen.');
    expect(t('firstStarNeeds', { keys: 3, hints: 2, guided: 1 })).toBe('Für den ersten Stern: das ganze Stück mit höchstens 3 falschen Tasten. Kein Zeitdruck – erst schauen, dann greifen.');
    expect(t('hintsBlocked', { shown: 4, limit: 1 })).toBe('Fast ohne Fehler – aber 4-mal hat die Markierung geholfen. Für den ersten Stern: höchstens 1 Markierung. Erst die Note lesen, dann greifen – oder „Tasten markieren“ ausschalten.');
    expect(t('ghostNotes', { n: 2 })).toBe('2 Tasten nur gestreift (sehr leise und kurz) – das zählt nicht als Fehler.');
    expect(t('pct', { n: 60 })).toBe('60 %');
    expect(t('barPass', { n: 3, pass: 3 })).toBe('3 (3. Mal)');
    expect(translator(scoreMsg, 'de')('countWrongNotes', { n: 0 })).toBe('0 falsche Tasten');
    expect(translator(scoreMsg, 'de')('countWrongNotes', { n: 1 })).toBe('1 falsche Taste');
    expect(translator(hubMsg, 'de')('readingMeta', { stage: 1, stages: 7, title: 'C-Lage', due: 1 })).toBe('Stufe 1/7 · C-Lage · 1 Karte fällig');
    expect(translator(readingMsg, 'de')('dueCards', { n: 5 })).toBe('5 Karten fällig');
  });

  it('explains the way from a sharp or flat to the black key in both languages', () => {
    const de = translator(readingMsg, 'de');
    expect(de('accWay', { name: 'Fis', base: 'F', sign: '♯', dir: de('dirRight'), group: de('groupTriplets') }))
      .toBe('Fis = F mit ♯: die schwarze Taste rechts neben F – bei den Drillingen (Dreiergruppe).');
    const en = translator(readingMsg, 'en');
    expect(en('accWay', { name: 'E♭', base: 'E', sign: '♭', dir: en('dirLeft'), group: en('groupTwins') }))
      .toBe('E♭ = E with ♭: the black key just left of E – in the group of two.');
    expect(translator(partsMsg, 'en')('progress', { n: 3, total: 10 })).toBe('3 of 10');
  });

  it('forms English plurals and conditional sentences', () => {
    const t = translator(practiceMsg, 'en');
    expect(t('nextRunsLeft', { n: 1 })).toBe('1 more clean run in a row until the next step.');
    expect(t('nextRunsLeft', { n: 2 })).toBe('2 more clean runs in a row until the next step.');
    expect(t('firstStarNeeds', { keys: 1, hints: 1, guided: 0 })).toBe('For the first star: the whole piece with at most 1 wrong key and at most 1 highlight. No time pressure – look first, then play.');
    expect(t('firstStarNeeds', { keys: 2, hints: 1, guided: 1 })).toBe('For the first star: the whole piece with at most 2 wrong keys. No time pressure – look first, then play.');
    expect(t('hintsBlocked', { shown: 1, limit: 2 })).toContain('helped 1 time. For the first star: at most 2 highlights.');
    expect(t('pct', { n: 60 })).toBe('60%');
    expect(translator(scoreMsg, 'en')('countWrongNotes', { n: 1 })).toBe('1 wrong key');
    expect(translator(hubMsg, 'en')('readingMeta', { stage: 2, stages: 7, title: 'X', due: 3 })).toBe('Stage 2/7 · X · 3 cards due');
  });

  it('words the timing tendency per language without reproach for a clean run', () => {
    expect(tendencyText({ clean: true, tendency: 'eilt', meanDelta: -31.4 }, 'de')).toBe('Sauber – im Schnitt minimal vor dem Klick (31 ms), kein Problem.');
    expect(tendencyText({ clean: true, tendency: 'eilt', meanDelta: -31.4 }, 'en')).toBe('Clean – on average a touch before the click (31 ms), no problem.');
    expect(tendencyText({ clean: false, tendency: 'schleppt', meanDelta: 80 }, 'en')).toBe('On average you are 80 ms after the click. Think the beats a little ahead.');
    expect(tendencyText({ clean: false, tendency: 'ausgeglichen', meanDelta: 2 }, 'de')).toBe('Im Mittel genau auf dem Schlag.');
    expect(tendencyText({ clean: false, tendency: null, meanDelta: null }, 'en')).toBe('No key presses detected – tap along on any key.');
  });
});
