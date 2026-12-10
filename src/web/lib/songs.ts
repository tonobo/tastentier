// "Your next songs" on the start page: the songs of the learning path with what the learner has done with them,
// so a beginner sees which songs are coming and when. The list itself is the song road of the curriculum
// (src/shared/curriculum/songs.ts) – the same one the path page shows. Pure – unit-tested in tests/unit/songs.test.ts.
import { getUnit, songRoad } from '../../shared/curriculum';
import { currentLessonId, pieceGoalMet } from '../../shared/plan';
import type { PieceProgress } from '../../shared/progress';

export type SongStatus = 'done' | 'now' | 'soon';

export interface SongEntry {
  scoreId: string;
  lessonId: string;
  unitN: number;
  status: SongStatus;
}

/** The songs of the path in order (ids of the song road). */
export const PATH_SONGS: string[] = songRoad().map((s) => s.scoreId);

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
  const all = songRoad().map(({ scoreId: id, lessonId, unitId }): SongEntry => {
    const status: SongStatus = pieceGoalMet(id, pieces[id]) ? 'done' : done.has(lessonId) || lessonId === current || !!pieces[id] || today.has(lessonId) || today.has(id) ? 'now' : 'soon';
    return { scoreId: id, lessonId, unitN: getUnit(unitId)?.n ?? 0, status };
  });
  const open = all.filter((s) => s.status !== 'done');
  const head = open.slice(0, count);
  if (head.length < count) {
    const finished = all.filter((s) => s.status === 'done');
    return [...finished.slice(-(count - head.length)), ...head];
  }
  return head;
}
