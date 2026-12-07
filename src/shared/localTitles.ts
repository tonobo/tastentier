// Titles of curriculum content in the learner's language, for texts produced outside the curriculum
// (daily plan, learner model, feedback, teacher tools). Text producers call only these functions.

import { getLesson, localized, scoreTitle as curriculumScoreTitle } from './curriculum/index.js';
import type { Lesson, StageGate } from './curriculum/types.js';
import type { Lang } from './i18n/core.js';

/** Title of a lesson (object or id). */
export function lessonTitle(lesson: Pick<Lesson, 'id' | 'title'> | string, lang: Lang = 'de'): string {
  const id = typeof lesson === 'string' ? lesson : lesson.id;
  const known = getLesson(id);
  if (known) return localized(known, lang).title;
  return typeof lesson === 'string' ? lesson : lesson.title;
}

/** Title of a score: curriculum first, then `extra` (custom and teacher-written scores, never translated), then the id. */
export function scoreTitle(scoreId: string, lang: Lang = 'de', extra?: Record<string, string> | ReadonlyMap<string, string>): string {
  const own = extra instanceof Map ? extra.get(scoreId) : (extra as Record<string, string> | undefined)?.[scoreId];
  return curriculumScoreTitle(scoreId, lang) ?? own ?? scoreId;
}

/** Title of a trainer stage (reading stage, rhythm level, sight-reading, interval or ear stage). */
export function stageTitle(stage: Pick<StageGate, 'id' | 'title' | 'en'>, lang: Lang = 'de'): string {
  return localized(stage, lang).title;
}
