import { describe, expect, it } from 'vitest';
import {
  applyAttempt, emptyProgress, guidanceFor, isGuidedScore, KEY_HINT_DELAY_LEARNED_MS, KEY_HINT_DELAY_MS, ladderComplete, ladderTempo, passageKey, passageSits, passageTempo, reviewTempo,
  stepBack, stepBackOffer, type AttemptSummary, type PieceProgress,
} from '../../src/shared/progress';

const play = (tempoPct: number, clean: boolean, day = '2026-03-02', full = true): AttemptSummary => ({ mode: 'play', full, tempoPct, clean, day });
const learn = (clean: boolean, over: Partial<AttemptSummary> = {}): AttemptSummary => ({ mode: 'learn', full: true, tempoPct: 100, clean, day: '2026-03-02', ...over });
const run = (p: PieceProgress, ...as: AttemptSummary[]) => as.reduce((acc, a) => applyAttempt(acc, a).progress, p);
const times = (n: number, a: AttemptSummary) => Array.from({ length: n }, () => a);
/** climb to a ladder step with clean runs on one day */
const climbed = (steps: number, day = '2026-03-02') => run(emptyProgress(), ...[60, 70, 80, 90, 100].slice(0, steps).flatMap((t) => times(3, play(t, true, day))));

describe('tempo ladder and stars', () => {
  it('starts at 60 % without stars', () => {
    const p = emptyProgress();
    expect(ladderTempo(p)).toBe(60);
    expect(p.stars).toBe(0);
  });

  it('gives the first star for a low-error full run in learn mode', () => {
    const r = applyAttempt(emptyProgress(), learn(true));
    expect(r.progress).toMatchObject({ stars: 1, learnDone: true, plays: 1, learnRuns: 1, firstPlayed: '2026-03-02' });
    expect(r.events).toEqual(['star1']);
  });

  it('gives no star for partial or error-rich learn runs', () => {
    expect(applyAttempt(emptyProgress(), learn(true, { full: false })).progress.stars).toBe(0);
    expect(applyAttempt(emptyProgress(), learn(false)).progress.stars).toBe(0);
  });

  it('gives no first star when the key marking was needed too often (C6)', () => {
    const r = applyAttempt(emptyProgress(), learn(true, { hintsOk: false }));
    expect(r.progress).toMatchObject({ stars: 0, learnDone: false, learnRuns: 1 });
    expect(r.events).toEqual(['hintsBlocked']);
    // the next run with few hints earns it
    expect(applyAttempt(r.progress, learn(true, { hintsOk: true })).events).toEqual(['star1']);
  });

  it('counts a clean run with metronome as proof that the notes are learned', () => {
    const r = applyAttempt(emptyProgress(), play(60, true));
    expect(r.progress).toMatchObject({ stars: 1, learnDone: true, cleanStreak: 1, cleanRuns: 1, fullPlays: 1 });
    expect(r.events).toEqual(['cleanRun', 'star1']);
  });

  it('opens the next step after three clean runs in a row', () => {
    let p = emptyProgress();
    p = run(p, play(60, true), play(60, true));
    expect(p).toMatchObject({ ladderIdx: 0, cleanStreak: 2 });
    const r = applyAttempt(p, play(60, true));
    expect(r.progress).toMatchObject({ ladderIdx: 1, cleanStreak: 0 });
    expect(r.events).toContain('ladderUp');
    expect(ladderTempo(r.progress)).toBe(70);
  });

  it('resets the streak after an unclean run at the step tempo', () => {
    const p = run(emptyProgress(), play(60, true), play(60, true), play(60, false));
    expect(p).toMatchObject({ ladderIdx: 0, cleanStreak: 0 });
  });

  it('ignores runs below the step tempo for the ladder', () => {
    let p = run(emptyProgress(), play(60, true), play(60, true), play(60, true));
    p = run(p, play(60, true), play(60, false));
    expect(p).toMatchObject({ ladderIdx: 1, cleanStreak: 0 });
  });

  it('never jumps: one lucky clean run at 100 % is one run of the current step (C1)', () => {
    const r = applyAttempt(emptyProgress(), play(100, true));
    expect(r.progress).toMatchObject({ ladderIdx: 0, cleanStreak: 1, stars: 1, bestCleanTempo: 100 });
    expect(r.events).toEqual(['cleanRun', 'star1']);
    // three fast clean runs open exactly one step
    const p = run(emptyProgress(), ...times(3, play(100, true)));
    expect(p).toMatchObject({ ladderIdx: 1, cleanStreak: 0, stars: 1 });
    // and an unclean attempt far above the step costs the streak: trying 100 % is not free
    expect(run(emptyProgress(), play(60, true), play(60, true), play(100, false))).toMatchObject({ ladderIdx: 0, cleanStreak: 0 });
  });

  it('awards the second star when the 80 % step is completed, not for one run at 80 %', () => {
    let p = climbed(2);
    expect(p).toMatchObject({ ladderIdx: 2, stars: 1 });
    p = run(p, play(80, true), play(80, true));
    expect(p.stars).toBe(1);
    const r = applyAttempt(p, play(80, true));
    expect(r.progress).toMatchObject({ stars: 2, ladderIdx: 3 });
    expect(r.events).toEqual(expect.arrayContaining(['star2', 'ladderUp']));
  });

  it('does not count clean runs with note names from the 80 % step on (C6)', () => {
    const named = { ...play(80, true), aids: { noteNames: true } };
    // below 80 % note names are fine
    expect(applyAttempt(emptyProgress(), { ...play(60, true), aids: { noteNames: true } }).progress.cleanStreak).toBe(1);
    const r = applyAttempt(climbed(2), named);
    expect(r.progress).toMatchObject({ ladderIdx: 2, cleanStreak: 0, stars: 1, cleanRuns: 7 });
    expect(r.events).toEqual(['cleanRun', 'namesBlocked']);
    expect(run(climbed(2), named, named, named).stars).toBe(1);
  });

  it('gives the third star only for the whole ladder plus a clean 100 % run on a second day (C1)', () => {
    // the whole ladder on one day: complete, but two stars and a pending third
    let p = emptyProgress();
    const events: string[] = [];
    for (const tempo of [60, 70, 80, 90, 100]) {
      for (let i = 0; i < 3; i++) {
        const r = applyAttempt(p, play(tempo, true));
        p = r.progress;
        events.push(...r.events);
      }
    }
    expect(p).toMatchObject({ ladderIdx: 4, cleanStreak: 3, stars: 2, cleanRuns: 15, topCleanDays: ['2026-03-02'] });
    expect(ladderComplete(p)).toBe(true);
    expect(events.filter((e) => e === 'ladderUp')).toHaveLength(4);
    expect(events.filter((e) => e === 'ladderDone')).toHaveLength(1);
    expect(events.filter((e) => e === 'star3Pending')).toHaveLength(1);
    expect(events).not.toContain('star3');
    // more runs on the same day change nothing
    const same = applyAttempt(p, play(100, true));
    expect(same.progress.stars).toBe(2);
    expect(same.events).toEqual(['cleanRun']);
    // an unclean run the next day costs nothing, a run below 100 % does not count …
    p = run(p, play(100, false, '2026-03-03'), play(90, true, '2026-03-03'));
    expect(p).toMatchObject({ stars: 2, cleanStreak: 3 });
    // … a clean 100 % run on another day is the retention proof
    const r = applyAttempt(p, play(100, true, '2026-03-03'));
    expect(r.progress).toMatchObject({ stars: 3, topCleanDays: ['2026-03-02', '2026-03-03'] });
    expect(r.events).toEqual(['cleanRun', 'star3']);
  });

  it('gives the third star at once when the top step was spread over two days', () => {
    let p = climbed(4, '2026-03-02');
    p = run(p, play(100, true, '2026-03-02'), play(100, true, '2026-03-03'));
    expect(p.stars).toBe(2);
    const r = applyAttempt(p, play(100, true, '2026-03-03'));
    expect(r.events).toEqual(expect.arrayContaining(['ladderDone', 'star3']));
    expect(r.events).not.toContain('star3Pending');
  });

  it('offers one step back after many unclean runs on a step over two days (C10)', () => {
    let p = climbed(1);
    p = run(p, ...times(5, play(70, false, '2026-03-03')));
    expect(stepBackOffer(p)).toBe(false);
    p = run(p, play(70, false, '2026-03-03'));
    expect(stepBackOffer(p)).toBe(false); // only one day so far
    p = run(p, play(70, false, '2026-03-04'));
    expect(p).toMatchObject({ stepUnclean: 7, stepUncleanDays: ['2026-03-03', '2026-03-04'] });
    expect(stepBackOffer(p)).toBe(true);
    const back = stepBack(p);
    expect(back).toMatchObject({ ladderIdx: 0, cleanStreak: 0, stepUnclean: 0, stars: 1 });
    expect(stepBackOffer(back)).toBe(false);
    // a counting clean run clears the tally; the lowest step never offers it
    expect(run(p, play(70, true, '2026-03-04')).stepUnclean).toBe(0);
    expect(stepBackOffer(run(emptyProgress(), ...times(8, play(60, false, '2026-03-03')), play(60, false, '2026-03-04')))).toBe(false);
  });
});

describe('spaced review (C2)', () => {
  it('starts with the first clean run and grows when the cold check on a due day is passed', () => {
    let p = run(emptyProgress(), play(60, true, '2026-03-02'));
    expect(p).toMatchObject({ reviewIntervalDays: 2, reviewDue: '2026-03-04' });
    p = run(p, play(60, true, '2026-03-03')); // not due yet: unchanged
    expect(p.reviewDue).toBe('2026-03-04');
    const r = applyAttempt(p, play(60, true, '2026-03-05'));
    expect(r.progress).toMatchObject({ reviewIntervalDays: 5, reviewDue: '2026-03-10' });
    expect(r.events).toContain('reviewPassed');
    p = run(r.progress, play(60, true, '2026-03-10'));
    expect(p.reviewIntervalDays).toBe(13);
    p = run(p, play(60, true, '2026-03-23'));
    expect(p).toMatchObject({ reviewIntervalDays: 33, reviewDue: '2026-04-25' });
  });

  it('shortens the interval after a slip instead of starting over', () => {
    const base: PieceProgress = { ...climbed(2), reviewIntervalDays: 33, reviewDue: '2026-04-25', lastFullPlayDay: '2026-03-23' };
    const r = applyAttempt(base, play(80, false, '2026-04-25'));
    expect(r.progress).toMatchObject({ reviewIntervalDays: 13, reviewDue: '2026-05-08' });
    expect(r.events).toContain('reviewFailed');
    // never below two days
    expect(applyAttempt({ ...base, reviewIntervalDays: 4 }, play(80, false, '2026-04-25')).progress.reviewIntervalDays).toBe(2);
    expect(applyAttempt({ ...base, reviewIntervalDays: 2 }, play(80, false, '2026-04-25')).progress).toMatchObject({ reviewIntervalDays: 2, reviewDue: '2026-04-27' });
  });

  it('judges only the first full run of a day', () => {
    const base: PieceProgress = { ...climbed(2), reviewIntervalDays: 33, reviewDue: '2026-04-25', lastFullPlayDay: '2026-03-23' };
    // cold run passed, later slips while practising on the same day change nothing
    let p = run(base, play(80, true, '2026-04-25'));
    expect(p.reviewIntervalDays).toBe(60);
    p = run(p, play(80, false, '2026-04-25'), play(80, false, '2026-04-25'));
    expect(p).toMatchObject({ reviewIntervalDays: 60, reviewDue: '2026-06-24' });
    // cold run failed: a clean run afterwards does not repair the check
    p = run(base, play(80, false, '2026-04-25'), play(80, true, '2026-04-25'));
    expect(p.reviewIntervalDays).toBe(13);
  });

  it('leaves the schedule alone for runs far below the best clean tempo and for loops', () => {
    const base: PieceProgress = { ...climbed(4), reviewIntervalDays: 33, reviewDue: '2026-04-25', lastFullPlayDay: '2026-03-23' };
    expect(reviewTempo(base)).toBe(90);
    // an unclean warm-up at 60 % is no retention check (it used to reset 33 days to 2)
    const slow = applyAttempt(base, play(60, false, '2026-04-25'));
    expect(slow.progress).toMatchObject({ reviewIntervalDays: 33, reviewDue: '2026-04-25' });
    expect(slow.events).toEqual([]);
    expect(applyAttempt(base, play(100, false, '2026-04-25', false)).progress.reviewIntervalDays).toBe(33);
    // 80 % is within reach of the best clean tempo (90 − 10)
    expect(applyAttempt(base, play(80, true, '2026-04-25')).progress.reviewIntervalDays).toBe(60);
    expect(reviewTempo(emptyProgress())).toBe(60);
    expect(reviewTempo({ bestCleanTempo: 85 })).toBe(80);
  });
});

describe('passage ladders (C9)', () => {
  const loop = (tempoPct: number, clean: boolean, passage = passageKey('R', 2, 3)): AttemptSummary => ({ mode: 'play', full: false, tempoPct, clean, day: '2026-03-02', passage });

  it('does not count loops or single hands towards stars and the piece ladder', () => {
    const p = run(emptyProgress(), loop(100, true));
    expect(p).toMatchObject({ stars: 0, cleanStreak: 0, plays: 1, cleanRuns: 0, fullPlays: 0, reviewDue: null });
  });

  it('gives every passage a small ladder of its own', () => {
    const key = passageKey('R', 2, 3);
    expect(key).toBe('R|2-3');
    let p = run(emptyProgress(), loop(60, true), loop(60, true));
    expect(p.passages[key]).toMatchObject({ ladderIdx: 0, cleanStreak: 2, plays: 2 });
    expect(passageSits(p, p.passages[key])).toBe(false);
    const r = applyAttempt(p, loop(60, true));
    expect(r.progress.passages[key]).toMatchObject({ ladderIdx: 1, cleanStreak: 0 });
    // the passage has completed the step the piece is working on: back into the whole
    expect(r.events).toEqual(['passageUp', 'passageReady']);
    expect(passageSits(r.progress, r.progress.passages[key])).toBe(true);
    expect(passageTempo(r.progress.passages[key])).toBe(70);
    p = run(r.progress, loop(70, true), loop(70, false));
    expect(p.passages[key].cleanStreak).toBe(0);
    // runs below the passage step neither count nor reset
    p = run(p, loop(70, true), loop(60, false), loop(60, true));
    expect(p.passages[key]).toMatchObject({ ladderIdx: 1, cleanStreak: 1 });
  });

  it('starts a new passage one step below the piece and keeps passages apart', () => {
    const piece = climbed(2); // working on 80 %
    expect(passageTempo(undefined, piece)).toBe(70);
    let p = run(piece, ...times(3, loop(70, true)));
    expect(p.passages['R|2-3']).toMatchObject({ ladderIdx: 2, cleanStreak: 0 });
    expect(passageSits(p, p.passages['R|2-3'])).toBe(false); // 70 % done, the piece needs 80 %
    const r = applyAttempt(run(p, loop(80, true), loop(80, true)), loop(80, true));
    expect(r.events).toEqual(['passageUp', 'passageReady']);
    p = run(r.progress, loop(80, true, 'both|0-0'));
    expect(Object.keys(p.passages).sort()).toEqual(['R|2-3', 'both|0-0']);
    expect(p).toMatchObject({ ladderIdx: 2, cleanStreak: 0, stars: 1 });
  });

  it('learn-mode loops only count as plays', () => {
    const p = run(emptyProgress(), { mode: 'learn', full: false, tempoPct: 100, clean: true, day: '2026-03-02', passage: 'R|0-0' });
    expect(p.passages).toEqual({});
    expect(p.plays).toBe(1);
  });

  it('keeps at most twelve passages per piece', () => {
    let p = emptyProgress();
    for (let i = 0; i < 15; i++) p = run(p, { ...loop(60, true, `both|${i}-${i}`), day: `2026-03-${String(i + 1).padStart(2, '0')}` });
    expect(Object.keys(p.passages)).toHaveLength(12);
    expect(p.passages['both|0-0']).toBeUndefined();
    expect(p.passages['both|14-14']).toBeDefined();
  });
});

describe('guidance fading (C6)', () => {
  it('fades with progress and delays the key marking once reading has started', () => {
    expect(guidanceFor(undefined)).toEqual({ noteNames: true, keyHighlight: true, keyHintDelayMs: KEY_HINT_DELAY_MS });
    expect(guidanceFor({ ...emptyProgress(), learnDone: true, stars: 1, plays: 2 })).toEqual({ noteNames: false, keyHighlight: true, keyHintDelayMs: KEY_HINT_DELAY_LEARNED_MS });
    expect(guidanceFor({ ...emptyProgress(), learnDone: true, stars: 2, plays: 9, ladderIdx: 2 })).toMatchObject({ noteNames: false, keyHighlight: false });
    expect(KEY_HINT_DELAY_MS).toBeGreaterThanOrEqual(1500);
  });

  it('keeps the marking on without delay in unit 1, where nothing is read yet', () => {
    expect(guidanceFor(undefined, { guided: true })).toEqual({ noteNames: true, keyHighlight: true, keyHintDelayMs: 0 });
    // it does not fade with progress there either (only the note names do)
    expect(guidanceFor({ ...emptyProgress(), learnDone: true, stars: 3, plays: 20, ladderIdx: 4 }, { guided: true })).toEqual({ noteNames: false, keyHighlight: true, keyHintDelayMs: 0 });
    expect(isGuidedScore('u1-finger-rechts')).toBe(true);
    expect(isGuidedScore('u2-treppauf')).toBe(false);
    expect(isGuidedScore('eigen-irgendwas')).toBe(false);
  });
});
