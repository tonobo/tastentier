// German-text detector for the English checks: finds words that only German has (umlauts, ß, and a list of
// common German words and app terms) in text the learner reads. Used by the unit test that scans the English
// curriculum and by the end-to-end tests that scan whole pages.
//
// Intentional German is removed first (ALLOWED): proper names of pieces, the name of the language in the
// selector, and the keywords of the piece text format, which are the same in every language.

const WORDS = [
  // function words
  'und', 'oder', 'aber', 'der', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'eines', 'nicht', 'kein', 'keine', 'ist', 'sind', 'wird', 'werden',
  'mit', 'von', 'vom', 'zum', 'zur', 'auf', 'aus', 'bei', 'nach', 'vor', 'noch', 'schon', 'auch', 'nur', 'mehr', 'sehr', 'wie', 'wenn', 'dann', 'hier', 'jetzt', 'heute',
  'ich', 'du', 'dich', 'dir', 'wir', 'sie', 'dein', 'deine', 'deinen', 'deinem', 'deiner', 'im', 'ins', 'bis', 'statt', 'zu', 'ohne', 'beide', 'beiden', 'jede', 'jeder',
  'diese', 'dieser', 'dieses', 'gibt', 'kann', 'hast', 'haben', 'bitte', 'erst', 'zuerst', 'weiter', 'neu', 'neue', 'neues',
  // music and app terms
  'Takt', 'Takte', 'Takten', 'Taktart', 'Auftakt', 'Noten', 'Notenwerte', 'Taste', 'Tasten', 'Tastatur', 'Ton', 'Tonart', 'Tonleiter', 'Lektion', 'Lektionen', 'Lehrer',
  'Schritt', 'Schritte', 'Schritten', 'Viertel', 'Halbe', 'Achtel', 'Ganze', 'Sechzehntel', 'Pausen', 'Dur', 'Moll', 'links', 'rechts', 'linke', 'rechte', 'linken', 'rechten',
  'Fehler', 'richtig', 'falsch', 'sauber', 'saubere', 'Durchlauf', 'Stufe', 'Runde', 'Woche', 'Wochen', 'Tage', 'Tagen', 'Minuten', 'Sterne', 'Stern', 'Meilenstein',
  'Meilensteine', 'Fortschritt', 'Einstellungen', 'Lernpfad', 'Wiederholung', 'Notenlesen', 'Rhythmus', 'Intervalle', 'Blattspiel', 'Einheit', 'Lage', 'Terz', 'Terzen',
  'Sekunde', 'Quarte', 'Quinte', 'Sexte', 'Oktave', 'Akkord', 'Akkorde', 'Fingersatz', 'Schlag', 'Schleife', 'Hilfslinie', 'Hilfslinien', 'Vorzeichen', 'Sprache',
  'Abmelden', 'Anmelden', 'Konto', 'Passwort', 'Lesen', 'Technik', 'Begleiten', 'Theorie', 'Aktuelles', 'Neues', 'Herausforderung', 'Zusatz', 'Ziel', 'Tempo-Leiter',
  'Volkslied', 'gemeinfrei', 'Menuett', 'Anfang', 'Hand', 'Finger',
];
// "Hand", "Finger", "Ton" … are English too: only the unambiguous German forms count.
const AMBIGUOUS = new Set(['hand', 'finger', 'ton', 'des', 'dur', 'bis', 'im', 'zu', 'neu', 'links']);
const WORD_SET = new Set(WORDS.map((w) => w.toLowerCase()).filter((w) => !AMBIGUOUS.has(w)));

/** Intentional German inside English text. */
export const ALLOWED: (RegExp | string)[] = [
  'Für Elise', // title of the piece
  'Deutsch', // the language selector names every language in itself
  'Sprache / Language', // … and is labelled in both
  // original titles of German songs, given next to the English title
  'Hänschen klein',
  'Kuckuck, Kuckuck, ruft’s aus dem Wald',
  'Türk', // Daniel Gottlob Türk, composer
  'Hoffmann von Fallersleben', // poet
];

const TOKEN = /[\p{L}][\p{L}\p{M}'’-]*/gu;

/** German words in `text`, after removing the allowed phrases (and any `extraAllowed`). Empty for English text. */
export function germanWords(text: string, extraAllowed: (RegExp | string)[] = []): string[] {
  let s = text;
  for (const a of [...ALLOWED, ...extraAllowed]) s = typeof a === 'string' ? s.split(a).join(' ') : s.replace(a, ' ');
  const found: string[] = [];
  for (const token of s.match(TOKEN) ?? []) {
    if (/[äöüÄÖÜß]/.test(token) || WORD_SET.has(token.toLowerCase())) found.push(token);
  }
  return found;
}
