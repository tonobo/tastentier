// What the tool cards in the chat say: one-line outcomes of the teacher's tools, in the learner's language.
// (The labels sit next to each tool definition; these are the texts with numbers in them.)

import { quote } from '../../shared/format.js';
import { defineMessages, formatDate, plural, translator, type Lang } from '../../shared/i18n/core.js';

export const toolMsg = defineMessages({
  de: {
    profileRead: 'Profil gelesen',
    notes: '{n} Notiz|{n} Notizen',
    pieces: '{n} Stück im Überblick|{n} Stücke im Überblick',
    attempts: '{n} Versuch gefunden|{n} Versuche gefunden',
    noAttempts: 'Keine Versuche in diesem Zeitraum',
    readingStage: 'Stufe {stage} von {of}, {cards} Karten gesehen',
    units: '{n} Einheit|{n} Einheiten',
    plan: 'Tagesplan mit {blocks} Blöcken, {minutes} Min.',
    noteSaved: 'Notiz gespeichert',
    noteUpdated: 'Notiz aktualisiert',
    milestoneAwarded: 'Meilenstein vergeben',
    milestoneHad: 'Meilenstein war schon erreicht',
    exerciseSaved: 'Übung {title} angelegt',
    spots: '{n} Problemstelle gefunden|{n} Problemstellen gefunden',
    noSpots: 'Keine wiederkehrende Problemstelle',
    directiveSaved: 'Vorgabe gesetzt, gilt bis {date}',
    directiveSet: 'Vorgabe gesetzt',
    directiveRevoked: 'Vorgabe aufgehoben',
    feedbackSaved: 'Rückmeldung für die Startseite geschrieben',
    feedbackTips: 'Rückmeldung mit {n} Tipp geschrieben|Rückmeldung mit {n} Tipps geschrieben',
    failed: 'Hat nicht geklappt',
    working: 'Arbeitet …',
  },
  en: {
    profileRead: 'Profile read',
    notes: '{n} note|{n} notes',
    pieces: '{n} piece at a glance|{n} pieces at a glance',
    attempts: '{n} attempt found|{n} attempts found',
    noAttempts: 'No attempts in this period',
    readingStage: 'Stage {stage} of {of}, {cards} cards seen',
    units: '{n} unit|{n} units',
    plan: 'Daily plan with {blocks} blocks, {minutes} min',
    noteSaved: 'Note saved',
    noteUpdated: 'Note updated',
    milestoneAwarded: 'Milestone awarded',
    milestoneHad: 'Milestone had already been reached',
    exerciseSaved: 'Exercise {title} created',
    spots: '{n} problem spot found|{n} problem spots found',
    noSpots: 'No recurring problem spot',
    directiveSaved: 'Directive set, valid until {date}',
    directiveSet: 'Directive set',
    directiveRevoked: 'Directive lifted',
    feedbackSaved: 'Feedback written for the start page',
    feedbackTips: 'Feedback with {n} tip written|Feedback with {n} tips written',
    failed: 'Did not work',
    working: 'Working …',
  },
});

export type ToolMsgKey = keyof (typeof toolMsg)['de'];

/** A text of the tool cards; keys with "one|other" forms take `n`. */
export function toolText(lang: Lang, key: ToolMsgKey, params: Record<string, string | number> = {}): string {
  const raw = translator(toolMsg, lang)(key, {});
  if (raw.includes('|') && typeof params.n === 'number') {
    const [one, other] = raw.split('|');
    return plural(lang, params.n, { one, other }, Object.fromEntries(Object.entries(params).filter(([k]) => k !== 'n')));
  }
  return translator(toolMsg, lang)(key, params);
}

/** Small readers for the JSON a tool returned (it may be anything – a summary never throws). */
export const count = (x: unknown): number => (Array.isArray(x) ? x.length : 0);
export const field = (x: unknown, ...path: string[]): unknown => path.reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), x);

export function directiveSummary(result: unknown, lang: Lang): string {
  const until = field(result, 'valid_until');
  return typeof until === 'string' ? toolText(lang, 'directiveSaved', { date: formatDate(lang, until, { day: 'numeric', month: 'long' }) }) : toolText(lang, 'directiveSet');
}

export const quoted = (title: unknown, lang: Lang) => quote(String(title ?? ''), lang);
