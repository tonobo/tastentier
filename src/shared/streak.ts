// Weekly streak: a week counts when the goal (e.g. 5 of 7 days) is reached. Rest days are fine,
// and totals never drop to zero.
//
// A day counts as practised as soon as one attempt or drill was finished on it (`sessions`); records
// without that information fall back to the minimum time.

import { addDays, diffDays, weekStart } from './dates.js';

export const MIN_SECONDS_PER_DAY = 120;

export interface DayRecord {
  day: string;
  seconds: number;
  /** finished attempts and drills on that day */
  sessions?: number;
}

export interface StreakOptions {
  minSeconds?: number;
  /** goal that was valid in a given week (key: Monday); weeks without an entry use `weeklyGoal` */
  weekGoals?: Record<string, number>;
}

export interface StreakInfo {
  weeklyGoal: number;
  /** days practised in the current week (Mon–Sun) */
  thisWeek: number;
  thisWeekMet: boolean;
  /** consecutive weeks with the goal reached (the running week counts once it is reached and never breaks the streak before it ends) */
  weekStreak: number;
  bestWeekStreak: number;
  totalDays: number;
  totalMinutes: number;
  practisedToday: boolean;
  /** from the day records, across week boundaries */
  practisedYesterday: boolean;
  /** earliest practised day; null before the first one */
  firstPractice: string | null;
  /** latest practised day before today; null when there is none (the mascot notices long breaks) */
  lastPracticeBefore: string | null;
  /** the goal of the running week was reached with today's practice */
  goalReachedToday: boolean;
  /** Mon..Sun of the current week */
  week: { day: string; practised: boolean; seconds: number; future: boolean }[];
}

export function computeStreak(days: DayRecord[], weeklyGoal: number, today: string, opts: StreakOptions = {}): StreakInfo {
  const minSeconds = opts.minSeconds ?? MIN_SECONDS_PER_DAY;
  const clamp = (g: number) => Math.min(7, Math.max(1, Math.round(g)));
  const goal = clamp(weeklyGoal);
  const goalOf = (week: string) => (opts.weekGoals?.[week] !== undefined ? clamp(opts.weekGoals[week]) : goal);
  const secondsByDay = new Map<string, number>();
  const sessionsByDay = new Map<string, number | undefined>();
  for (const d of days) {
    secondsByDay.set(d.day, (secondsByDay.get(d.day) ?? 0) + d.seconds);
    sessionsByDay.set(d.day, d.sessions === undefined ? sessionsByDay.get(d.day) : (sessionsByDay.get(d.day) ?? 0) + d.sessions);
  }
  const practised = new Set(
    [...secondsByDay].filter(([d, s]) => (sessionsByDay.get(d) !== undefined ? sessionsByDay.get(d)! > 0 : false) || s >= minSeconds).map(([d]) => d),
  );

  const perWeek = new Map<string, number>();
  for (const d of practised) {
    const w = weekStart(d);
    perWeek.set(w, (perWeek.get(w) ?? 0) + 1);
  }
  const thisW = weekStart(today);
  const thisWeek = perWeek.get(thisW) ?? 0;
  const thisGoal = goalOf(thisW);
  const thisWeekMet = thisWeek >= thisGoal;

  let weekStreak = thisWeekMet ? 1 : 0;
  for (let w = addDays(thisW, -7); (perWeek.get(w) ?? 0) >= goalOf(w); w = addDays(w, -7)) weekStreak++;

  let best = 0;
  const weeks = [...perWeek.keys()].sort();
  let run = 0;
  let prev: string | null = null;
  for (const w of weeks) {
    if ((perWeek.get(w) ?? 0) < goalOf(w)) {
      run = 0;
      prev = w;
      continue;
    }
    run = prev !== null && diffDays(w, prev) === 7 && run > 0 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = w;
  }

  let totalSeconds = 0;
  for (const s of secondsByDay.values()) totalSeconds += s;

  const week = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(thisW, i);
    return { day, practised: practised.has(day), seconds: secondsByDay.get(day) ?? 0, future: day > today };
  });

  const sortedDays = [...practised].sort();
  return {
    weeklyGoal: thisGoal,
    thisWeek,
    thisWeekMet,
    weekStreak,
    bestWeekStreak: Math.max(best, weekStreak),
    totalDays: practised.size,
    totalMinutes: Math.round(totalSeconds / 60),
    practisedToday: practised.has(today),
    practisedYesterday: practised.has(addDays(today, -1)),
    firstPractice: sortedDays[0] ?? null,
    lastPracticeBefore: sortedDays.filter((d) => d < today).at(-1) ?? null,
    goalReachedToday: practised.has(today) && thisWeek === thisGoal,
    week,
  };
}
