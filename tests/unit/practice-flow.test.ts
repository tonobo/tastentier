import { describe, expect, it } from 'vitest';
import { translator } from '../../src/shared/i18n/core';
import { emptyProgress, type PieceProgress } from '../../src/shared/progress';
import { practiceMsg } from '../../src/web/pages/Practice.i18n';
import { looksMemorized, MEMORIZED_RUNS, nowAdvice, resultActions, type AttemptLite } from '../../src/web/pages/practiceFlow';

const prog = (p: Partial<PieceProgress> = {}): PieceProgress => ({ ...emptyProgress(), ...p });

describe('what to do now', () => {
  it('starts with learning: guided in unit 1, reading otherwise, again once learned', () => {
    expect(nowAdvice({ mode: 'learn', guided: true, full: true, tempoPct: 60 }).key).toBe('nowLearnGuided');
    expect(nowAdvice({ mode: 'learn', guided: false, full: true, tempoPct: 60 }).key).toBe('nowLearnFirst');
    expect(nowAdvice({ mode: 'learn', progress: prog({ learnDone: true }), guided: false, full: true, tempoPct: 60 }).key).toBe('nowLearnAgain');
  });

  it('in play mode names the step and the clean runs still missing', () => {
    expect(nowAdvice({ mode: 'play', guided: false, full: true, tempoPct: 60 }).key).toBe('nowPlayFirst');
    const a = nowAdvice({ mode: 'play', progress: prog({ learnDone: true, ladderIdx: 1, cleanStreak: 1 }), guided: false, full: true, tempoPct: 70 });
    expect(a).toEqual({ key: 'nowPlay', pct: 70, n: 2 });
    expect(translator(practiceMsg, 'de')(a.key, a)).toBe('Spiel mit Metronom bei 70 % – nach einem Takt Einzählen geht es los. Noch 2 saubere Durchläufe bis zur nächsten Stufe.');
    expect(translator(practiceMsg, 'en')(a.key, { ...a, n: 1 })).toBe('Play with the metronome at 70% – it starts after one bar of count-in. 1 more clean run to the next step.');
    expect(nowAdvice({ mode: 'play', progress: prog({ learnDone: true, ladderIdx: 2 }), guided: false, full: true, tempoPct: 60 })).toMatchObject({ key: 'nowPlayBelow', pct: 80 });
    expect(nowAdvice({ mode: 'play', progress: prog({ learnDone: true, ladderIdx: 4, cleanStreak: 3, stars: 2 }), guided: false, full: true, tempoPct: 100 }).key).toBe('nowPlayStar3');
    expect(nowAdvice({ mode: 'play', progress: prog({ learnDone: true, ladderIdx: 4, cleanStreak: 3, stars: 3 }), guided: false, full: true, tempoPct: 100 }).key).toBe('nowPlayDone');
    expect(nowAdvice({ mode: 'play', progress: prog({ learnDone: true }), guided: false, full: false, tempoPct: 60 }).key).toBe('nowPassage');
  });
});

describe('the way on from a result', () => {
  const kinds = (a: ReturnType<typeof resultActions>) => a.map((x) => x.kind);

  it('after a low-error learn run: play with the metronome at the ladder step', () => {
    const a = resultActions({ mode: 'learn', clean: true, finished: true, full: true, tempoPct: 60, progress: prog({ learnDone: true, ladderIdx: 1 }), events: ['learnDone'] });
    expect(a[0]).toEqual({ kind: 'play', tempo: 70 });
    expect(kinds(a)).toEqual(['play', 'again', 'plan']);
    // too many key hints, or a learn run with mistakes: once more
    expect(kinds(resultActions({ mode: 'learn', clean: true, finished: true, full: true, tempoPct: 60, events: ['hintsBlocked'] }))).toEqual(['again', 'plan']);
    expect(kinds(resultActions({ mode: 'learn', clean: false, finished: true, full: true, tempoPct: 60, events: [] }))).toEqual(['again', 'plan']);
  });

  it('a low-error learn run with a slip: once more without a wrong key first, the metronome stays on offer', () => {
    const a = resultActions({ mode: 'learn', wrong: 1, clean: true, finished: true, full: true, tempoPct: 60, progress: prog({ learnDone: true, ladderIdx: 1 }), events: ['learnDone'] });
    expect(a).toEqual([{ kind: 'again', tempo: 60 }, { kind: 'play', tempo: 70 }, { kind: 'plan' }]);
  });

  it('after a play run: next step, again, slower or back to the plan', () => {
    const base = { mode: 'play' as const, finished: true, full: true, tempoPct: 60 };
    expect(resultActions({ ...base, clean: true, progress: prog({ ladderIdx: 1 }), events: ['cleanRun', 'ladderUp'] })[0]).toEqual({ kind: 'tempo', tempo: 70 });
    expect(kinds(resultActions({ ...base, clean: true, progress: prog({ cleanStreak: 1 }), events: ['cleanRun'] }))).toEqual(['again', 'plan']);
    expect(resultActions({ ...base, clean: false, progress: prog(), events: [] })).toEqual([{ kind: 'again', tempo: 60 }, { kind: 'slower', tempo: 50 }, { kind: 'plan' }]);
    expect(kinds(resultActions({ ...base, tempoPct: 40, clean: false, progress: prog(), events: [] }))).toEqual(['again', 'plan']);
    expect(kinds(resultActions({ ...base, tempoPct: 80, clean: true, progress: prog({ ladderIdx: 2 }), events: ['namesBlocked'] }))).toEqual(['noNames', 'plan']);
    expect(kinds(resultActions({ ...base, tempoPct: 100, clean: true, progress: prog({ ladderIdx: 4, cleanStreak: 3, stars: 2 }), events: ['star3Pending'] }))).toEqual(['plan', 'again']);
    expect(resultActions({ ...base, tempoPct: 60, clean: true, progress: prog({ ladderIdx: 2 }), events: ['cleanRun'] })[0]).toEqual({ kind: 'tempo', tempo: 80 });
  });

  it('a passage that sits leads back to the whole piece', () => {
    expect(kinds(resultActions({ mode: 'play', clean: true, finished: true, full: false, tempoPct: 60, progress: prog({ ladderIdx: 1 }), events: ['passageUp', 'passageReady'] }))).toEqual(['whole', 'again', 'plan']);
    expect(kinds(resultActions({ mode: 'play', clean: false, finished: true, full: false, tempoPct: 60, progress: prog(), events: [] }))).toEqual(['again', 'slower', 'plan']);
  });
});

describe('memorized pieces', () => {
  const run = (day: string, over: Partial<AttemptLite> = {}): AttemptLite => ({ mode: 'learn', full: true, clean: true, finished: true, durationMs: 8000, day, ...over });

  it('needs several fluent clean runs of the whole piece on at least two days', () => {
    const p = prog({ learnDone: true, stars: 1 });
    expect(MEMORIZED_RUNS).toBe(3);
    expect(looksMemorized(p, [run('2026-12-08'), run('2026-12-09'), run('2026-12-09')], 10)).toBe(true);
    // all on one day: maybe just warmed up
    expect(looksMemorized(p, [run('2026-12-09'), run('2026-12-09'), run('2026-12-09')], 10)).toBe(false);
    // slow learn runs are read note by note
    expect(looksMemorized(p, [run('2026-12-08', { durationMs: 30_000 }), run('2026-12-09', { durationMs: 30_000 }), run('2026-12-09', { durationMs: 30_000 })], 10)).toBe(false);
    // play runs with the metronome count however long they take; passages and unclean runs do not
    expect(looksMemorized(p, [run('2026-12-08', { mode: 'play', durationMs: 60_000 }), run('2026-12-09', { mode: 'play', durationMs: 60_000 }), run('2026-12-09')], 10)).toBe(true);
    expect(looksMemorized(p, [run('2026-12-08', { full: false }), run('2026-12-09', { clean: false }), run('2026-12-09'), run('2026-12-09')], 10)).toBe(false);
  });

  it('three stars always count, no progress never', () => {
    expect(looksMemorized(prog({ stars: 3 }), [], 10)).toBe(true);
    expect(looksMemorized(undefined, [run('2026-12-08'), run('2026-12-09'), run('2026-12-10')], 10)).toBe(false);
  });
});
