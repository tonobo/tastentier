// Number and plural helpers for UI texts. German is the default so that older call sites keep their output;
// pass `lang` for the learner's language.

import { formatNumber, type Lang } from './i18n/core.js';

/** "1 Ton" / "2 Töne": the number followed by the matching form (the caller supplies the forms of its language). */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Only the word, for sentences that place the number elsewhere. */
export function pluralWord(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** Fixed number of digits with the decimal separator of the language (de: "3,5", en: "3.5"). */
export function deNumber(x: number, digits = 1, lang: Lang = 'de'): string {
  return lang === 'de' ? x.toFixed(digits).replace('.', ',') : formatNumber(lang, x, digits);
}

/** Seconds from milliseconds: 3323 → "3,3 s" (de) / "3.3 s" (en). */
export function deSeconds(ms: number, digits = 1, lang: Lang = 'de'): string {
  return `${deNumber(ms / 1000, digits, lang)} s`;
}

/** "60 %" (de, with a space) / "60%" (en). `x` is already a percentage. */
export function percentText(x: number, lang: Lang = 'de'): string {
  return lang === 'de' ? `${x} %` : `${x}%`;
}

/** Quotation marks of the language: „Titel“ (de) / “Title” (en). */
export function quote(text: string, lang: Lang = 'de'): string {
  return lang === 'de' ? `„${text}“` : `“${text}”`;
}

/** First letter upper-case – for labels like "bar 3" at the start of a sentence. */
export function capitalize(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}
