// Tool cards of the teacher's web tools (the SDK built-ins WebSearch and WebFetch): the card names the search query
// or the address being read, in the learner's language, and says what came back.

import { quote } from '../../shared/format.js';
import { defineMessages, plural, translator, type Lang } from '../../shared/i18n/core.js';

export const webToolMsg = defineMessages({
  de: {
    searching: 'Sucht im Web nach {query}',
    searchingPlain: 'Sucht im Web',
    reading: 'Liest {url}',
    readingPlain: 'Liest eine Webseite',
    hits: '{n} Treffer|{n} Treffer',
    searched: 'Suche fertig',
    read: 'Seite gelesen',
  },
  en: {
    searching: 'Searching the web for {query}',
    searchingPlain: 'Searching the web',
    reading: 'Reading {url}',
    readingPlain: 'Reading a web page',
    hits: '{n} result|{n} results',
    searched: 'Search done',
    read: 'Page read',
  },
});

const MAX_SHOWN = 80;
const cut = (s: string) => (s.length > MAX_SHOWN ? `${s.slice(0, MAX_SHOWN - 1)}…` : s);

/** An address as the card shows it: host and path, no scheme, no query noise beyond the length limit. */
export function shownUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return cut(`${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}${u.search}`);
  } catch {
    return null;
  }
}

const field = (input: unknown, key: string): unknown => (input && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined);

/** The card label of a web tool; null for any other tool. */
export function webToolLabel(name: string, input: unknown, lang: Lang): string | null {
  const t = translator(webToolMsg, lang);
  if (name === 'WebSearch') {
    const q = field(input, 'query');
    return typeof q === 'string' && q.trim() ? t('searching', { query: quote(cut(q.trim()), lang) }) : t('searchingPlain');
  }
  if (name === 'WebFetch') {
    const url = shownUrl(field(input, 'url'));
    return url ? t('reading', { url }) : t('readingPlain');
  }
  return null;
}

/** Number of results in a WebSearch result text ("Links: [{"title":…,"url":…}, …]"); null when it cannot tell. */
export function countSearchHits(result: unknown): number | null {
  const text = typeof result === 'string' ? result : result && typeof result === 'object' ? JSON.stringify(result) : '';
  const m = text.match(/"url"\s*:/g);
  return m ? m.length : null;
}

/** The one-line outcome of a web tool; null for any other tool. */
export function webToolSummary(name: string, result: unknown, _input: unknown, lang: Lang): string | null {
  const t = translator(webToolMsg, lang);
  if (name === 'WebSearch') {
    const n = countSearchHits(result);
    if (n === null) return t('searched');
    const [one, other] = t('hits', {}).split('|');
    return plural(lang, n, { one: one!, other: other! }, {});
  }
  if (name === 'WebFetch') return t('read');
  return null;
}
