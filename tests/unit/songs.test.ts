// "Your next songs" on the start page (src/web/lib/songs.ts).
import { describe, expect, it } from 'vitest';
import { CURRICULUM_SCORES, lessonForScore, songRoad } from '../../src/shared/curriculum';
import { CLEAN_RUNS_PER_STEP, LADDER, type PieceProgress } from '../../src/shared/progress';
import { nextSongs, PATH_SONGS } from '../../src/web/lib/songs';

const finished = (): PieceProgress => ({
  stars: 3, ladderIdx: LADDER.length - 1, cleanStreak: CLEAN_RUNS_PER_STEP, bestCleanTempo: 100, learnDone: true, plays: 9, cleanRuns: 9,
  reviewIntervalDays: 1, reviewDue: null, lastPlayed: null, firstPlayed: null,
} as PieceProgress);

describe('next songs on the start page', () => {
  it('lists only real pieces of the path, in path order, without transposed variants', () => {
    expect(PATH_SONGS.length).toBeGreaterThan(10);
    for (const id of PATH_SONGS) {
      const c = CURRICULUM_SCORES.get(id)!;
      expect(c.kind).toBe('stueck');
      expect(c.variantOf).toBeUndefined();
    }
    expect(PATH_SONGS.slice(0, 3)).toEqual(['u1-schwarze-tasten', 'u2-lamm', 'u2-freude']);
  });

  it('a new learner sees the first songs as coming, with their unit and lesson', () => {
    const songs = nextSongs({}, []);
    expect(songs.map((s) => s.scoreId)).toEqual(PATH_SONGS.slice(0, 4));
    expect(songs.every((s) => s.status === 'soon')).toBe(true);
    expect(songs[0]).toMatchObject({ lessonId: 'u1-schwarze-tasten', unitN: 1 });
    expect(songs[1]!.unitN).toBe(2);
  });

  it('a song whose lesson is in today\'s plan, current or completed is up now', () => {
    expect(nextSongs({}, [], 4, ['u1-schwarze-tasten'])[0]!.status).toBe('now');
    const lesson = lessonForScore('u2-lamm')!.id;
    const s = nextSongs({}, ['u1-haltung', 'u1-schwarze-tasten', lesson]);
    expect(s.find((x) => x.scoreId === 'u1-schwarze-tasten')!.status).toBe('now');
    expect(s.find((x) => x.scoreId === 'u2-lamm')!.status).toBe('now');
  });

  it('finished songs leave the list; the list moves on along the path', () => {
    const s = nextSongs({ 'u1-schwarze-tasten': finished(), 'u2-lamm': finished() }, []);
    expect(s.map((x) => x.scoreId)).toEqual(PATH_SONGS.slice(2, 6));
  });

  it('near the end of the path the last finished songs fill the list from the front', () => {
    const pieces = Object.fromEntries(PATH_SONGS.slice(0, -1).map((id) => [id, finished()]));
    const s = nextSongs(pieces, []);
    expect(s).toHaveLength(4);
    expect(s.slice(0, 3).every((x) => x.status === 'done')).toBe(true);
    expect(s[3]!.scoreId).toBe(PATH_SONGS.at(-1));
  });
});

describe('one song road for the start page and the path page', () => {
  it('lists the same songs with the same lessons as the curriculum road', () => {
    expect(PATH_SONGS).toEqual(songRoad().map((s) => s.scoreId));
    for (const s of songRoad()) expect(lessonForScore(s.scoreId)?.id).toBe(s.lessonId);
    const all = nextSongs({}, [], PATH_SONGS.length);
    expect(all.map((s) => [s.scoreId, s.lessonId])).toEqual(songRoad().map((s) => [s.scoreId, s.lessonId]));
  });
});
