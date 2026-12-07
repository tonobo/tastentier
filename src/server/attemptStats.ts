// Per-note attempt data: what is written for every attempt, and typed queries over it.
// The adaptive layer (learner model) and the teacher tools build on these functions; they are re-exported from store.ts.

import { addDays } from '../shared/dates.js';
import type { PedalJudgment } from '../shared/engine/pedal.js';
import { classifyWrong, type PlayResult } from '../shared/engine/play.js';
import type { WaitResult } from '../shared/engine/wait.js';
import type { RecentPerformance } from '../shared/plan.js';
import type { Hand, ScoreEvent } from '../shared/score.js';
import type { Sql } from './db.js';

export type NoteErrorClass = 'neighbour' | 'octave' | 'accidental' | 'other' | 'missed' | 'early' | 'late' | 'extra' | 'ghost';

/** One row of `attempt_notes`. */
export interface AttemptNoteRow {
  seq: number;
  kind: 'expected' | 'extra';
  /** index into score.notes; null for extra keys that replaced nothing */
  noteIdx: number | null;
  /** played measure, 0-based (the score is the expanded sequence, see shared/repeats.ts) */
  measure: number;
  /** written measure, 0-based: the number printed in the music; equal to `measure` without repeats */
  writtenMeasure: number;
  /** 1-based position inside the measure in quarter notes */
  beat: number | null;
  hand: Hand | null;
  /** expected pitch; for extras the key that was struck */
  pitch: number;
  playedPitches: number[];
  /** play: perfekt | gut | ok | verpasst; learn: done | trouble; extras: null */
  judgment: string | null;
  onsetDevMs: number | null;
  durationRatio: number | null;
  velocity: number | null;
  errorClass: NoteErrorClass | null;
  hintShown: boolean;
  wrongPresses: number;
  responseMs: number | null;
  /** notes with a fermata that were played: held long enough? null otherwise */
  fermataHeld?: boolean | null;
}

/** Rows for a play-mode result: every expected note, then every key that did not belong. */
export function noteRowsFromPlay(r: PlayResult, writtenOf: (playedMeasure: number) => number = (m) => m): AttemptNoteRow[] {
  const rows: AttemptNoteRow[] = r.notes.map((n, seq) => ({
    seq, kind: 'expected', noteIdx: n.idx, measure: n.measure, writtenMeasure: writtenOf(n.measure), beat: n.beat ?? null, hand: n.hand, pitch: n.pitch, playedPitches: n.playedPitches ?? [],
    judgment: n.judgment, onsetDevMs: n.delta ?? null, durationRatio: n.heldRatio ?? null, velocity: n.vel ?? null, errorClass: n.errorClass ?? null,
    hintShown: false, wrongPresses: n.playedPitches?.length ?? 0, responseMs: null, fermataHeld: n.fermataHeld ?? null,
  }));
  for (const x of r.extras) {
    rows.push({
      seq: rows.length, kind: 'extra', noteIdx: x.insteadOf ?? null, measure: x.measure, writtenMeasure: writtenOf(x.measure), beat: null, hand: null, pitch: x.pitch, playedPitches: [x.pitch],
      judgment: null, onsetDevMs: null, durationRatio: null, velocity: x.vel, errorClass: x.cls, hintShown: false, wrongPresses: 0, responseMs: null,
    });
  }
  return rows;
}

/** Rows for a learn-mode run: every note of every event that was reached. */
export function noteRowsFromLearn(events: ScoreEvent[], r: Pick<WaitResult, 'wrongByEvent' | 'wrongPitches' | 'eventMs'>, hinted: number[], measureStartOf: (measure: number) => number, writtenOf: (playedMeasure: number) => number = (m) => m): AttemptNoteRow[] {
  const hintSet = new Set(hinted);
  const rows: AttemptNoteRow[] = [];
  events.forEach((ev, i) => {
    const reached = r.eventMs?.[i] !== undefined;
    const wrong = r.wrongByEvent[i] ?? 0;
    if (!reached && wrong === 0) return;
    const wrongPitches = r.wrongPitches?.[i] ?? [];
    for (const n of ev.notes) {
      rows.push({
        seq: rows.length, kind: 'expected', noteIdx: n.idx, measure: n.measure, writtenMeasure: writtenOf(n.measure), beat: Math.round((n.start - measureStartOf(n.measure) + 1) * 1000) / 1000, hand: n.hand, pitch: n.pitch,
        playedPitches: wrongPitches, judgment: !reached ? null : wrong > 0 ? 'trouble' : 'done', onsetDevMs: null, durationRatio: null, velocity: null,
        errorClass: wrongPitches.length ? classifyWrong(nearest(ev, wrongPitches[0]), wrongPitches[0]) : null,
        hintShown: hintSet.has(i), wrongPresses: wrong, responseMs: reached ? r.eventMs![i] : null,
      });
    }
  });
  return rows;
}

/** One row of `attempt_pedals`. */
export interface AttemptPedalRow {
  seq: number;
  kind: 'span' | 'blur';
  measure: number;
  writtenMeasure: number;
  startBeat: number;
  endBeat: number;
  change: boolean;
  judgment: PedalJudgment | 'blurred';
  /** span: pedal down relative to the written start (+ = after the attack); blur: ms held down without a mark */
  devMs: number | null;
  counted: boolean;
}

/** Rows for the pedal of a play-mode run: nothing when the pedal was not evaluated (no pedal heard, none declared). */
export function pedalRowsFromPlay(r: PlayResult, writtenOf: (playedMeasure: number) => number = (m) => m): AttemptPedalRow[] {
  const p = r.pedal;
  if (!p || !(p.heard || p.counts)) return [];
  const rows: AttemptPedalRow[] = p.spans.map((s, seq) => ({
    seq, kind: 'span', measure: s.measure, writtenMeasure: writtenOf(s.measure), startBeat: s.startBeat, endBeat: s.endBeat, change: s.change, judgment: s.judgment,
    devMs: s.downDelta ?? null, counted: p.counts,
  }));
  for (const b of p.blurs) {
    rows.push({ seq: rows.length, kind: 'blur', measure: b.measure, writtenMeasure: writtenOf(b.measure), startBeat: b.startBeat, endBeat: b.endBeat, change: false, judgment: 'blurred', devMs: b.ms, counted: false });
  }
  return rows;
}

export async function insertAttemptPedals(sql: Sql, meta: { attemptId: string; userId: string; scoreId: string; day: string; mode: 'learn' | 'play' }, rows: AttemptPedalRow[]): Promise<void> {
  if (!rows.length) return;
  await sql`
    INSERT INTO attempt_pedals (attempt_id, seq, user_id, score_id, day, mode, kind, measure, written_measure, start_beat, end_beat, change, judgment, dev_ms, counted)
    SELECT ${meta.attemptId}::bigint, x.seq, ${meta.userId}, ${meta.scoreId}, ${meta.day}::date, ${meta.mode}, x.kind, x.measure, x."writtenMeasure", x."startBeat", x."endBeat",
           x.change, x.judgment, x."devMs", x.counted
    FROM jsonb_to_recordset(${sql.json(rows as never)}) AS x(
      seq int, kind text, measure int, "writtenMeasure" int, "startBeat" real, "endBeat" real, change boolean, judgment text, "devMs" real, counted boolean)`;
}

export async function getAttemptPedals(sql: Sql, userId: string, attemptId: string): Promise<AttemptPedalRow[]> {
  if (!/^\d+$/.test(attemptId)) return [];
  const rows = await sql`SELECT * FROM attempt_pedals WHERE user_id = ${userId} AND attempt_id = ${attemptId} ORDER BY seq`;
  return rows.map((r) => ({
    seq: r.seq as number, kind: r.kind as 'span' | 'blur', measure: r.measure as number, writtenMeasure: r.written_measure as number, startBeat: r.start_beat as number,
    endBeat: r.end_beat as number, change: r.change as boolean, judgment: r.judgment as AttemptPedalRow['judgment'], devMs: r.dev_ms as number | null, counted: r.counted as boolean,
  }));
}

export interface PedalStats {
  /** play-mode runs in which the pedal was evaluated */
  runs: number;
  spans: number;
  ok: number;
  late: number;
  early: number;
  missing: number;
  blurred: number;
  /** written measures (0-based) with the most missing or early marks, worst first */
  measures: { measure: number; faults: number }[];
}

/** How the pedal went over a window: per judgment, and where it goes wrong most. */
export async function pedalStats(sql: Sql, userId: string, w: StatsWindow): Promise<PedalStats> {
  const [rows, bars] = await Promise.all([
    sql`
      SELECT count(DISTINCT attempt_id)::int AS runs, (count(*) FILTER (WHERE kind = 'span'))::int AS spans,
             (count(*) FILTER (WHERE judgment = 'ok'))::int AS ok, (count(*) FILTER (WHERE judgment = 'late'))::int AS late,
             (count(*) FILTER (WHERE judgment = 'early'))::int AS early, (count(*) FILTER (WHERE judgment = 'missing'))::int AS missing,
             (count(*) FILTER (WHERE judgment = 'blurred'))::int AS blurred
      FROM attempt_pedals WHERE user_id = ${userId} AND day >= ${since(w)} AND day <= ${w.today}
        ${w.scoreId ? sql`AND score_id = ${w.scoreId}` : sql``}`,
    sql`
      SELECT written_measure AS measure, count(*)::int AS faults FROM attempt_pedals
      WHERE user_id = ${userId} AND kind = 'span' AND judgment IN ('missing', 'early') AND day >= ${since(w)} AND day <= ${w.today}
        ${w.scoreId ? sql`AND score_id = ${w.scoreId}` : sql``}
      GROUP BY written_measure ORDER BY faults DESC, written_measure LIMIT 5`,
  ]);
  const r = rows[0];
  return {
    runs: r.runs as number, spans: r.spans as number, ok: r.ok as number, late: r.late as number, early: r.early as number, missing: r.missing as number, blurred: r.blurred as number,
    measures: bars.map((b) => ({ measure: b.measure as number, faults: b.faults as number })),
  };
}

function nearest(ev: ScoreEvent, pitch: number): number {
  return ev.notes.reduce((best, n) => (Math.abs(n.pitch - pitch) < Math.abs(best - pitch) ? n.pitch : best), ev.notes[0].pitch);
}

export async function insertAttemptNotes(sql: Sql, meta: { attemptId: string; userId: string; scoreId: string; day: string; mode: 'learn' | 'play' }, rows: AttemptNoteRow[]): Promise<void> {
  if (!rows.length) return;
  await sql`
    INSERT INTO attempt_notes (attempt_id, seq, user_id, score_id, day, mode, kind, note_idx, measure, written_measure, beat, hand, pitch, played_pitches, judgment,
                               onset_dev_ms, duration_ratio, velocity, error_class, hint_shown, wrong_presses, response_ms, fermata_held)
    SELECT ${meta.attemptId}::bigint, x.seq, ${meta.userId}, ${meta.scoreId}, ${meta.day}::date, ${meta.mode}, x.kind, x."noteIdx", x.measure, COALESCE(x."writtenMeasure", x.measure), x.beat, x.hand, x.pitch,
           COALESCE(x."playedPitches", '{}'), x.judgment, x."onsetDevMs", x."durationRatio", x.velocity, x."errorClass", x."hintShown", x."wrongPresses", x."responseMs", x."fermataHeld"
    FROM jsonb_to_recordset(${sql.json(rows as never)}) AS x(
      seq int, kind text, "noteIdx" int, measure int, "writtenMeasure" int, beat real, hand text, pitch int, "playedPitches" int[], judgment text, "onsetDevMs" real,
      "durationRatio" real, velocity int, "errorClass" text, "hintShown" boolean, "wrongPresses" int, "responseMs" int, "fermataHeld" boolean)`;
}

// ------------------------------------------------------------------ queries

export interface StatsWindow {
  /** local day the window ends on (inclusive) */
  today: string;
  /** length of the window in days (default 14) */
  days?: number;
  /** restrict to one score */
  scoreId?: string;
  /** restrict to one mode (default: both) */
  mode?: 'learn' | 'play';
}

function since(w: StatsWindow): string {
  return addDays(w.today, -(Math.max(1, w.days ?? 14) - 1));
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10);

export async function getAttemptNotes(sql: Sql, userId: string, attemptId: string): Promise<AttemptNoteRow[]> {
  if (!/^\d+$/.test(attemptId)) return [];
  const rows = await sql`SELECT * FROM attempt_notes WHERE user_id = ${userId} AND attempt_id = ${attemptId} ORDER BY seq`;
  return rows.map((r) => ({
    seq: r.seq as number, kind: r.kind as 'expected' | 'extra', noteIdx: r.note_idx as number | null, measure: r.measure as number, writtenMeasure: r.written_measure as number, beat: r.beat as number | null,
    hand: r.hand as Hand | null, pitch: r.pitch as number, playedPitches: r.played_pitches as number[], judgment: r.judgment as string | null,
    onsetDevMs: r.onset_dev_ms as number | null, durationRatio: r.duration_ratio as number | null, velocity: r.velocity as number | null,
    errorClass: r.error_class as NoteErrorClass | null, hintShown: r.hint_shown as boolean, wrongPresses: r.wrong_presses as number, responseMs: r.response_ms as number | null,
    fermataHeld: r.fermata_held as boolean | null,
  }));
}

export interface ProblemMeasure {
  /** written measure, 0-based: the number printed in the music (a repeated measure is one entry) */
  measure: number;
  /** played measures (0-based, ascending) in which it sounded – what a loop on the practice page selects */
  playedMeasures: number[];
  /** attempts that touched this measure */
  attempts: number;
  /** expected notes over all those attempts */
  notes: number;
  /** notes that were missed, replaced by a wrong key, far off in time or (learn mode) only found after a wrong key */
  errors: number;
  /** additional keys that belonged nowhere (ghost notes not counted) */
  extras: number;
  /** (errors + extras) / notes */
  errorRate: number;
  /** play mode: mean signed onset deviation in ms (+ = late) and its spread */
  meanDevMs: number | null;
  spreadMs: number | null;
  /** learn mode: mean time per grip in ms and how often the key marking was needed */
  meanResponseMs: number | null;
  hints: number;
}

/** Written measures of one score ordered by error rate, worst first (measures without any error are left out unless `includeClean`). */
export async function problemMeasures(sql: Sql, userId: string, scoreId: string, w: Omit<StatsWindow, 'scoreId'> & { includeClean?: boolean; limit?: number }): Promise<ProblemMeasure[]> {
  const rows = await sql`
    SELECT written_measure AS measure,
           array_agg(DISTINCT measure ORDER BY measure) AS played,
           count(DISTINCT attempt_id)::int AS attempts,
           (count(*) FILTER (WHERE kind = 'expected'))::int AS notes,
           (count(*) FILTER (WHERE kind = 'expected' AND (judgment IN ('verpasst', 'trouble') OR error_class IS NOT NULL)))::int AS errors,
           (count(*) FILTER (WHERE kind = 'extra' AND error_class = 'extra'))::int AS extras,
           avg(onset_dev_ms) FILTER (WHERE kind = 'expected' AND judgment <> 'verpasst') AS mean_dev,
           stddev_pop(onset_dev_ms) FILTER (WHERE kind = 'expected' AND judgment <> 'verpasst') AS spread,
           avg(response_ms) FILTER (WHERE kind = 'expected') AS mean_response,
           (count(*) FILTER (WHERE hint_shown))::int AS hints
    FROM attempt_notes
    WHERE user_id = ${userId} AND score_id = ${scoreId} AND day >= ${since(w)} AND day <= ${w.today}
      ${w.mode ? sql`AND mode = ${w.mode}` : sql``}
    GROUP BY written_measure`;
  const out = rows.map((r) => {
    const notes = r.notes as number;
    const errors = r.errors as number;
    const extras = r.extras as number;
    return {
      measure: r.measure as number, playedMeasures: (r.played as number[]).map(Number), attempts: r.attempts as number, notes, errors, extras,
      errorRate: notes ? Math.round(((errors + extras) / notes) * 1000) / 1000 : extras > 0 ? 1 : 0,
      meanDevMs: num(r.mean_dev), spreadMs: num(r.spread), meanResponseMs: num(r.mean_response), hints: r.hints as number,
    };
  });
  return out
    .filter((m) => w.includeClean || m.errors + m.extras > 0)
    .sort((a, b) => b.errorRate - a.errorRate || b.errors + b.extras - (a.errors + a.extras) || a.measure - b.measure)
    .slice(0, w.limit ?? 50);
}

export interface HandTiming {
  hand: Hand;
  /** matched notes in play mode */
  notes: number;
  /** mean signed onset deviation in ms: negative = rushing, positive = dragging */
  biasMs: number | null;
  /** standard deviation of the onset deviation in ms */
  spreadMs: number | null;
  /** share of notes judged "gut" or better */
  goodShare: number | null;
}

/** Timing bias and spread per hand from the per-note deviations (play mode). */
export async function timingByHand(sql: Sql, userId: string, w: StatsWindow): Promise<HandTiming[]> {
  const rows = await sql`
    SELECT hand, count(onset_dev_ms)::int AS notes, avg(onset_dev_ms) AS bias, stddev_pop(onset_dev_ms) AS spread,
           (count(*) FILTER (WHERE judgment IN ('perfekt', 'gut')))::float / NULLIF(count(*), 0) AS good
    FROM attempt_notes
    WHERE user_id = ${userId} AND mode = 'play' AND kind = 'expected' AND hand IS NOT NULL AND day >= ${since(w)} AND day <= ${w.today}
      ${w.scoreId ? sql`AND score_id = ${w.scoreId}` : sql``}
    GROUP BY hand ORDER BY hand DESC`;
  return rows.map((r) => ({ hand: r.hand as Hand, notes: r.notes as number, biasMs: num(r.bias), spreadMs: num(r.spread), goodShare: r.good === null ? null : Math.round(Number(r.good) * 1000) / 1000 }));
}

export interface ErrorClassCount {
  errorClass: NoteErrorClass;
  count: number;
  /** share of all classified errors in the window */
  share: number;
}

/**
 * How often each kind of error happened. Wrong keys are counted once (on the expected note they replaced, or as
 * 'extra'/'ghost' when they replaced nothing).
 */
export async function errorClassHistogram(sql: Sql, userId: string, w: StatsWindow): Promise<ErrorClassCount[]> {
  const rows = await sql`
    SELECT error_class, count(*)::int AS n
    FROM attempt_notes
    WHERE user_id = ${userId} AND error_class IS NOT NULL AND day >= ${since(w)} AND day <= ${w.today}
      AND (kind = 'expected' OR error_class IN ('extra', 'ghost'))
      ${w.scoreId ? sql`AND score_id = ${w.scoreId}` : sql``}
      ${w.mode ? sql`AND mode = ${w.mode}` : sql``}
    GROUP BY error_class ORDER BY n DESC, error_class`;
  const total = rows.reduce((s, r) => s + (r.n as number), 0);
  return rows.map((r) => ({ errorClass: r.error_class as NoteErrorClass, count: r.n as number, share: total ? Math.round(((r.n as number) / total) * 1000) / 1000 : 0 }));
}

export interface WrongKeyPair {
  expectedPitch: number;
  playedPitch: number;
  errorClass: NoteErrorClass;
  count: number;
}

/** Which key was struck instead of which note, most frequent first (e.g. f instead of fis). */
export async function wrongKeyPairs(sql: Sql, userId: string, w: StatsWindow & { limit?: number }): Promise<WrongKeyPair[]> {
  const rows = await sql`
    SELECT pitch, p AS played, error_class, count(*)::int AS n
    FROM attempt_notes, unnest(played_pitches) AS p
    WHERE user_id = ${userId} AND kind = 'expected' AND error_class IN ('neighbour', 'octave', 'accidental', 'other') AND day >= ${since(w)} AND day <= ${w.today}
      ${w.scoreId ? sql`AND score_id = ${w.scoreId}` : sql``}
      ${w.mode ? sql`AND mode = ${w.mode}` : sql``}
    GROUP BY pitch, p, error_class ORDER BY n DESC, pitch, p LIMIT ${Math.min(100, w.limit ?? 20)}`;
  return rows.map((r) => ({ expectedPitch: r.pitch as number, playedPitch: r.played as number, errorClass: r.error_class as NoteErrorClass, count: r.n as number }));
}

export interface TempoCleanRate {
  tempoPct: number;
  runs: number;
  cleanRuns: number;
  cleanRate: number;
  /** different days with runs at this tempo */
  days: number;
  /** mean timing spread (both hands) of these runs in ms */
  spreadMs: number | null;
}

/** Clean rate of full play-mode runs per tempo: the basis for "one step back" or "move on". */
export async function tempoCleanRates(sql: Sql, userId: string, scoreId: string, w: Omit<StatsWindow, 'scoreId' | 'mode'>): Promise<TempoCleanRate[]> {
  const rows = await sql`
    SELECT tempo_pct, count(*)::int AS runs, (count(*) FILTER (WHERE clean))::int AS clean_runs, count(DISTINCT day)::int AS days,
           avg((result->>'stdDelta')::float) AS spread
    FROM attempts
    WHERE user_id = ${userId} AND score_id = ${scoreId} AND mode = 'play' AND full_run AND day >= ${since(w)} AND day <= ${w.today}
    GROUP BY tempo_pct ORDER BY tempo_pct`;
  return rows.map((r) => ({
    tempoPct: r.tempo_pct as number, runs: r.runs as number, cleanRuns: r.clean_runs as number, days: r.days as number,
    cleanRate: Math.round(((r.clean_runs as number) / (r.runs as number)) * 1000) / 1000, spreadMs: num(r.spread),
  }));
}

export interface ColdRun {
  day: string;
  attemptId: string;
  tempoPct: number;
  clean: boolean;
  accuracy: number | null;
  timingScore: number | null;
  /** aids that were on: note names */
  noteNames: boolean;
}

/** The first full play-mode run of each day: the honest retention check. */
export async function coldFirstRuns(sql: Sql, userId: string, scoreId: string, w: Omit<StatsWindow, 'scoreId' | 'mode'>): Promise<ColdRun[]> {
  const rows = await sql`
    SELECT DISTINCT ON (day) day, id, tempo_pct, clean, accuracy, timing_score, aids
    FROM attempts
    WHERE user_id = ${userId} AND score_id = ${scoreId} AND mode = 'play' AND full_run AND day >= ${since(w)} AND day <= ${w.today}
    ORDER BY day, created_at, id`;
  return rows.map((r) => ({
    day: r.day as string, attemptId: String(r.id), tempoPct: r.tempo_pct as number, clean: r.clean as boolean, accuracy: r.accuracy as number | null,
    timingScore: r.timing_score as number | null, noteNames: !!(r.aids as { noteNames?: boolean } | null)?.noteNames,
  }));
}

export interface AidUsage {
  attempts: number;
  /** attempts with note names visible */
  withNoteNames: number;
  /** learn-mode runs and the key hints they needed in total */
  learnRuns: number;
  hintsShown: number;
  /** mean share of events that needed a key hint in learn mode */
  hintShare: number | null;
}

/** How much the learner leaned on the aids. */
export async function aidUsage(sql: Sql, userId: string, w: StatsWindow): Promise<AidUsage> {
  const [r] = await sql`
    SELECT count(*)::int AS attempts,
           (count(*) FILTER (WHERE (aids->>'noteNames')::boolean))::int AS with_names,
           (count(*) FILTER (WHERE mode = 'learn'))::int AS learn_runs,
           COALESCE(sum(hints_shown) FILTER (WHERE mode = 'learn'), 0)::int AS hints,
           avg(hints_shown::float / NULLIF((result->>'totalEvents')::float, 0)) FILTER (WHERE mode = 'learn' AND hints_shown IS NOT NULL) AS hint_share
    FROM attempts
    WHERE user_id = ${userId} AND scoring_version >= 2 AND day >= ${since(w)} AND day <= ${w.today}
      ${w.scoreId ? sql`AND score_id = ${w.scoreId}` : sql``}
      ${w.mode ? sql`AND mode = ${w.mode}` : sql``}`;
  return {
    attempts: r.attempts as number, withNoteNames: r.with_names as number, learnRuns: r.learn_runs as number, hintsShown: r.hints as number,
    hintShare: r.hint_share === null ? null : Math.round(Number(r.hint_share) * 1000) / 1000,
  };
}

/** Full play-mode runs per score in the window; input for the plan generator (`PlanInput.recent`). */
export async function recentPerformance(sql: Sql, userId: string, w: Omit<StatsWindow, 'scoreId' | 'mode'>): Promise<Record<string, RecentPerformance>> {
  const rows = await sql`
    SELECT score_id, count(*)::int AS runs, (count(*) FILTER (WHERE clean))::int AS clean_runs, count(DISTINCT day)::int AS days
    FROM attempts
    WHERE user_id = ${userId} AND mode = 'play' AND full_run AND scoring_version >= 2 AND day >= ${since(w)} AND day <= ${w.today}
    GROUP BY score_id`;
  return Object.fromEntries(rows.map((r) => [r.score_id as string, { runs: r.runs as number, cleanRuns: r.clean_runs as number, days: r.days as number }]));
}
