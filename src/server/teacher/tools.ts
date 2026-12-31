// The teacher's tool layer: plain async functions on the practice database.
// agent.ts wraps them as in-process MCP tools; tests call them directly.

import { z } from 'zod';
import { CURRICULUM_SCORES, LESSONS, UNITS, getLesson } from '../../shared/curriculum/index.js';
import { addDays, diffDays, isDay } from '../../shared/dates.js';
import { quote } from '../../shared/format.js';
import { tendencyLimit, type PlayResult } from '../../shared/engine/play.js';
import { DRILL_KINDS, completedLessonIds, drillTitle, gateText, isDrillKind, isDrillUnlocked, nextLockedStage } from '../../shared/gating.js';
import { translator } from '../../shared/i18n/core.js';
import { lessonTitle } from '../../shared/localTitles.js';
import { MILESTONES, MILESTONE_IDS, milestones as milestoneTexts } from '../../shared/milestones.js';
import { noteName } from '../../shared/music.js';
import { ScoreParseError } from '../../shared/parser.js';
import { DRILL_PLAN_KIND, MAX_PLAN_BLOCKS, MIN_BLOCK_MINUTES, planKindLabel, currentLessonId, type DailyPlan, type PlanItem, type PlanRef } from '../../shared/plan.js';
import { LADDER, ladderTempo } from '../../shared/progress.js';
import { measureLabel, measureWord, writtenMeasureNumber } from '../../shared/repeats.js';
import { beatInBar, type Score } from '../../shared/score.js';
import { READING_STAGES, parseReadingCardId, readingStageText } from '../../shared/srs.js';
import { computeStreak } from '../../shared/streak.js';
import { serverText } from '../messages.js';
import * as store from '../store.js';
import { ADAPTIVE_TOOLS } from './adaptive-tools.js';
import { changeMsg, recordChange, shortDate, type NoteState } from './changes.js';
import { WIDGET_TOOLS } from './widget-tools.js';
import { ToolInputError, def, instrumentSummary, languageSummary, learnerLocale, round, scoreTitles, type TeacherTool, type ToolContext } from './toolkit.js';
import { count, field, quoted, toolText } from './tools.i18n.js';

export { ToolInputError, type TeacherTool, type ToolContext } from './toolkit.js';

/** What the teacher reads when the learner has not stated any goals. */
export const NO_GOALS = '(not stated – ask when the occasion arises)';

const getProfile = def({
  name: 'get_profile',
  label: { de: 'Liest dein Profil und die Notizen', en: 'Reading your profile and notes' },
  summarize: (r, lang) => `${toolText(lang, 'profileRead')} · ${toolText(lang, 'notes', { n: count(field(r, 'notes')) })}`,
  description: 'Profile of the learner: name, language and note naming, goals, instrument (number of keys, range, touch sensitivity), settings (daily goal, weekly goal), practice habits of the last four weeks and all teacher notes (long-term memory).',
  shape: {},
  readOnly: true,
  run: async (_args, ctx) => {
    const user = await store.getUser(ctx.sql, ctx.userId);
    const days = await store.getPracticeDays(ctx.sql, ctx.userId);
    const recent = days.filter((d) => diffDays(ctx.today, d.day) < 28 && d.seconds >= 120);
    const notes = await ctx.sql`SELECT id, topic, content, updated_at FROM teacher_notes WHERE user_id = ${ctx.userId} ORDER BY updated_at DESC LIMIT 40`;
    const { lang, naming } = await learnerLocale(ctx);
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const byWeekday: Record<string, number> = {};
    for (const d of recent) {
      const w = weekdays[new Date(d.day + 'T00:00:00Z').getUTCDay()];
      byWeekday[w] = (byWeekday[w] ?? 0) + 1;
    }
    return {
      today: ctx.today,
      name: user.displayName,
      ...languageSummary(lang, naming),
      member_since: user.createdAt.slice(0, 10),
      goals: user.settings.goals || NO_GOALS,
      instrument: instrumentSummary(user.settings),
      settings: {
        daily_goal_minutes: user.settings.dailyMinutes, weekly_goal_days: user.settings.weeklyGoal,
        latency_calibrated: !!user.settings.calibratedAt, challenge_piece: user.settings.bossId,
      },
      habits_28_days: {
        practice_days: recent.length,
        minutes_per_practice_day: recent.length ? round(recent.reduce((s, d) => s + d.seconds, 0) / recent.length / 60, 1) : null,
        practice_days_by_weekday: byWeekday,
        last_practice_day: days.filter((d) => d.seconds >= 120).at(-1)?.day ?? null,
      },
      notes: notes.map((n) => ({ id: Number(n.id), topic: n.topic, content: n.content, updated: new Date(n.updated_at).toISOString().slice(0, 10) })),
    };
  },
});

const getProgressOverview = def({
  name: 'get_progress_overview',
  label: { de: 'Schaut auf deinen Lernstand', en: 'Looking at your progress' },
  summarize: (r, lang) => toolText(lang, 'pieces', { n: count(field(r, 'pieces')) }),
  description: 'Overview of the progress: units/lessons with status, pieces with stars and tempo ladder, weekly streak, total time, milestones, mascot stage.',
  shape: {},
  readOnly: true,
  run: async (_args, ctx) => {
    const { lang } = await learnerLocale(ctx);
    const state = await store.getState(ctx.sql, ctx.userId, ctx.today, lang);
    const titles = await scoreTitles(ctx);
    const done = new Set(Object.entries(state.lessons).filter(([, l]) => l.completedAt).map(([id]) => id));
    const current = currentLessonId([...done]);
    return {
      current_lesson: current ? { id: current, title: lessonTitle(getLesson(current)!, lang), unit: getLesson(current)!.unitId } : null,
      units: UNITS.map((u) => ({
        id: u.id, title: u.title, period: u.period, scaffold: !!u.scaffold,
        lessons_completed: u.lessons.filter((l) => done.has(l.id)).length, lessons_total: u.lessons.length,
      })),
      pieces: Object.entries(state.pieces)
        .sort((a, b) => (b[1].lastPlayed ?? '').localeCompare(a[1].lastPlayed ?? ''))
        .map(([id, p]) => ({
          id, title: titles.get(id) ?? id, stars: p.stars, learn_mode_done: p.learnDone, tempo_ladder_step_percent: ladderTempo(p),
          clean_runs_on_step: p.cleanStreak, best_clean_tempo_percent: p.bestCleanTempo, attempts: p.plays, last_played: p.lastPlayed,
          review_due: p.reviewDue,
        })),
      tempo_ladder_steps_percent: LADDER,
      streak: {
        weekly_goal_days: state.streak.weeklyGoal, this_week: state.streak.thisWeek, weeks_in_a_row: state.streak.weekStreak,
        practice_days_total: state.streak.totalDays, minutes_total: state.streak.totalMinutes, practised_today: state.streak.practisedToday,
      },
      milestones_reached: state.milestones.map((m) => m.id),
      milestones_teacher_only: milestoneTexts(lang).filter((m) => m.teacherOnly && !state.milestones.some((x) => x.id === m.id)).map((m) => ({ id: m.id, title: m.title, what_for: m.description })),
      mascot: { stage: state.mascot.stage, name: state.mascot.name, milestones_to_next_stage: state.mascot.toNext },
    };
  },
});

interface Agg {
  attempts: number;
  learn: number;
  play: number;
  cleanRuns: number;
  tempos: number[];
  deltas: number[];
  early: number;
  late: number;
  wrong: number;
  missed: number;
  notes: number;
  shortReleases: number;
  velStd: number[];
  /** keyed by the written measure number (1-based), so that a repeated measure is one problem spot */
  measures: Map<number, { missed: number; wrong: number; notes: number }>;
  /** per play attempt: the mean deviation up to which timing counts as balanced at that tempo */
  limits: number[];
  noteMiss: Map<string, { count: number; beat: number | null }>;
  hands: Record<string, { notes: number; missed: number; deltas: number[] }>;
  learnWrong: number;
  learnMeasures: Map<number, number>;
  last: string;
  /** play-mode runs of pieces with pedal marks: with the pedal evaluated, and without any pedal heard */
  pedal: { runs: number; unheard: number; spans: number; ok: number; late: number; early: number; missing: number; blurred: number; failedRuns: number };
  fermata: { points: number; held: number; short: number };
}

const getRecentAttempts = def({
  name: 'get_recent_attempts',
  label: { de: 'Schaut sich deine letzten Versuche an', en: 'Looking at your recent attempts' },
  summarize: (r, lang) => { const n = Number(field(r, 'attempts_total') ?? 0); return n ? toolText(lang, 'attempts', { n }) : toolText(lang, 'noAttempts'); },
  description:
    'Attempts of the last days, condensed per piece: count, clean runs, clean rate per tempo, first run of each day (retention), error patterns per bar/note/hand, timing tendency (rushes/drags), chord spread, note length, ' +
    'sustain pedal at the pedal marks (ok/late/too early/missing, held without a mark; only runs in which a pedal was heard count) and fermatas (held/too short), ' +
    'evenness of touch. Plus the history of the last 15 attempts (mode, full/loop, tempo, clean, timing spread, aids) and the plan adherence of the last 7 days. No raw data.',
  shape: {
    score_id: z.string().optional().describe('Only this piece (id from get_curriculum or get_progress_overview)'),
    days: z.number().int().min(1).max(60).optional().describe('Period in days up to today, default 7 (1 = today only)'),
  },
  readOnly: true,
  run: async (args, ctx) => {
    const { lang, naming } = await learnerLocale(ctx);
    const days = args.days ?? 7;
    const since = addDays(ctx.today, -(days - 1));
    const rows = await ctx.sql`
      SELECT score_id, mode, hands, full_run, tempo_pct, bpm, clean, day, result, created_at, aids, hints_shown, chord_spread_ms, from_measure, to_measure, finished, accuracy
      FROM attempts WHERE user_id = ${ctx.userId} AND day >= ${since}
        ${args.score_id ? ctx.sql`AND score_id = ${args.score_id}` : ctx.sql``}
      ORDER BY created_at DESC LIMIT 300`;
    const titles = await scoreTitles(ctx);
    const by = new Map<string, Agg>();
    // measures are stored as played; the teacher talks about the numbers printed in the music
    const scores = new Map<string, Score | null>();
    for (const id of new Set(rows.map((r) => r.score_id as string))) scores.set(id, await store.resolveScore(ctx.sql, ctx.userId, id));
    for (const r of rows) {
      const score = scores.get(r.score_id) ?? null;
      const barNo = (played: number) => (score ? writtenMeasureNumber(score, played) : played + 1);
      let a = by.get(r.score_id);
      if (!a) {
        a = { attempts: 0, learn: 0, play: 0, cleanRuns: 0, tempos: [], deltas: [], early: 0, late: 0, wrong: 0, missed: 0, notes: 0, shortReleases: 0, velStd: [], measures: new Map(), limits: [], noteMiss: new Map(), hands: {}, learnWrong: 0, learnMeasures: new Map(), last: r.day,
          pedal: { runs: 0, unheard: 0, spans: 0, ok: 0, late: 0, early: 0, missing: 0, blurred: 0, failedRuns: 0 }, fermata: { points: 0, held: 0, short: 0 } };
        by.set(r.score_id, a);
      }
      a.attempts++;
      if (r.mode === 'learn') {
        a.learn++;
        const res = r.result as { wrongNotes?: number; wrongByMeasure?: Record<string, number> };
        a.learnWrong += res.wrongNotes ?? 0;
        for (const [m, n] of Object.entries(res.wrongByMeasure ?? {})) a.learnMeasures.set(barNo(Number(m)), (a.learnMeasures.get(barNo(Number(m))) ?? 0) + n);
        continue;
      }
      const res = r.result as PlayResult;
      a.play++;
      if (r.clean && r.full_run) a.cleanRuns++;
      a.tempos.push(r.tempo_pct);
      if (Number(r.bpm) > 0) a.limits.push(tendencyLimit(60_000 / Number(r.bpm)));
      a.early += res.early ?? 0;
      a.late += res.late ?? 0;
      a.wrong += res.wrongNotes ?? 0;
      a.missed += res.counts?.verpasst ?? 0;
      a.notes += res.totalNotes ?? 0;
      a.shortReleases += res.shortReleases ?? 0;
      if (res.pedal && (res.pedal.heard || res.pedal.counts)) {
        const p = a.pedal;
        p.runs++;
        p.spans += res.pedal.total;
        p.ok += res.pedal.ok;
        p.late += res.pedal.late;
        p.early += res.pedal.early;
        p.missing += res.pedal.missing;
        p.blurred += res.pedal.blurred;
        if (res.pedal.failed) p.failedRuns++;
      } else if (res.pedal) a.pedal.unheard++;
      if (res.fermata) {
        a.fermata.points += res.fermata.total;
        a.fermata.held += res.fermata.held;
        a.fermata.short += res.fermata.short;
      }
      if (res.velocityStd !== null && res.velocityStd !== undefined) a.velStd.push(res.velocityStd);
      for (const n of res.notes ?? []) {
        if (n.delta !== undefined) a.deltas.push(n.delta);
        const h = (a.hands[n.hand] ??= { notes: 0, missed: 0, deltas: [] });
        h.notes++;
        if (n.delta !== undefined) h.deltas.push(n.delta);
        if (n.judgment === 'verpasst') {
          h.missed++;
          const key = `bar ${score ? measureLabel(score, n.measure, 'en') : n.measure + 1}, ${n.hand === 'R' ? 'right' : 'left'}, ${noteName(n.pitch, naming, score?.keySig ?? 0, score?.notes[n.idx]?.acc)}`;
          const note = score?.notes[n.idx];
          const miss = a.noteMiss.get(key) ?? { count: 0, beat: score && note ? beatInBar(score, note.start) : null };
          miss.count++;
          a.noteMiss.set(key, miss);
        }
      }
      for (const m of res.measures ?? []) {
        const bar = barNo(m.measure);
        const s = a.measures.get(bar) ?? { missed: 0, wrong: 0, notes: 0 };
        s.missed += m.missed;
        s.wrong += m.wrong;
        s.notes += m.notes;
        a.measures.set(bar, s);
      }
    }
    const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
    // per piece: clean rate per tempo, the first full run of each day (the honest retention check), chord spread
    const fullPlay = (id: string) => rows.filter((r) => r.score_id === id && r.mode === 'play' && r.full_run);
    const perTempo = (id: string) => {
      const m = new Map<number, { runs: number; clean: number }>();
      for (const r of fullPlay(id)) {
        const t = m.get(r.tempo_pct as number) ?? { runs: 0, clean: 0 };
        t.runs++;
        if (r.clean) t.clean++;
        m.set(r.tempo_pct as number, t);
      }
      return [...m.entries()].sort((x, y) => x[0] - y[0]).map(([tempo, t]) => ({ tempo_percent: tempo, runs: t.runs, clean: t.clean }));
    };
    const firstPerDay = (id: string) => {
      const m = new Map<string, (typeof rows)[number]>();
      for (const r of [...fullPlay(id)].reverse()) if (!m.has(r.day as string)) m.set(r.day as string, r);
      return [...m.entries()].slice(-7).map(([day, r]) => ({ day, tempo_percent: r.tempo_pct as number, clean: r.clean as boolean, notes_correct: round(r.accuracy as number | null, 2) }));
    };
    const plans = await ctx.sql`SELECT day, source, items FROM daily_plans WHERE user_id = ${ctx.userId} AND day >= ${addDays(ctx.today, -6)} AND day <= ${ctx.today} ORDER BY day`;
    return {
      period: { from: since, to: ctx.today },
      attempts_total: rows.length,
      hint: rows.length === 0 ? 'Nothing was played in this period.' : undefined,
      plan_adherence_7_days: plans.map((p) => {
        const items = p.items as PlanItem[];
        return { day: p.day as string, by: p.source === 'teacher' ? 'teacher' : 'automatic', done: items.filter((i) => i.done).length, blocks: items.length, open: items.filter((i) => !i.done).map((i) => planKindLabel(i.kind, lang)) };
      }),
      history_last_attempts: rows.slice(0, 15).map((r) => {
        const res = r.result as Partial<PlayResult>;
        const aids = (r.aids ?? {}) as { noteNames?: boolean; keyHighlight?: boolean };
        return {
          time: new Date(r.created_at as string).toISOString().slice(0, 16), piece: titles.get(r.score_id as string) ?? r.score_id, mode: r.mode === 'learn' ? 'learn' : 'play',
          scope: r.full_run ? 'full' : `${measureWord((r.from_measure as number) + 1, (r.to_measure as number) + 1, 'en')} (as played)${r.hands !== 'both' ? `, ${r.hands === 'R' ? 'right' : 'left'}` : ''}`,
          tempo_percent: r.tempo_pct as number, clean: r.clean as boolean, finished: r.finished as boolean,
          ...(r.mode === 'play' ? { timing_spread_ms: round(res.stdDelta ?? null) } : { key_highlights_shown: r.hints_shown as number | null }),
          aids: [aids.noteNames ? 'note names' : '', aids.keyHighlight ? 'key highlighting' : ''].filter(Boolean),
        };
      }),
      pieces: [...by.entries()].map(([id, a]) => {
        const md = mean(a.deltas);
        // the same limit the result page uses (it depends on the tempo), averaged over the attempts
        const limit = mean(a.limits) ?? tendencyLimit(1000);
        return {
          id, title: titles.get(id) ?? id, last_played: a.last, attempts: a.attempts, in_learn_mode: a.learn, in_play_mode: a.play,
          clean_runs: a.cleanRuns,
          clean_rate_per_tempo: perTempo(id),
          first_run_per_day: firstPerDay(id),
          chord_spread_ms: round(mean(rows.filter((r) => r.score_id === id && r.chord_spread_ms !== null).map((r) => Number(r.chord_spread_ms))), 0),
          tempo_percent: a.tempos.length ? { min: Math.min(...a.tempos), max: Math.max(...a.tempos) } : null,
          play_mode: a.play
            ? {
                notes: a.notes, missed: a.missed, wrong_notes: a.wrong, too_early: a.early, too_late: a.late,
                timing_mean_ms: round(md, 1),
                timing_tendency: md === null ? null : md > limit ? 'drags' : md < -limit ? 'rushes' : 'balanced',
                timing_limit_ms: round(limit, 1),
                notes_held_too_short: a.shortReleases,
                ...(a.pedal.runs || a.pedal.unheard
                  ? {
                      pedal: {
                        runs_with_pedal: a.pedal.runs, runs_without_pedal_heard: a.pedal.unheard, marks: a.pedal.spans, ok: a.pedal.ok, late: a.pedal.late,
                        too_early: a.pedal.early, missing: a.pedal.missing, held_without_mark: a.pedal.blurred, runs_not_clean_only_by_pedal: a.pedal.failedRuns,
                      },
                    }
                  : {}),
                ...(a.fermata.points ? { fermatas: { total: a.fermata.points, held: a.fermata.held, too_short: a.fermata.short } } : {}),
                touch_spread_velocity: round(mean(a.velStd), 1),
                hands: Object.fromEntries(Object.entries(a.hands).map(([h, v]) => [h === 'R' ? 'right' : 'left', { notes: v.notes, missed: v.missed, timing_mean_ms: round(mean(v.deltas), 1) }])),
                problem_bars: [...a.measures.entries()].filter(([, s]) => s.missed + s.wrong > 0).sort((x, y) => y[1].missed + y[1].wrong - (x[1].missed + x[1].wrong)).slice(0, 5)
                  .map(([m, s]) => ({ bar: m, missed: s.missed, wrong: s.wrong })),
                often_missed_notes: [...a.noteMiss.entries()].sort((x, y) => y[1].count - x[1].count).slice(0, 6).map(([spot, m]) => ({ spot, ...(m.beat === null ? {} : { beat: m.beat }), count: m.count })),
              }
            : null,
          learn_mode: a.learn
            ? { wrong_keys: a.learnWrong, problem_bars: [...a.learnMeasures.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([m, n]) => ({ bar: m, wrong_keys: n })) }
            : null,
        };
      }),
    };
  },
});

const getReadingStats = def({
  name: 'get_reading_stats',
  label: { de: 'Prüft den Notenlese-Trainer', en: 'Checking the note-reading trainer' },
  summarize: (r, lang) => toolText(lang, 'readingStage', { stage: Number(field(r, 'stage', 'number') ?? 1), of: Number(field(r, 'stage', 'of') ?? 1), cards: Number(field(r, 'cards_seen') ?? 0) }),
  description: 'All trainers: note reading (spaced repetition: stage, due cards, weak notes with confusions, response times, trend), rhythm (level, timing per note value, weak patterns), intervals/chords and ear training per task type, sight-reading lines of the last four weeks.',
  shape: {},
  readOnly: true,
  run: async (_args, ctx) => {
    const { lang, naming } = await learnerLocale(ctx);
    const state = await store.getState(ctx.sql, ctx.userId, ctx.today, lang);
    const stats = await store.getStatistics(ctx.sql, ctx.userId, ctx.today, lang);
    const cards = await store.getCards(ctx.sql, ctx.userId);
    const name = (id: string) => {
      const c = parseReadingCardId(id);
      return c ? `${noteName(c.pitch, naming, 0, c.acc)} in the ${c.clef} clef` : id;
    };
    const rhythm = await ctx.sql`SELECT day, total, correct, detail FROM drill_sessions WHERE user_id = ${ctx.userId} AND kind = 'rhythmus' ORDER BY created_at DESC LIMIT 5`;
    const insights = await store.getTrainerInsights(ctx.sql, ctx.userId, { sinceDay: addDays(ctx.today, -27), limit: 8 });
    const groups = (xs: typeof insights.intervals) => xs.map((g) => ({ task: g.group, seen: g.seen, accuracy: g.accuracy, response_time_ms: g.medianRtMs }));
    return {
      stage: { number: state.reading.stage + 1, of: READING_STAGES.length, title: readingStageText(state.reading.stage, lang).title },
      cards_seen: cards.size,
      cards_due: state.reading.due,
      best_streak_correct: state.stats.readingBestStreak,
      weak_notes: stats.reading.weak.filter((w) => w.accuracy < 0.9 || (w.avgRtMs ?? 0) > 3000).map((w) => ({
        note: name(w.cardId), accuracy: round(w.accuracy, 2), response_time_ms: w.avgRtMs, seen: w.seen,
        confused_with: Object.entries(cards.get(w.cardId)?.confusions ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p, n]) => `${noteName(Number(p), naming)} (${n}×)`),
      })),
      last_sessions: stats.reading.sessions.slice(-8).map((s) => ({ day: s.day, cards: s.total, accuracy: round(s.accuracy, 2), response_time_ms: s.avgRtMs })),
      response_time_last_7_days_ms: stats.reading.recentRtMs,
      response_time_4_weeks_ago_ms: stats.reading.earlierRtMs,
      rhythm_trainer: {
        level: state.stats.rhythmLevel + 1, last_sessions: rhythm.map((r) => ({ day: r.day, patterns: r.total, clean: r.correct })),
        timing_mean_ms: insights.rhythm.meanDeltaMs,
        per_level: insights.rhythm.levels.map((l) => ({ level: l.level + 1, patterns: l.runs, clean: l.clean, clean_first_try: l.firstTryClean, deviation_ms: l.meanAbsDeltaMs })),
        per_note_value_in_quarter_notes: insights.rhythm.noteValues.map((v) => ({ duration: v.dur, notes: v.onsets, missed: v.missed, timing_mean_ms: v.meanDeltaMs })),
      },
      intervals_and_chords: groups(insights.intervals),
      ear_training: groups(insights.ear),
      sight_reading: {
        lines: insights.sightread.lines.slice(0, 8).map((l) => ({ day: l.day, hands: l.hands, clean: l.clean, notes_correct: round(l.accuracy, 2), wrong_notes: l.wrongNotes })),
        often_missed_notes: insights.sightread.notes.filter((x) => x.missed > 0).slice(0, 5).map((x) => ({ note: noteName(x.pitch, naming), hand: x.hand === 'R' ? 'right' : 'left', missed: x.missed, of: x.onsets })),
      },
    };
  },
});

const getCurriculum = def({
  name: 'get_curriculum',
  label: { de: 'Blättert im Lehrplan', en: 'Leafing through the curriculum' },
  summarize: (r, lang) => toolText(lang, 'units', { n: count(field(r, 'units')) }),
  description: 'Curriculum with ids: units, lessons (strand, learning goals) and their exercises/pieces, plus the learner’s own pieces and those written by the teacher. With unit_id only one unit in detail.',
  shape: { unit_id: z.string().optional().describe('e.g. "u3"; without it a compact overview of all units') },
  readOnly: true,
  run: async (args, ctx) => {
    const units = args.unit_id ? UNITS.filter((u) => u.id === args.unit_id) : UNITS;
    if (args.unit_id && !units.length) throw new ToolInputError(`Unknown unit "${args.unit_id}". Valid: ${UNITS.map((u) => u.id).join(', ')}`);
    const { lang } = await learnerLocale(ctx);
    const titles = await scoreTitles(ctx);
    const custom = await store.listCustomScores(ctx.sql, ctx.userId);
    const done = completedLessonIds(await store.getLessons(ctx.sql, ctx.userId));
    return {
      strands: ['lesen', 'rhythmus', 'technik', 'begleiten', 'theorie'],
      // a trainer opens with the lesson that explains its first stage
      drills: DRILL_KINDS.map((k) => ({ id: k, title: drillTitle(k, lang), unlocked: isDrillUnlocked(k, done) })),
      units: units.map((u) => ({
        id: u.id, title: u.title, period: u.period, scaffold: !!u.scaffold, content: u.summary,
        lessons: u.lessons.map((l) => ({
          id: l.id, title: lessonTitle(l, lang), strand: l.strand, ...(args.unit_id ? { learning_goals: l.goals } : {}),
          exercises: l.scores.map((s) => {
            const c = CURRICULUM_SCORES.get(s)!;
            return { id: s, title: titles.get(s) ?? c.score.title, kind: c.kind, ...(args.unit_id ? { target_tempo_bpm: c.score.tempo, time_signature: c.score.timeSig.join('/') } : {}) };
          }),
        })),
      })),
      own_pieces: custom.map((c) => ({ id: c.id, title: c.title, by: c.origin === 'teacher' ? 'teacher' : 'learner', note: c.note })),
    };
  },
});

const planItemShape = z.object({
  kind: z.enum(['warmup', 'reading', 'rhythm', 'intervals', 'sightread', 'ear', 'piece', 'review', 'new', 'boss', 'extra'])
    .describe('Kind of block. For a drill the kind follows from the drill (noten → reading, rhythmus → rhythm, intervalle → intervals, blattspiel → sightread, gehoer → ear).'),
  ref_type: z.enum(['score', 'drill', 'lesson']),
  ref_id: z.string().describe('Id from get_curriculum: piece id, lesson id or drill (noten, rhythmus, intervalle, blattspiel, gehoer)'),
  minutes: z.number().int().min(1).max(30),
  instruction: z.string().min(5).max(400).describe('Concrete instruction for this block, 1–2 sentences, in the learner’s language'),
  tempo_pct: z.number().int().min(40).max(150).optional().describe('Tempo in percent of the target tempo (pieces only)'),
  locked_reason: z.string().min(10).max(300).optional()
    .describe('Only for a drill that is still locked (its lesson is missing): the explicit reason why it should be in the plan anyway, in the learner’s language. It is shown to the learner on the block.'),
});

const setDailyPlan = def({
  name: 'set_daily_plan',
  label: { de: 'Stellt deinen Tagesplan zusammen', en: 'Putting your daily plan together' },
  summarize: (r, lang) => toolText(lang, 'plan', { blocks: count(field(r, 'blocks')), minutes: Number(field(r, 'minutes_total') ?? 0) }),
  description:
    `Sets a fixed daily plan (replaces an existing one; directives such as set_focus then no longer affect that day). At most ${MAX_PLAN_BLOCKS} blocks, none below ${MIN_BLOCK_MINUTES} minutes, together about the daily goal; ` +
    'usual are one drill, the current piece, one review and at most one block of new material. Only ids from the curriculum. Locked drills (get_curriculum: unlocked = false) are rejected unless locked_reason is given.',
  shape: {
    day: z.string().describe('"today", "tomorrow" or a date YYYY-MM-DD'),
    message: z.string().min(5).max(500).describe('One or two sentences to the learner, in their language: focus and reason'),
    items: z.array(planItemShape).min(1).max(MAX_PLAN_BLOCKS),
  },
  readOnly: false,
  run: async (args, ctx) => {
    const day = args.day === 'today' ? ctx.today : args.day === 'tomorrow' ? addDays(ctx.today, 1) : args.day;
    if (!isDay(day) || diffDays(day, ctx.today) < 0 || diffDays(day, ctx.today) > 7) throw new ToolInputError('day must be "today", "tomorrow" or a date within the next 7 days.');
    const { lang } = await learnerLocale(ctx);
    const titles = await scoreTitles(ctx);
    const user = await store.getUser(ctx.sql, ctx.userId);
    const done = completedLessonIds(await store.getLessons(ctx.sql, ctx.userId));
    const items: PlanItem[] = args.items.map((it, i) => {
      let ref: PlanRef;
      let title: string;
      let kind: PlanItem['kind'] = it.kind;
      let reason: string | undefined;
      if (it.ref_type === 'score') {
        if (!titles.has(it.ref_id)) throw new ToolInputError(`Unknown piece "${it.ref_id}". Ids are listed in get_curriculum.`);
        ref = { type: 'score', id: it.ref_id };
        title = titles.get(it.ref_id)!;
      } else if (it.ref_type === 'lesson') {
        const l = getLesson(it.ref_id);
        if (!l) throw new ToolInputError(`Unknown lesson "${it.ref_id}". Ids are listed in get_curriculum.`);
        ref = { type: 'lesson', id: l.id };
        title = lessonTitle(l, lang);
      } else {
        if (!isDrillKind(it.ref_id)) throw new ToolInputError(`Unknown drill "${it.ref_id}". Valid: ${DRILL_KINDS.join(', ')}.`);
        if (!isDrillUnlocked(it.ref_id, done)) {
          const gate = nextLockedStage(it.ref_id, done);
          if (!it.locked_reason) {
            throw new ToolInputError(`The drill "${it.ref_id}" is still locked${gate ? ` (${gateText(gate, 'en')})` : ''}. Plan the lesson or an unlocked drill instead – or state explicitly with locked_reason why it makes sense anyway.`);
          }
          reason = serverText(lang, 'lockedDrillPlanned', { reason: it.locked_reason });
        }
        ref = { type: 'drill', id: it.ref_id };
        title = drillTitle(it.ref_id, lang);
        // one naming: the block kind of a drill always follows from the drill
        kind = DRILL_PLAN_KIND[it.ref_id];
      }
      return { id: `${kind}-${i + 1}`, kind, title, minutes: it.minutes, instruction: it.instruction, ref, ...(it.tempo_pct ? { tempoPct: it.tempo_pct } : {}), ...(reason ? { reason } : {}), done: false };
    });
    const plan: DailyPlan = { day, source: 'teacher', message: args.message, items };
    const before = await store.getPlan(ctx.sql, ctx.userId, day);
    await store.savePlan(ctx.sql, ctx.userId, plan);
    const t = translator(changeMsg, lang);
    await recordChange(ctx, {
      tool: 'set_daily_plan', kind: 'plan', target: day, before, after: plan, undoable: true,
      summary: t('plan', { day: day === ctx.today ? t('today') : day === addDays(ctx.today, 1) ? t('tomorrow') : shortDate(lang, day), blocks: items.map((i) => i.title).join(', ') }),
    });
    const total = items.reduce((s, i) => s + i.minutes, 0);
    const goal = user.settings.dailyMinutes;
    return {
      saved: true, day, minutes_total: total, daily_goal_minutes: goal,
      ...(Math.abs(total - goal) > 5 ? { hint: `The plan has ${total} minutes, the daily goal is ${goal}. Please adjust it or give the reason in the message.` } : {}),
      ...(items.some((i) => i.minutes < MIN_BLOCK_MINUTES) ? { hint_blocks: `Blocks below ${MIN_BLOCK_MINUTES} minutes are rarely worth it – better fewer but longer blocks.` } : {}),
      blocks: items.map((i) => `${planKindLabel(i.kind, lang)}: ${i.title} (${i.minutes} min)`),
    };
  },
});

const addTeacherNote = def({
  name: 'add_teacher_note',
  label: { de: 'Macht sich eine Notiz', en: 'Making a note' },
  summarize: (_r, lang) => toolText(lang, 'noteSaved'),
  description: 'Stores a new note in the teacher’s long-term memory (e.g. an observation, an agreement, a goal, physical hints). Short and concrete; rather update existing notes than duplicate them.',
  shape: { topic: z.string().min(2).max(80).describe('Keyword, e.g. "Timing left hand"'), content: z.string().min(5).max(1500) },
  readOnly: false,
  run: async (args, ctx) => {
    const [{ n }] = await ctx.sql`SELECT count(*)::int AS n FROM teacher_notes WHERE user_id = ${ctx.userId}`;
    if (n >= 200) throw new ToolInputError('Too many notes (200). Please merge existing notes with update_teacher_note.');
    const [row] = await ctx.sql`INSERT INTO teacher_notes (user_id, topic, content) VALUES (${ctx.userId}, ${args.topic}, ${args.content}) RETURNING id`;
    const after: NoteState = { topic: args.topic, content: args.content };
    const { lang } = await learnerLocale(ctx);
    await recordChange(ctx, { tool: 'add_teacher_note', kind: 'note_add', target: String(row.id), before: null, after, undoable: true, summary: translator(changeMsg, lang)('noteAdd', { topic: args.topic }) });
    return { saved: true, id: Number(row.id) };
  },
});

const updateTeacherNote = def({
  name: 'update_teacher_note',
  label: { de: 'Aktualisiert eine Notiz', en: 'Updating a note' },
  summarize: (_r, lang) => toolText(lang, 'noteUpdated'),
  description: 'Replaces the content (and optionally the topic) of an existing teacher note. Ids are listed in get_profile.',
  shape: { id: z.number().int(), content: z.string().min(5).max(1500), topic: z.string().min(2).max(80).optional() },
  readOnly: false,
  run: async (args, ctx) => {
    const [old] = await ctx.sql`SELECT topic, content FROM teacher_notes WHERE user_id = ${ctx.userId} AND id = ${args.id}`;
    const rows = old ? await ctx.sql`
      UPDATE teacher_notes SET content = ${args.content}, topic = COALESCE(${args.topic ?? null}, topic), updated_at = now()
      WHERE user_id = ${ctx.userId} AND id = ${args.id} RETURNING topic, content` : [];
    if (!rows.length) throw new ToolInputError(`No note with the id ${args.id}. Ids are listed in get_profile.`);
    const before: NoteState = { topic: old.topic as string, content: old.content as string };
    const after: NoteState = { topic: rows[0].topic as string, content: rows[0].content as string };
    const { lang } = await learnerLocale(ctx);
    await recordChange(ctx, { tool: 'update_teacher_note', kind: 'note_update', target: String(args.id), before, after, undoable: true, summary: translator(changeMsg, lang)('noteUpdate', { topic: after.topic }) });
    return { updated: true, id: args.id };
  },
});

const awardMilestone = def({
  name: 'award_milestone',
  label: { de: 'Vergibt einen Meilenstein', en: 'Awarding a milestone' },
  summarize: (r, lang) => toolText(lang, field(r, 'awarded') ? 'milestoneAwarded' : 'milestoneHad'),
  description: `Awards a milestone from the fixed list. Award only with a basis – the app awards most of them automatically; meant for the teacher are: ${milestoneTexts('en').filter((m) => m.teacherOnly).map((m) => `${m.id} (${m.title})`).join(', ')}.`,
  shape: { id: z.enum(MILESTONE_IDS as [string, ...string[]]), reason: z.string().max(300).optional().describe('Short reason') },
  readOnly: false,
  run: async (args, ctx) => {
    const r = await store.awardMilestone(ctx.sql, ctx.userId, args.id, 'teacher', args.reason);
    if (r.awarded) {
      const { lang } = await learnerLocale(ctx);
      const title = milestoneTexts(lang).find((m) => m.id === args.id)?.title ?? args.id;
      // not undoable: the learner has been congratulated already
      await recordChange(ctx, { tool: 'award_milestone', kind: 'milestone', target: args.id, before: null, after: { id: args.id }, undoable: false, summary: translator(changeMsg, lang)('milestone', { title }) });
    }
    return r.awarded ? { awarded: true, id: args.id } : { awarded: false, hint: 'This milestone had already been reached.' };
  },
});

const assignExercise = def({
  name: 'assign_exercise',
  label: { de: 'Schreibt dir eine Übung', en: 'Writing an exercise for you' },
  summarize: (r, lang) => toolText(lang, 'exerciseSaved', { title: quoted(field(r, 'title'), lang) }),
  description:
    'Creates a targeted exercise in the text format and stores it for the learner (it appears among their pieces; the returned id can be used in set_daily_plan). ' +
    'Format: voices "R:" (right hand) and "L:" (left hand). The text format always uses German note names, whatever the learner’s language: c d e f g a h (h = B natural), b = B flat, fis/cis (sharps), es/as (flats); ' +
    'octaves: c = the C below middle C, c\' = middle C, c\'\' one octave higher, c, one lower; ' +
    'duration after the note: 1 2 4 8 16 (whole … sixteenth), dotted with ".", without it the previous duration applies; rest r; chord <c e g>2; fingering -1 to -5; bar line |. ' +
    'Optional header lines (keywords are German): "takt: 3/4" (time signature), "tonart: G" (key), "auftakt: 1" (pickup in quarter notes). Example: "R: c\'4-1 d\' e\' f\' | g\'2 g\'2 |\\nL: c1-5 | g,1 |". Every bar must be complete. ' +
    'Title and note are read by the learner: write them in the learner’s language.',
  shape: {
    title: z.string().min(3).max(100),
    source: z.string().min(5).max(6000).describe('The exercise in the text format'),
    note: z.string().max(400).optional().describe('What the exercise is for / what to pay attention to, in the learner’s language'),
    tempo: z.number().int().min(40).max(160).optional().describe('Target tempo in quarter notes per minute'),
  },
  readOnly: false,
  run: async (args, ctx) => {
    try {
      const { lang } = await learnerLocale(ctx);
      const created = await store.createCustomScore(ctx.sql, ctx.userId, { title: args.title, source: args.source, origin: 'teacher', note: args.note, tempo: args.tempo, lang });
      await recordChange(ctx, {
        tool: 'assign_exercise', kind: 'exercise', target: created.id, before: null, after: { id: created.id, title: created.title }, undoable: true,
        summary: translator(changeMsg, lang)('exercise', { title: quote(created.title, lang) }),
      });
      return { saved: true, id: created.id, title: created.title, notes: created.score.notes.length };
    } catch (err) {
      if (err instanceof ScoreParseError) throw new ToolInputError(`The exercise is not valid: ${err.localized('en')} Please correct it and send it again.`);
      throw err;
    }
  },
});

export const TEACHER_TOOLS = [
  getProfile, getProgressOverview, getRecentAttempts, getReadingStats, getCurriculum, setDailyPlan, addTeacherNote, updateTeacherNote, awardMilestone, assignExercise,
  ...ADAPTIVE_TOOLS, ...WIDGET_TOOLS,
] as const;

export type TeacherToolName = (typeof TEACHER_TOOLS)[number]['name'];

/** Validate arguments with the tool's schema and run it. */
export async function callTeacherTool(name: string, args: unknown, ctx: ToolContext): Promise<unknown> {
  const t = TEACHER_TOOLS.find((x) => x.name === name) as TeacherTool | undefined;
  if (!t) throw new ToolInputError(`Unknown tool "${name}".`);
  const parsed = z.object(t.shape).safeParse(args ?? {});
  if (!parsed.success) throw new ToolInputError(`Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return t.run(parsed.data, ctx);
}

export { LESSONS };
