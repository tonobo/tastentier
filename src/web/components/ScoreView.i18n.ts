// Texts of the score view and the judgment words shared by every result panel (practice page, rhythm and
// sight-reading trainers).

import { defineMessages, plural, translator, type Lang } from '../../shared/i18n/core';
import type { PlayResult } from '../../shared/engine/play';

export const scoreMsg = defineMessages({
  de: {
    scoreAria: 'Noten: {title}',
    untitled: 'Ohne Titel',
    legendAria: 'Farben im Notenbild',
    perfect: 'perfekt',
    good: 'gut',
    ok: 'ok',
    early: 'zu früh',
    late: 'zu spät',
    missed: 'verpasst',
    wrongNote: 'falsche Taste',
    countPerfect: '{n} perfekt',
    countGood: '{n} gut',
    countOk: '{n} ok',
    countMissed: '{n} verpasst',
    countWrongNotes: (p) => plural('de', Number(p.n), { one: '{n} falsche Taste', other: '{n} falsche Tasten' }),
    tendencyNone: 'Keine Anschläge erkannt – klopfe auf einer beliebigen Taste mit.',
    tendencyBalanced: 'Im Mittel genau auf dem Schlag.',
    tendencyCleanEarly: 'Sauber – im Schnitt minimal vor dem Klick ({ms} ms), kein Problem.',
    tendencyCleanLate: 'Sauber – im Schnitt minimal nach dem Klick ({ms} ms), kein Problem.',
    tendencyEarly: 'Du bist im Schnitt {ms} ms vor dem Klick. Lass den Klick kommen und zähle laut mit.',
    tendencyLate: 'Du bist im Schnitt {ms} ms nach dem Klick. Denk die Schläge etwas voraus.',
  },
  en: {
    scoreAria: 'Score: {title}',
    untitled: 'Untitled',
    legendAria: 'Colours in the score',
    perfect: 'perfect',
    good: 'good',
    ok: 'ok',
    early: 'too early',
    late: 'too late',
    missed: 'missed',
    wrongNote: 'wrong key',
    countPerfect: '{n} perfect',
    countGood: '{n} good',
    countOk: '{n} ok',
    countMissed: '{n} missed',
    countWrongNotes: (p) => plural('en', Number(p.n), { one: '{n} wrong key', other: '{n} wrong keys' }),
    tendencyNone: 'No key presses detected – tap along on any key.',
    tendencyBalanced: 'On average exactly on the beat.',
    tendencyCleanEarly: 'Clean – on average a touch before the click ({ms} ms), no problem.',
    tendencyCleanLate: 'Clean – on average a touch after the click ({ms} ms), no problem.',
    tendencyEarly: 'On average you are {ms} ms before the click. Let the click come to you and count out loud.',
    tendencyLate: 'On average you are {ms} ms after the click. Think the beats a little ahead.',
  },
});

/** Timing feedback: no reproach for a clean run that sits a few ms before or after the click. */
export function tendencyText(r: Pick<PlayResult, 'clean' | 'tendency' | 'meanDelta'>, lang: Lang): string {
  const t = translator(scoreMsg, lang);
  const ms = Math.abs(r.meanDelta ?? 0).toFixed(0);
  if (!r.tendency) return t('tendencyNone');
  if (r.tendency === 'ausgeglichen') return t('tendencyBalanced');
  if (r.clean) return t(r.tendency === 'eilt' ? 'tendencyCleanEarly' : 'tendencyCleanLate', { ms });
  return t(r.tendency === 'eilt' ? 'tendencyEarly' : 'tendencyLate', { ms });
}
