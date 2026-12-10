// The road to the songs: which pieces (kind `stueck`) the learning path brings, in path order. Transposed variants
// of a song are left out (the original stands for them), so the list reads like a song book.

import { getCurriculumScore, LESSONS } from './index.js';
import type { Lesson } from './types.js';

export interface SongStop {
  scoreId: string;
  lessonId: string;
  unitId: string;
  /** index of the lesson in path order */
  lessonIdx: number;
}

let cache: SongStop[] | null = null;

/** All songs of the path in order (first appearance of each score). */
export function songRoad(): SongStop[] {
  if (cache) return cache;
  const seen = new Set<string>();
  const out: SongStop[] = [];
  LESSONS.forEach((l: Lesson, lessonIdx) => {
    for (const id of l.scores) {
      const c = getCurriculumScore(id);
      if (!c || c.kind !== 'stueck' || c.variantOf || seen.has(id)) continue;
      seen.add(id);
      out.push({ scoreId: id, lessonId: l.id, unitId: l.unitId, lessonIdx });
    }
  });
  cache = out;
  return out;
}

/** Song ids of one lesson or unit (originals only, in order). */
export function songsOf(where: { lessonId?: string; unitId?: string }): string[] {
  return songRoad().filter((s) => (where.lessonId ? s.lessonId === where.lessonId : s.unitId === where.unitId)).map((s) => s.scoreId);
}

/**
 * The songs still ahead: those whose lesson is not completed yet, in path order. `limit` cuts the list.
 * Songs of skipped (completed) lessons count as behind you even if they were never played.
 */
export function upcomingSongs(completedLessons: Iterable<string>, limit = Infinity): SongStop[] {
  const done = new Set(completedLessons);
  return songRoad().filter((s) => !done.has(s.lessonId)).slice(0, limit);
}
