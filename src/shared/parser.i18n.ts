// Error messages of the score text format (parser.ts) and of repeat signs (repeats.ts).
//
// Errors are thrown as a key with parameters (`TextRef`) and rendered when they are shown, so the same error can
// be reported in German (the default `message`) and in English (`error.localized('en')`). A parameter may itself
// be a reference ("bar 3 (right hand)") or a number that is written with the decimal separator of the language.

import { defineMessages, translator, type Lang, type Params } from './i18n/core.js';

export const parserMsg = defineMessages({
  de: {
    unknownKey: 'Unbekannte Tonart „{value}“ (z. B. C, G, F, B, a-Moll oder eine Zahl von -7 bis 7).',
    badDuration: '{where}: Ungültige Notendauer „{num}“ (erlaubt: 1, 2, 4, 8, 16, 32).',
    chordUnclosed: 'Akkordklammer „<“ wird nicht geschlossen.',
    badTimeSig: 'Ungültige Taktart „{value}“ (z. B. 4/4, 3/4, 6/8).',
    badTempo: 'Ungültiges Tempo „{value}“ (20–300).',
    badPickup: 'Ungültiger Auftakt „{value}“ (Länge in Vierteln).',
    badClefs: 'Ungültige Schlüssel „{value}“ (z. B. treble/bass).',
    pickupTooLong: 'Der Auftakt muss kürzer als ein Takt sein.',
    noVoice: 'Keine Stimme gefunden. Beginne eine Zeile mit „R:“ (rechte Hand) oder „L:“ (linke Hand).',
    textBeforeVoice: 'Unerwarteter Text vor der ersten Stimme: „{text}“.',
    handR: 'rechte Hand',
    handL: 'linke Hand',
    handA: 'Akkorde',
    handD: 'Dynamik',
    handP: 'Pedal',
    handT: 'Text',
    barLength: 'Takt {bar} ({hand}): {have} statt {want} Viertel.',
    voltaPlace: 'Takt {bar} ({hand}): Klammern „{tok}“ stehen am Taktanfang bzw. nach dem Taktstrich.',
    repeatAtStart: 'Ein Wiederholungszeichen „:|“ kann nicht am Anfang stehen.',
    where: 'Takt {bar} ({hand}), „{tok}“',
    dynamicsSyntax: '{where}: Dynamik schreibt man als Zeichen:Dauer, z. B. p:1, f:2, cresc:1 oder dim:2 (_ = keine Angabe).',
    pedalSyntax: '{where}: Pedal schreibt man als ped:Dauer, Pausen als _:Dauer, z. B. ped:1 | _:2 ped:2.',
    textSyntax: '{where}: Text schreibt man als Wort:Dauer, z. B. Viertel:4 (_ = kein Text, Unterstrich im Wort = Leerzeichen).',
    chordSymbolSyntax: '{where}: Akkorde schreibt man als Symbol:Dauer, z. B. C:1 oder G7:2.',
    unknownChordSymbol: '{where}: Unbekanntes Akkordsymbol.',
    chordUnreadable: '{where}: Akkord nicht lesbar.',
    dotNeedsDuration: '{where}: Punktierung braucht eine Dauer davor (z. B. 4.). Staccato schreibt man „-.“.',
    notAPitch: '{where}: „{part}“ ist kein gültiger Ton.',
    unreadable: "{where}: nicht lesbar. Beispiele: c'4, fis8., r2, <c e g>1, d'4-2.",
    restMarks: '{where}: Pausen haben weder Fingersatz noch Artikulation.',
    slurNotOpen: '{where}: „)“ ohne geöffneten Bindebogen.',
    slurStillOpen: '{where}: Der vorige Bindebogen ist noch offen – erst mit „)“ schließen.',
    slurUnclosed: 'Ein Bindebogen ({hand}) wird nicht mit „)“ geschlossen.',
    barIncomplete: 'Takt {bar} ({hand}) ist unvollständig: {have} statt {want} Viertel.',
    noNotes: 'Das Stück enthält keine Noten.',
    tooLong: 'Das Stück ist zu lang (mehr als 4000 Noten).',
    outsideKeyboard: '{where}: Ton liegt außerhalb der Klaviatur.',
    repeatEndless: 'Die Wiederholungszeichen ergeben keine endliche Reihenfolge.',
    voltaNeedsRepeat: 'Klammer 1 muss mit einem Wiederholungszeichen „:|“ enden.',
    pickupRepeated: 'Der Auftakt kann nicht wiederholt werden.',
    barNeverPlayed: 'Takt {bar} wird wegen der Wiederholungszeichen nie gespielt.',
  },
  en: {
    unknownKey: 'Unknown key “{value}” (e.g. C, G, F, B, a-Moll or a number from -7 to 7).',
    badDuration: '{where}: invalid note length “{num}” (allowed: 1, 2, 4, 8, 16, 32).',
    chordUnclosed: 'The chord bracket “<” is never closed.',
    badTimeSig: 'Invalid time signature “{value}” (e.g. 4/4, 3/4, 6/8).',
    badTempo: 'Invalid tempo “{value}” (20–300).',
    badPickup: 'Invalid upbeat “{value}” (length in quarter notes).',
    badClefs: 'Invalid clefs “{value}” (e.g. treble/bass).',
    pickupTooLong: 'The upbeat must be shorter than one bar.',
    noVoice: 'No voice found. Start a line with “R:” (right hand) or “L:” (left hand).',
    textBeforeVoice: 'Unexpected text before the first voice: “{text}”.',
    handR: 'right hand',
    handL: 'left hand',
    handA: 'chords',
    handD: 'dynamics',
    handP: 'pedal',
    handT: 'text',
    barLength: 'Bar {bar} ({hand}): {have} instead of {want} quarter notes.',
    voltaPlace: 'Bar {bar} ({hand}): the brackets “{tok}” belong at the start of a bar or after the bar line.',
    repeatAtStart: 'A repeat sign “:|” cannot stand at the very beginning.',
    where: 'Bar {bar} ({hand}), “{tok}”',
    dynamicsSyntax: '{where}: dynamics are written as mark:length, e.g. p:1, f:2, cresc:1 or dim:2 (_ = nothing).',
    pedalSyntax: '{where}: pedal is written as ped:length, gaps as _:length, e.g. ped:1 | _:2 ped:2.',
    textSyntax: '{where}: text is written as word:length, e.g. Quarter:4 (_ = no text, an underscore inside a word = a space).',
    chordSymbolSyntax: '{where}: chords are written as symbol:length, e.g. C:1 or G7:2.',
    unknownChordSymbol: '{where}: unknown chord symbol.',
    chordUnreadable: '{where}: cannot read this chord.',
    dotNeedsDuration: '{where}: a dot needs a length before it (e.g. 4.). Staccato is written “-.”.',
    notAPitch: '{where}: “{part}” is not a valid note.',
    unreadable: "{where}: cannot read this. Examples: c'4, fis8., r2, <c e g>1, d'4-2.",
    restMarks: '{where}: rests have neither fingering nor articulation.',
    slurNotOpen: '{where}: “)” without an open slur.',
    slurStillOpen: '{where}: the previous slur is still open – close it with “)” first.',
    slurUnclosed: 'A slur ({hand}) is never closed with “)”.',
    barIncomplete: 'Bar {bar} ({hand}) is incomplete: {have} instead of {want} quarter notes.',
    noNotes: 'The piece contains no notes.',
    tooLong: 'The piece is too long (more than 4000 notes).',
    outsideKeyboard: '{where}: the note lies outside the keyboard.',
    repeatEndless: 'The repeat signs do not give a finite order.',
    voltaNeedsRepeat: 'The first ending must end with a repeat sign “:|”.',
    pickupRepeated: 'The upbeat cannot be repeated.',
    barNeverPlayed: 'Bar {bar} is never played because of the repeat signs.',
  },
});

export type ParserKey = keyof typeof parserMsg.de;

/** A number that is written with the decimal separator of the language (1,5 / 1.5). */
export interface NumRef {
  num: number;
}

export interface TextRef {
  key: ParserKey;
  p?: Record<string, string | number | TextRef | NumRef>;
}

export function ref(key: ParserKey, p?: TextRef['p']): TextRef {
  return p ? { key, p } : { key };
}

export function renderRef(r: TextRef, lang: Lang = 'de'): string {
  const params: Params = {};
  for (const [k, v] of Object.entries(r.p ?? {})) {
    if (typeof v !== 'object') params[k] = v;
    else if ('num' in v) params[k] = (Math.round(v.num * 1000) / 1000).toString().replace('.', lang === 'de' ? ',' : '.');
    else params[k] = renderRef(v, lang);
  }
  return translator(parserMsg, lang)(r.key, params);
}

/** Base of ScoreParseError and RepeatError: `message` is German, `localized(lang)` the text in another language. */
export class LocalizedError extends Error {
  readonly ref?: TextRef;
  constructor(message: string | TextRef) {
    super(typeof message === 'string' ? message : renderRef(message, 'de'));
    if (typeof message !== 'string') this.ref = message;
  }
  localized(lang: Lang = 'de'): string {
    return this.ref ? renderRef(this.ref, lang) : this.message;
  }
}
