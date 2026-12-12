// The adaptive layer on the server: loads the facts for the learner model, keeps profile snapshots,
// merges rule and teacher directives into the plan and hands the trainers their generator bias.

import { addDays } from '../shared/dates.js';
import { completedLessonIds } from '../shared/gating.js';
import { DEFAULT_LANG, type Lang } from '../shared/i18n/core.js';
import { scoreTitle } from '../shared/localTitles.js';
import { computeProfile, mergeBias, ruleDirectives, PROFILE_DAYS, PROFILE_VERSION, TREND_DAYS, type GeneratorBias, type LearnerInput, type LearnerProfile, type MeasureFact, type RuleOutput, type Tip } from '../shared/learner/index.js';
import { mergeDirectives, type DailyPlan, type PlanDirective } from '../shared/plan.js';
import type { Hand, HandSel } from '../shared/score.js';
import type { DrillKind } from '../shared/curriculum/types.js';
import { inTx, type Sql } from './db.js';
import * as store from './store.js';
import { APP_TIME_ZONE } from './timeZone.js';
import { listDirectives, syncRuleDirectives, teacherBias, toPlanDirective, type Directive } from './teacher/directives.js';

export { APP_TIME_ZONE };

function hourIn(tz: string, d: Date): number | null {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(d)) % 24;
  } catch {
    return null;
  }
}

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Notes per written measure, day, mode and hand – the raw material for problem spots. `where` restricts attempt_notes. */
export async function loadMeasureFacts(sql: Sql, userId: string, where: ReturnType<Sql>): Promise<MeasureFact[]> {
  const rows = await sql`
    SELECT score_id, day, mode, hand, written_measure AS measure, array_agg(DISTINCT measure ORDER BY measure) AS played, count(DISTINCT attempt_id)::int AS attempts,
           (count(*) FILTER (WHERE kind = 'expected'))::int AS notes,
           (count(*) FILTER (WHERE kind = 'expected' AND (judgment IN ('verpasst', 'trouble') OR error_class IS NOT NULL)))::int AS errors,
           (count(*) FILTER (WHERE kind = 'expected' AND (error_class IN ('neighbour', 'octave', 'accidental', 'other') OR (mode = 'learn' AND wrong_presses > 0))))::int AS wrong,
           (count(*) FILTER (WHERE kind = 'expected' AND error_class = 'missed'))::int AS missed,
           (count(*) FILTER (WHERE kind = 'expected' AND error_class = 'early'))::int AS early,
           (count(*) FILTER (WHERE kind = 'expected' AND error_class = 'late'))::int AS late,
           (count(*) FILTER (WHERE kind = 'extra' AND error_class = 'extra'))::int AS extras
    FROM attempt_notes WHERE user_id = ${userId} AND ${where}
    GROUP BY score_id, day, mode, hand, written_measure`;
  return rows.map((r) => ({
    scoreId: r.score_id as string, day: r.day as string, mode: r.mode as 'learn' | 'play', hand: r.hand as Hand | null, measure: r.measure as number, played: (r.played as number[]).map(Number),
    attempts: r.attempts as number, notes: r.notes as number, errors: r.errors as number, wrong: r.wrong as number, missed: r.missed as number, early: r.early as number, late: r.late as number, extras: r.extras as number,
  }));
}

/** Everything the learner model needs, in a handful of aggregating queries. */
export async function loadLearnerInput(sql: Sql, userId: string, today: string, lang?: Lang): Promise<LearnerInput> {
  const since = addDays(today, -(PROFILE_DAYS - 1));
  const recent = addDays(today, -(TREND_DAYS - 1));
  const sinceAttempts = addDays(today, -41);
  const [user, attempts, measures, pitches, classes, pairs, trainer, weakNotes, [rhythm], intervals, ear, practiceDays, plans, pieces, lessons, custom] = await Promise.all([
    store.getUser(sql, userId),
    sql`
      SELECT score_id, day, created_at, mode, hands, full_run, finished, tempo_pct, bpm, clean, accuracy, timing_score, bias_r_ms, spread_r_ms, bias_l_ms, spread_l_ms,
             (result->>'velocityStd')::float AS vel_std, duration_ms, COALESCE((aids->>'noteNames')::boolean, false) AS note_names
      FROM attempts WHERE user_id = ${userId} AND day >= ${sinceAttempts} AND day <= ${today} AND scoring_version >= 2
      ORDER BY created_at DESC LIMIT 4000`,
    loadMeasureFacts(sql, userId, sql`day >= ${since} AND day <= ${today}`),
    sql`
      SELECT (day >= ${recent}) AS recent, mode, hand, pitch, count(*)::int AS notes,
             (count(*) FILTER (WHERE error_class IN ('neighbour', 'octave', 'accidental', 'other') OR wrong_presses > 0))::int AS wrong
      FROM attempt_notes WHERE user_id = ${userId} AND kind = 'expected' AND hand IS NOT NULL AND day >= ${since} AND day <= ${today}
      GROUP BY 1, mode, hand, pitch`,
    // note errors, plus fermatas held too short and pedal marks that went wrong (pedal-missing, pedal-early, pedal-blurred)
    sql`
      SELECT (day >= ${recent}) AS recent, error_class AS cls, count(*)::int AS n
      FROM attempt_notes WHERE user_id = ${userId} AND error_class IS NOT NULL AND (kind = 'expected' OR error_class = 'extra') AND day >= ${since} AND day <= ${today}
      GROUP BY 1, error_class
      UNION ALL
      SELECT (day >= ${recent}) AS recent, 'fermata-short' AS cls, count(*)::int AS n
      FROM attempt_notes WHERE user_id = ${userId} AND fermata_held = false AND day >= ${since} AND day <= ${today}
      GROUP BY 1
      UNION ALL
      SELECT (day >= ${recent}) AS recent, 'pedal-' || judgment AS cls, count(*)::int AS n
      FROM attempt_pedals WHERE user_id = ${userId} AND (judgment = 'blurred' OR (counted AND judgment IN ('missing', 'early'))) AND day >= ${since} AND day <= ${today}
      GROUP BY 1, judgment`,
    store.wrongKeyPairs(sql, userId, { today, days: PROFILE_DAYS, limit: 20 }),
    sql`
      SELECT (day >= ${recent}) AS recent, kind, stage, clef, count(*)::int AS n, (count(*) FILTER (WHERE correct))::int AS correct,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY rt_ms) FILTER (WHERE correct AND rt_ms IS NOT NULL) AS median_rt,
             avg((detail->>'accuracy')::float) FILTER (WHERE kind = 'blattspiel') AS avg_acc
      FROM trainer_items WHERE user_id = ${userId} AND day >= ${since} AND day <= ${today}
      GROUP BY 1, kind, stage, clef`,
    store.getWeakNotes(sql, userId, { sinceDay: since, minSeen: 3, limit: 12 }),
    sql`
      SELECT avg(o.delta_ms) AS mean FROM trainer_onsets o JOIN trainer_items i ON i.id = o.item_id
      WHERE i.user_id = ${userId} AND i.kind = 'rhythmus' AND i.day >= ${since} AND i.day <= ${today}`,
    store.getItemGroupStats(sql, userId, 'intervalle', { sinceDay: since }),
    store.getItemGroupStats(sql, userId, 'gehoer', { sinceDay: since }),
    store.getPracticeDays(sql, userId),
    sql`SELECT day, items FROM daily_plans WHERE user_id = ${userId} AND day >= ${addDays(today, -14)} AND day <= ${today}`,
    store.getPieces(sql, userId),
    store.getLessons(sql, userId),
    store.listCustomScores(sql, userId),
  ]);
  return {
    today,
    lang: lang ?? user.settings.language ?? DEFAULT_LANG,
    attempts: attempts.map((r) => ({
      scoreId: r.score_id as string, day: r.day as string, hour: hourIn(APP_TIME_ZONE, new Date(r.created_at as string)), atMs: new Date(r.created_at as string).getTime(),
      mode: r.mode as 'learn' | 'play', hands: r.hands as HandSel, full: r.full_run as boolean, finished: r.finished as boolean, tempoPct: r.tempo_pct as number, bpm: Number(r.bpm),
      clean: r.clean as boolean, accuracy: n(r.accuracy), timingScore: n(r.timing_score), biasR: n(r.bias_r_ms), spreadR: n(r.spread_r_ms), biasL: n(r.bias_l_ms), spreadL: n(r.spread_l_ms),
      velocityStd: n(r.vel_std), durationMs: r.duration_ms as number, noteNames: r.note_names as boolean,
    })),
    measures,
    pitches: pitches.map((r) => ({ recent: r.recent as boolean, mode: r.mode as 'learn' | 'play', hand: r.hand as Hand, pitch: r.pitch as number, notes: r.notes as number, wrong: r.wrong as number })),
    errorClasses: classes.map((r) => ({ recent: r.recent as boolean, cls: r.cls as string, count: r.n as number })),
    wrongPairs: pairs.map((p) => ({ expected: p.expectedPitch, played: p.playedPitch, cls: p.errorClass, count: p.count })),
    trainer: trainer.map((r) => ({
      recent: r.recent as boolean, kind: r.kind as DrillKind, stage: r.stage as number | null, clef: r.clef as 'treble' | 'bass' | null, n: r.n as number, correct: r.correct as number,
      medianRtMs: n(r.median_rt), avgAccuracy: n(r.avg_acc),
    })),
    weakNotes: weakNotes.map((w) => ({ clef: w.clef, pitch: w.pitch, seen: w.seen, correct: w.correct, confusedWith: w.confusions[0]?.answered ?? null })),
    rhythmMeanDeltaMs: n(rhythm?.mean),
    groups: [...intervals.map((g) => ({ kind: 'intervalle' as const, group: g.group, seen: g.seen, correct: g.correct })), ...ear.map((g) => ({ kind: 'gehoer' as const, group: g.group, seen: g.seen, correct: g.correct }))],
    practiceDays,
    plans: plans.map((r) => ({ day: r.day as string, items: (r.items as { kind: string; done: boolean }[]).map((i) => ({ kind: i.kind, done: !!i.done })) })),
    pieces,
    completedLessons: Object.entries(lessons).filter(([, l]) => l.completedAt).map(([id, l]) => ({ id, day: l.completedDay ?? l.completedAt!.slice(0, 10) })),
    scoreTitles: Object.fromEntries(custom.map((c) => [c.id, c.title])),
    dailyMinutes: user.settings.dailyMinutes,
    weeklyGoal: user.settings.weeklyGoal,
  };
}

/**
 * Compute the profile for `day` and keep it as that day's snapshot. Its texts (skill names, evidence, reasons,
 * labels of problem spots) are written in `lang` (default: the user's language) and the snapshot remembers it.
 */
export async function computeAndStoreProfile(sql: Sql, userId: string, day: string, lang?: Lang): Promise<LearnerProfile> {
  const profile = computeProfile(await loadLearnerInput(sql, userId, day, lang));
  await sql`
    INSERT INTO learner_profiles (user_id, day, version, profile) VALUES (${userId}, ${day}, ${PROFILE_VERSION}, ${sql.json(profile as never)})
    ON CONFLICT (user_id, day) DO UPDATE SET version = EXCLUDED.version, profile = EXCLUDED.profile, computed_at = now()`;
  return profile;
}

/** The newest stored profile (of `day` or earlier), without recomputing. */
export async function latestProfile(sql: Sql, userId: string, day: string, opts: { before?: boolean } = {}): Promise<LearnerProfile | null> {
  const [row] = await sql`
    SELECT profile FROM learner_profiles WHERE user_id = ${userId} AND version = ${PROFILE_VERSION} AND ${opts.before ? sql`day < ${day}` : sql`day <= ${day}`}
    ORDER BY day DESC LIMIT 1`;
  return row ? (row.profile as LearnerProfile) : null;
}

/**
 * The profile of `day`: the stored snapshot when nothing was practised since it was computed and it is written in
 * `lang` (default: the user's language), a fresh one otherwise.
 */
export async function ensureProfile(sql: Sql, userId: string, day: string, lang?: Lang): Promise<LearnerProfile> {
  const l = await store.userLang(sql, userId, lang);
  const [row] = await sql`
    SELECT profile, computed_at >= COALESCE(GREATEST(
             (SELECT max(created_at) FROM attempts WHERE user_id = ${userId}),
             (SELECT max(created_at) FROM drill_sessions WHERE user_id = ${userId})), '-infinity') AS fresh
    FROM learner_profiles WHERE user_id = ${userId} AND day = ${day} AND version = ${PROFILE_VERSION}`;
  // snapshots from before the language setting carry no language: they are German
  if (row?.fresh && ((row.profile as LearnerProfile).lang ?? 'de') === l) return row.profile as LearnerProfile;
  return computeAndStoreProfile(sql, userId, day, l);
}

export interface ProfileHistoryPoint {
  day: string;
  /** skill id → score (0–1) */
  scores: Record<string, number | null>;
}

/** Skill scores of the stored snapshots, oldest first. */
export async function profileHistory(sql: Sql, userId: string, day: string, days = 120): Promise<ProfileHistoryPoint[]> {
  const rows = await sql`SELECT day, profile FROM learner_profiles WHERE user_id = ${userId} AND day >= ${addDays(day, -days)} AND day <= ${day} ORDER BY day`;
  return rows.map((r) => ({ day: r.day as string, scores: Object.fromEntries((r.profile as LearnerProfile).skills.map((s) => [s.id, s.score])) }));
}

async function ruleOutput(sql: Sql, userId: string, day: string, lang?: Lang): Promise<{ profile: LearnerProfile; rules: RuleOutput; lang: Lang }> {
  const l = await store.userLang(sql, userId, lang);
  const profile = await ensureProfile(sql, userId, day, l);
  const [pieces, lessons, user] = await Promise.all([store.getPieces(sql, userId), store.getLessons(sql, userId), store.getUser(sql, userId)]);
  return { profile, lang: l, rules: ruleDirectives(profile, { today: day, completedLessons: [...completedLessonIds(lessons)], pieces, lang: l, naming: user.settings.naming }) };
}

/** The directives a plan for `day` is generated with: rules of the learner model merged with the teacher's (teacher wins). */
export async function planDirectives(sql: Sql, userId: string, day: string, lang?: Lang): Promise<PlanDirective[]> {
  const { rules, lang: l } = await ruleOutput(sql, userId, day, lang);
  const teacher = (await listDirectives(sql, userId, day, { source: 'teacher' })).map((d) => toPlanDirective(d, l)).filter((d): d is PlanDirective => !!d);
  // a rule the teacher overrides is not shown as a directive of its own
  const merged = mergeDirectives(rules.directives, teacher);
  const fromRules = await syncRuleDirectives(sql, userId, day, rules.directives.filter((d) => merged.includes(d)));
  return mergeDirectives(fromRules, teacher);
}

/** The plan of `day`; a new one is written in `lang` (default: the user's language). */
export function getOrCreatePlan(sql: Sql, userId: string, day: string, lang?: Lang): Promise<DailyPlan> {
  return store.getOrCreatePlan(sql, userId, day, () => planDirectives(sql, userId, day, lang), lang);
}

export async function regeneratePlan(sql: Sql, userId: string, day: string, lang?: Lang): Promise<DailyPlan> {
  return store.regeneratePlan(sql, userId, day, await planDirectives(sql, userId, day, lang), lang);
}

/**
 * After a directive was set or lifted: an automatic plan for `day` that nobody has started yet is rebuilt, so
 * that the change shows at once. Returns whether today's plan changed.
 */
export async function refreshUntouchedPlan(sql: Sql, userId: string, day: string, lang?: Lang): Promise<boolean> {
  const untouched = (plan: DailyPlan | null) => !!plan && plan.source === 'auto' && !plan.items.some((i) => i.done);
  if (!untouched(await store.getPlan(sql, userId, day))) return false;
  const directives = await planDirectives(sql, userId, day, lang);
  // checked again under the row lock: a tick that arrived meanwhile is not overwritten by the new plan
  return inTx(sql, async (t) => {
    if (!untouched(await store.getPlan(t, userId, day, true))) return false;
    await store.regeneratePlan(t, userId, day, directives, lang);
    return true;
  });
}

export interface Coach {
  bias: GeneratorBias;
  /** what to do first, per piece (teacher tips win over rule tips) */
  tips: (Tip & { source: 'teacher' | 'auto' })[];
  directives: Directive[];
}

/** What the practice page and the trainers show and use: generator bias, the current tip per piece, active directives. */
export async function coach(sql: Sql, userId: string, day: string, lang?: Lang): Promise<Coach> {
  const { rules, lang: l } = await ruleOutput(sql, userId, day, lang);
  const directives = await listDirectives(sql, userId, day);
  const tips: Coach['tips'] = [];
  const have = new Set<string>();
  const add = (t: Tip, source: 'teacher' | 'auto') => {
    if (!t.scoreId || have.has(t.scoreId)) return;
    have.add(t.scoreId);
    tips.push({ ...t, source });
  };
  // newest teacher feedback first (not older than a week), then the teacher's focus directives, then the rules
  const fb = await sql`
    SELECT tips, source FROM teacher_feedback WHERE user_id = ${userId} AND day >= ${addDays(day, -7)} AND source = 'teacher'
    ORDER BY created_at DESC LIMIT 5`;
  for (const r of fb) for (const t of r.tips as Tip[]) add(t, 'teacher');
  for (const d of directives) {
    if (d.source === 'teacher' && d.kind === 'focus' && d.payload.scoreId) add({ text: d.reason, scoreId: d.payload.scoreId, hands: d.payload.hands }, 'teacher');
  }
  for (const t of rules.tips) add(t, 'auto');
  const titles = new Map((await store.listCustomScores(sql, userId)).map((c) => [c.id, c.title]));
  for (const d of directives) if (d.payload.scoreId) d.title = scoreTitle(d.payload.scoreId, l, titles);
  return { bias: mergeBias(rules.bias, teacherBias(directives, l)), tips, directives };
}
