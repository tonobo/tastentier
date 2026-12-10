// "Your next songs" on the start page: the real pieces (kind `stueck`) of the learning path in path order,
// so a beginner sees which songs are coming and when. Pure – unit-tested in tests/unit/songs.test.ts.
import { CURRICULUM_SCORES, getUnit, lessonForScore, SCORE_ORDER } from '../../shared/curriculum';
import { currentLessonId, pieceGoalMet } from '../../shared/plan';
import type { PieceProgress } from '../../shared/progress';

export type SongStatus = 'done' | 'now' | 'soon';

export interface SongEntry {
  scoreId: string;
  lessonId: string;
  unitN: number;
  status: SongStatus;
}

/** The pieces of the path, without transposed variants (they repeat a song the learner already knows). */
export const PATH_SONGS: string[] = SCORE_ORDER.filter((id) => {
  const c = CURRICULUM_SCORES.get(id);
  return c?.kind === 'stueck' && !c.variantOf;
});

/**
 * The next `count` songs from where the learner stands: songs open now first ("now": started, their lesson is
 * completed or current, or they are in today's plan – `todayRefs` holds its lesson and score ids), then the ones
 * still ahead ("soon"). Finished songs are left out; only when fewer than `count` remain, the last finished ones
 * fill the list from the front.
 */
export function nextSongs(pieces: Record<string, PieceProgress | undefined>, completedLessons: string[], count = 4, todayRefs: string[] = []): SongEntry[] {
  const done = new Set(completedLessons);
  const today = new Set(todayRefs);
  const current = currentLessonId(completedLessons);
  const all = PATH_SONGS.map((id): SongEntry => {
    const lesson = lessonForScore(id)!;
    const status: SongStatus = pieceGoalMet(id, pieces[id]) ? 'done' : done.has(lesson.id) || lesson.id === current || !!pieces[id] || today.has(lesson.id) || today.has(id) ? 'now' : 'soon';
    return { scoreId: id, lessonId: lesson.id, unitN: getUnit(lesson.unitId)?.n ?? 0, status };
  });
  const open = all.filter((s) => s.status !== 'done');
  const head = open.slice(0, count);
  if (head.length < count) {
    const finished = all.filter((s) => s.status === 'done');
    return [...finished.slice(-(count - head.length)), ...head];
  }
  return head;
}
