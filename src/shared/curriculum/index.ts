import type { Score } from '../score.js';
import { CURRICULUM_SCORES } from './scores.js';
import type { CurriculumScore, Lesson, Unit } from './types.js';
import { UNITS } from './units.js';

export * from './types.js';
export { ELEMENT_LABEL, ELEMENT_LABEL_EN, elementLabel, notationElements } from './elements.js';
export { lessonText, localized, localizedScore, scoreTitle } from './l10n.js';
export { UNITS, CURRICULUM_SCORES };

export const LESSONS: Lesson[] = UNITS.flatMap((u) => u.lessons);

const lessonById = new Map(LESSONS.map((l) => [l.id, l]));
const unitById = new Map(UNITS.map((u) => [u.id, u]));
const lessonOfScore = new Map<string, Lesson>();
for (const l of LESSONS) for (const s of l.scores) if (!lessonOfScore.has(s)) lessonOfScore.set(s, l);

export function getLesson(id: string): Lesson | undefined {
  return lessonById.get(id);
}

export function getUnit(id: string): Unit | undefined {
  return unitById.get(id);
}

export function getCurriculumScore(id: string): CurriculumScore | undefined {
  return CURRICULUM_SCORES.get(id);
}

export function getScore(id: string): Score | undefined {
  return CURRICULUM_SCORES.get(id)?.score;
}

export function lessonForScore(scoreId: string): Lesson | undefined {
  return lessonOfScore.get(scoreId);
}

/** Scores in curriculum order. */
export const SCORE_ORDER: string[] = [...new Set(LESSONS.flatMap((l) => l.scores))];

/** Piece the "both hands" milestone and similar checks refer to. */
export const SCALE_SCORE_ID = 'u8-c-dur-zusammen';
export const SCALE_2_OCT_ID = 'u11-c-dur-2-oktaven';
export { songRoad, songsOf, upcomingSongs, type SongStop } from './songs.js';
