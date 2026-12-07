// Internationalisation core, shared by the browser and the server.
//
// Messages live next to the code that uses them, grouped in bundles:
//
//   export const msg = defineMessages({
//     de: { greeting: 'Hallo {name}!', notes: (p) => plural('de', p.n, { one: '1 Ton', other: '{n} Töne' }, p) },
//     en: { greeting: 'Hello {name}!', notes: (p) => plural('en', p.n, { one: '1 note', other: '{n} notes' }, p) },
//   });
//   const t = translator(msg, lang);   // server / plain code
//   const t = useT(msg);               // React (src/web/i18n.tsx)
//   t('greeting', { name: 'Anna' });
//
// German is the reference language: every English bundle must have exactly the keys of the German one (checked by
// the type system). Placeholders are `{name}`; functions receive the params for plurals and anything conditional.

export type Lang = 'de' | 'en';
export const LANGS: readonly Lang[] = ['de', 'en'];
/** Language when nothing else is known (server without a stored setting, unknown browser language). */
export const DEFAULT_LANG: Lang = 'en';
/** Name of each language in itself, for the language selector. */
export const LANG_NAMES: Record<Lang, string> = { de: 'Deutsch', en: 'English' };

export type Params = Record<string, string | number>;
export type Msg = string | ((p: Params) => string);
export type Messages = Record<string, Msg>;
export type Bundle<D extends Messages> = { de: D; en: { [K in keyof D]: Msg } };

export function isLang(x: unknown): x is Lang {
  return x === 'de' || x === 'en';
}

/** Best match for a list of preferred languages such as navigator.languages or an Accept-Language header. */
export function pickLang(preferred: readonly string[] | string | null | undefined): Lang {
  const list = typeof preferred === 'string' ? preferred.split(',').map((s) => s.split(';')[0]!.trim()) : (preferred ?? []);
  for (const tag of list) {
    const base = tag.toLowerCase().split('-')[0];
    if (isLang(base)) return base;
  }
  return DEFAULT_LANG;
}

export function defineMessages<const D extends Messages>(bundle: Bundle<D>): Bundle<D> {
  return bundle;
}

/** Fill `{name}` placeholders. Unknown placeholders stay visible so missing params are noticed in tests. */
export function interpolate(text: string, p: Params = {}): string {
  return text.replace(/\{(\w+)\}/g, (all, k: string) => (k in p ? String(p[k]) : all));
}

export function format(msg: Msg, p: Params = {}): string {
  return typeof msg === 'function' ? msg(p) : interpolate(msg, p);
}

export type Translate<D extends Messages> = (key: keyof D & string, p?: Params) => string;

export function translator<D extends Messages>(bundle: Bundle<D>, lang: Lang): Translate<D> {
  const table = (bundle[lang] ?? bundle.de) as Record<string, Msg>;
  return (key, p) => {
    const m = table[key] ?? (bundle.de as Record<string, Msg>)[key];
    return m === undefined ? key : format(m, p);
  };
}

/** Plural form via Intl.PluralRules; the chosen text is interpolated with `p` (and `n`). */
export function plural(lang: Lang, n: number, forms: { one: string; other: string }, p: Params = {}): string {
  const rule = new Intl.PluralRules(lang).select(n);
  return interpolate(rule === 'one' ? forms.one : forms.other, { n: formatNumber(lang, n, 0), ...p });
}

/** Fixed number of decimals with the language's decimal separator (de: "3,5", en: "3.5"). */
export function formatNumber(lang: Lang, x: number, digits = 1): string {
  return x.toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false });
}

/** Seconds from milliseconds: 3323 → "3,3 s" / "3.3 s". */
export function formatSeconds(lang: Lang, ms: number, digits = 1): string {
  return `${formatNumber(lang, ms / 1000, digits)} s`;
}

/** Calendar date (YYYY-MM-DD or Date) in the language's style. */
export function formatDate(lang: Lang, d: string | Date, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }): string {
  const date = typeof d === 'string' ? new Date(d.length === 10 ? `${d}T12:00:00` : d) : d;
  return date.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', opts);
}

/** Note naming that fits the language when the learner has not chosen one (German H/B vs. English B/B♭). */
export function defaultNaming(lang: Lang): 'de' | 'en' {
  return lang === 'de' ? 'de' : 'en';
}
