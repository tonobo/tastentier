// Language access for curriculum data. Objects carry the German (reference) text in their plain fields and the
// English text of the same fields in an optional `en` field; `localized` merges the two for a language.

import type { Lang } from '../i18n/core.js';
import type { Score } from '../score.js';
import { registry } from './registry.js';
import { LICENSE_EN, SCORE_TITLE_EN } from './scores.en.js';
import type { Lesson } from './types.js';

const cache = new WeakMap<object, object>();

/**
 * The object in the given language: for `'en'` the fields of `x.en` replace the German ones. Everything else
 * (ids, notes, order) is shared. Without English text the German object comes back unchanged. The result is
 * cached per object, so it is stable across calls (safe as a React dependency).
 */
export function localized<T extends { en?: object }>(x: T, lang: Lang = 'de'): T {
  if (lang !== 'en' || !x.en) return x;
  let out = cache.get(x) as T | undefined;
  if (!out) {
    out = { ...x, ...x.en };
    cache.set(x, out);
  }
  return out;
}

/** Markdown of a lesson in the given language. */
export function lessonText(lesson: Lesson, lang: Lang = 'de'): string {
  return localized(lesson, lang).text;
}

const scoreCache = new WeakMap<Score, Score>();

/**
 * A score with title and licence line in the given language. Only curriculum scores are translated (matched by
 * id and German title, so copies of a curriculum score work too); custom and generated scores keep their title.
 */
export function localizedScore(score: Score, lang: Lang = 'de'): Score {
  if (lang !== 'en') return score;
  const cached = scoreCache.get(score);
  if (cached) return cached;
  const base = registry.get(score.id)?.score;
  const title = base && base.title === score.title ? SCORE_TITLE_EN[score.id] : undefined;
  const license = score.license ? LICENSE_EN[score.license] : undefined;
  const out = title || license ? { ...score, ...(title ? { title } : {}), ...(license ? { license } : {}) } : score;
  scoreCache.set(score, out);
  return out;
}

/** Title of a curriculum score by id; undefined for unknown ids. */
export function scoreTitle(scoreId: string, lang: Lang = 'de'): string | undefined {
  const score = registry.get(scoreId)?.score;
  return score && localizedScore(score, lang).title;
}
