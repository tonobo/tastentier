import { describe, expect, it } from 'vitest';
import { computeStreak, type DayRecord } from '../../src/shared/streak';
import { addDays, diffDays, isDay, weekStart } from '../../src/shared/dates';
import { deNumber, deSeconds, plural, pluralWord } from '../../src/shared/format';

const d = (day: string, seconds = 600): DayRecord => ({ day, seconds });
// 2026-03-02 is a Monday
const week = (monday: string, n: number) => Array.from({ length: n }, (_, i) => d(addDays(monday, i)));

describe('dates', () => {
  it('does day arithmetic', () => {
    expect(addDays('2026-02-27', 3)).toBe('2026-03-02');
    expect(diffDays('2026-03-02', '2026-02-27')).toBe(3);
    expect(weekStart('2026-03-08')).toBe('2026-03-02');
    expect(weekStart('2026-03-02')).toBe('2026-03-02');
    expect(isDay('2026-03-02')).toBe(true);
    expect(isDay('2026-3-2')).toBe(false);
    expect(isDay('2026-13-40')).toBe(false);
  });
});

describe('weekly streak', () => {
  it('is empty without practice, but nothing is negative', () => {
    const s = computeStreak([], 5, '2026-03-04');
    expect(s).toMatchObject({ thisWeek: 0, weekStreak: 0, totalDays: 0, totalMinutes: 0, practisedToday: false });
    expect(s.week).toHaveLength(7);
    expect(s.week[3].future).toBe(true);
  });

  it('counts days of the running week', () => {
    const s = computeStreak([d('2026-03-02'), d('2026-03-04')], 5, '2026-03-04');
    expect(s).toMatchObject({ thisWeek: 2, thisWeekMet: false, practisedToday: true, totalDays: 2, totalMinutes: 20 });
    expect(s.week.map((w) => w.practised)).toEqual([true, false, true, false, false, false, false]);
  });

  it('knows the latest practised day before today (for long breaks)', () => {
    expect(computeStreak([], 5, '2026-03-04').lastPracticeBefore).toBeNull();
    expect(computeStreak([d('2026-02-20'), d('2026-02-24'), d('2026-03-04')], 5, '2026-03-04').lastPracticeBefore).toBe('2026-02-24');
    // today alone does not count, and days below the minimum are no practice days
    expect(computeStreak([d('2026-03-04')], 5, '2026-03-04').lastPracticeBefore).toBeNull();
    expect(computeStreak([d('2026-03-01'), d('2026-03-03', 30)], 5, '2026-03-04').lastPracticeBefore).toBe('2026-03-01');
  });

  it('ignores days below the minimum but keeps their minutes', () => {
    const s = computeStreak([d('2026-03-02', 60), d('2026-03-03', 600)], 5, '2026-03-03');
    expect(s.thisWeek).toBe(1);
    expect(s.totalMinutes).toBe(11);
  });

  it('counts a week once the goal is reached; rest days are fine', () => {
    const s = computeStreak(week('2026-03-02', 5), 5, '2026-03-06');
    expect(s).toMatchObject({ thisWeekMet: true, weekStreak: 1 });
  });

  it('keeps the streak of past weeks while the current week is still open', () => {
    const days = [...week('2026-02-16', 5), ...week('2026-02-23', 6), d('2026-03-02')];
    const s = computeStreak(days, 5, '2026-03-02');
    expect(s).toMatchObject({ weekStreak: 2, thisWeekMet: false, thisWeek: 1 });
  });

  it('breaks after a missed week but totals survive', () => {
    const days = [...week('2026-02-09', 5), ...week('2026-02-16', 2), ...week('2026-02-23', 5), ...week('2026-03-02', 5)];
    const s = computeStreak(days, 5, '2026-03-08');
    expect(s.weekStreak).toBe(2);
    expect(s.bestWeekStreak).toBe(2);
    expect(s.totalDays).toBe(17);
  });

  it('remembers the best streak', () => {
    const days = [...week('2026-01-05', 5), ...week('2026-01-12', 5), ...week('2026-01-19', 5), ...week('2026-02-23', 5)];
    const s = computeStreak(days, 5, '2026-03-04');
    expect(s.weekStreak).toBe(1);
    expect(s.bestWeekStreak).toBe(3);
  });

  it('merges several records of the same day and clamps the goal', () => {
    const s = computeStreak([d('2026-03-02', 70), d('2026-03-02', 70)], 12, '2026-03-02');
    expect(s.thisWeek).toBe(1);
    expect(s.weeklyGoal).toBe(7);
  });

  it('counts a day as soon as one attempt or drill was finished, however short (C3)', () => {
    const s = computeStreak([{ day: '2026-03-02', seconds: 40, sessions: 1 }, { day: '2026-03-03', seconds: 300, sessions: 0 }, { day: '2026-03-04', seconds: 20, sessions: 0 }], 5, '2026-03-04');
    // Monday: one short finished run counts; Tuesday: five minutes of reading count through the time; Wednesday: an aborted run does not
    expect(s.week.map((w) => w.practised)).toEqual([true, true, false, false, false, false, false]);
    expect(s).toMatchObject({ totalDays: 2, practisedToday: false, totalMinutes: 6 });
  });

  it('knows about yesterday across the week boundary and about the first practice day (C3)', () => {
    // Sunday practised, today is Monday: the running week is empty, yesterday still counts
    const monday = computeStreak([d('2026-03-01')], 5, '2026-03-02');
    expect(monday).toMatchObject({ practisedYesterday: true, thisWeek: 0, firstPractice: '2026-03-01' });
    expect(computeStreak([d('2026-02-27')], 5, '2026-03-02').practisedYesterday).toBe(false);
    expect(computeStreak([], 5, '2026-03-02')).toMatchObject({ practisedYesterday: false, firstPractice: null });
    expect(computeStreak([d('2026-03-02')], 5, '2026-03-02')).toMatchObject({ practisedYesterday: false, firstPractice: '2026-03-02', practisedToday: true });
  });

  it('judges every week by the goal that was valid in it (C10)', () => {
    const days = [...week('2026-02-16', 3), ...week('2026-02-23', 3), ...week('2026-03-02', 3)];
    // the goal was 3 in the past weeks and was raised to 5 this week: the past is not rewritten
    const s = computeStreak(days, 5, '2026-03-04', { weekGoals: { '2026-02-16': 3, '2026-02-23': 3, '2026-03-02': 5 } });
    expect(s).toMatchObject({ weekStreak: 2, bestWeekStreak: 2, thisWeekMet: false, weeklyGoal: 5 });
    // without stored goals the current setting applies everywhere (old behaviour)
    expect(computeStreak(days, 5, '2026-03-04').weekStreak).toBe(0);
    // lowering the goal later does not create a streak in hindsight either
    expect(computeStreak(days, 3, '2026-03-04', { weekGoals: { '2026-02-16': 5, '2026-02-23': 5 } })).toMatchObject({ weekStreak: 1, thisWeekMet: true });
  });

  it('reports the day on which the weekly goal is reached', () => {
    expect(computeStreak(week('2026-03-02', 5), 5, '2026-03-06').goalReachedToday).toBe(true);
    expect(computeStreak(week('2026-03-02', 5), 5, '2026-03-07').goalReachedToday).toBe(false); // reached yesterday
    expect(computeStreak(week('2026-03-02', 6), 5, '2026-03-07').goalReachedToday).toBe(false); // already beyond
    expect(computeStreak(week('2026-03-02', 4), 5, '2026-03-05').goalReachedToday).toBe(false);
  });
});

describe('German number formatting', () => {
  it('uses singular and plural correctly', () => {
    expect(plural(1, 'falscher Ton', 'falsche Töne')).toBe('1 falscher Ton');
    expect(plural(0, 'falscher Ton', 'falsche Töne')).toBe('0 falsche Töne');
    expect(plural(3, 'Minute', 'Minuten')).toBe('3 Minuten');
    expect(pluralWord(1, 'Übetag', 'Übetage')).toBe('Übetag');
  });
  it('uses a decimal comma', () => {
    expect(deNumber(3.3)).toBe('3,3');
    expect(deNumber(2, 1)).toBe('2,0');
    expect(deSeconds(3323)).toBe('3,3 s');
  });
});
