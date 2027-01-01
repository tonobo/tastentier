// Teacher tools of the adaptive layer: reading the learner model, steering the plan with directives
// (bounded, expiring, revocable by the learner) and writing feedback for the start page.

import { z } from 'zod';
import { capitalize, quote } from '../../shared/format.js';
import { DRILL_KINDS, completedLessonIds, drillTitle, gateText, isDrillUnlocked, nextLockedStage } from '../../shared/gating.js';
import { translator, type Lang } from '../../shared/i18n/core.js';
import { skillGroupLabel, type LearnerProfile, type Tip } from '../../shared/learner/index.js';
import { stageTitle } from '../../shared/localTitles.js';
import { noteName, type NoteNaming } from '../../shared/music.js';
import { measureWord, playedMeasuresOf } from '../../shared/repeats.js';
import { RHYTHM_LEVELS } from '../../shared/rhythm.js';
import { measureCount, type HandSel, type Score } from '../../shared/score.js';
import { sightreadParamsFor } from '../../shared/sightread.js';
import { ensureProfile, refreshUntouchedPlan } from '../adaptive.js';
import type { Sql } from '../db.js';
import * as store from '../store.js';
import {
  DEFAULT_DIRECTIVE_DAYS, DirectiveLimitError, MAX_DIRECTIVE_DAYS, MAX_TEACHER_DIRECTIVES, createDirective, listDirectives, revokeDirective,
  type Directive, type DirectiveKind, type DirectivePayload,
} from './directives.js';
import { changeMsg, recordChange, shortDate, type DirectiveChange, type RevokeChange } from './changes.js';
import { feedbackOfJob, insertFeedback, listFeedback } from './feedback.js';
import { ToolInputError, def, instrumentSummary, languageSummary, learnerLocale, scoreTitles, type ToolContext } from './toolkit.js';
import { count, directiveSummary, field, toolText } from './tools.i18n.js';

const pctOf = (x: number | null) => (x === null ? null : Math.round(x * 100));
const HAND_NAME = { L: 'left', R: 'right', both: 'both' } as const;
const NATURE_NAME = { wrong: 'wrong keys', missed: 'left-out notes', early: 'too early', late: 'too late', mixed: 'mixed' } as const;
const KIND_NAME: Record<DirectiveKind, string> = { focus: 'focus', pace: 'pace on the learning path', tempo: 'tempo target', learnOnly: 'learn mode only', drill: 'extra drill', pauseNew: 'pause for new material' };
const TENDENCY_NAME = { eilt: 'rushes', schleppt: 'drags', ausgeglichen: 'balanced' } as const;

export function directiveForTeacher(d: Directive, titles: Map<string, string>) {
  const p = d.payload;
  return {
    id: Number(d.id), kind: KIND_NAME[d.kind], by: d.source === 'teacher' ? 'teacher' : 'automatic rule', reason: d.reason, valid_until: d.expiresOn,
    ...(p.scoreId ? { piece: titles.get(p.scoreId) ?? p.scoreId, piece_id: p.scoreId } : {}),
    ...(p.measureLabel ? { spot: p.measureLabel } : p.measures ? { spot_played_bars: [p.measures[0] + 1, p.measures[1] + 1] } : {}),
    ...(p.hands ? { hand: HAND_NAME[p.hands] } : {}), ...(p.pace ? { pace: p.pace } : {}),
    ...(p.tempoPct ? { tempo_percent: p.tempoPct } : {}), ...(p.drill ? { drill: p.drill } : {}),
  };
}

/**
 * The learner model as the teacher reads it: compact, English keys, numbers ready to quote. Labels, evidence and
 * reasons are in the language of the profile (the learner's); notes are named in `naming`.
 */
export function profileForTeacher(profile: LearnerProfile, naming: NoteNaming = profile.lang === 'en' ? 'en' : 'de') {
  const b = profile.behaviour;
  const lang: Lang = profile.lang ?? 'de';
  const hand = (h: LearnerProfile['weakSpots']['hands']['R']) => ({ tendency: h.tendency === null ? null : TENDENCY_NAME[h.tendency], mean_ms: h.biasMs, spread_ms: h.spreadMs });
  return {
    as_of: profile.day,
    hint: 'Values in percent (100 = secure). trend_points: change of the last 14 days against the 14 days before; confidence: how much data stands behind it (0–1). Without data the value is missing.',
    skills: profile.skills.filter((s) => s.score !== null).map((s) => ({
      area: skillGroupLabel(s.group, lang), skill: s.label, value_percent: pctOf(s.score), trend_points: s.trend === null ? null : Math.round(s.trend * 100), confidence: s.confidence, evidence: s.detail,
    })),
    no_data_yet: profile.skills.filter((s) => s.score === null).map((s) => s.label),
    problem_spots: profile.weakSpots.measures.map((m) => ({
      piece: m.title, piece_id: m.scoreId, spot: m.label, bars: [m.fromMeasure + 1, m.toMeasure + 1], hand: HAND_NAME[m.hand], errors: m.errors, notes: m.notes,
      error_rate_percent: pctOf(m.errorRate), days_with_errors: m.days, last_day: m.lastDay, nature: NATURE_NAME[m.nature],
    })),
    confused_notes_in_pieces: profile.weakSpots.notePairs.map((p) => ({ written: noteName(p.expected, naming), played: noteName(p.played, naming), count: p.count, class: p.cls })),
    weak_notes_in_reading_trainer: profile.weakSpots.readingNotes.map((r) => ({
      note: `${noteName(r.pitch, naming)} in the ${r.clef} clef`, midi: r.pitch, accuracy_percent: pctOf(r.accuracy), seen: r.seen,
      confused_with: r.confusedWith === null ? null : noteName(r.confusedWith, naming),
    })),
    weak_tasks_intervals_ear: profile.weakSpots.groups.map((g) => ({ trainer: g.kind, task: g.group, accuracy_percent: pctOf(g.accuracy), seen: g.seen })),
    error_classes_in_pieces: profile.weakSpots.errorTendencies.slice(0, 5).map((e) => ({ class: e.label, count: e.count, share_percent: pctOf(e.share) })),
    timing_per_hand: { right: hand(profile.weakSpots.hands.R), left: hand(profile.weakSpots.hands.L) },
    rhythm_pattern_families: profile.rhythmFamilies.map((f) => ({ level: f.level + 1, id: f.id, title: f.title, patterns: f.runs, clean: f.clean })),
    practice_behaviour: {
      practice_days_28_days: b.practiceDays28, days_per_week: b.daysPerWeek, minutes_per_practice_day: b.sessionMinutes, usual_hour_of_day: b.usualHour,
      last_practice_day: b.lastPracticeDay, days_since_last_practice: b.daysSince, longest_break_days: b.longestBreakDays,
      plan_adherence_percent: pctOf(b.planAdherence), often_skipped: b.skippedKinds.map((k) => `${k.kind} (${k.skipped} of ${k.planned})`),
    },
    pace: {
      lessons_per_week: profile.pace.lessonsPerWeek, clean_rate_percent: pctOf(profile.pace.cleanRate), runs_14_days: profile.pace.runs,
      insecure_pieces: profile.pace.insecurePieces, recommendation: profile.pace.recommendation, reason: profile.pace.reason,
    },
    pieces: profile.pieces.slice(0, 10).map((p) => ({
      id: p.scoreId, title: p.title, ladder_percent: p.tempoPct, stars: p.stars, runs_14_days: p.runs, clean_runs: p.cleanRuns, weak_days: p.weakDays, last_played: p.lastPlayed, insecure: p.insecure,
    })),
  };
}

/** Profile, directives and recent feedback in one object – what a background job puts into its prompt. */
export async function teacherBriefing(sql: Sql, userId: string, day: string, locale: Pick<ToolContext, 'lang' | 'naming'> = {}) {
  const ctx: ToolContext = { sql, userId, today: day, ...locale };
  const { lang, naming } = await learnerLocale(ctx);
  const [profile, titles, directives, feedback, lessons, user] = await Promise.all([
    ensureProfile(sql, userId, day, lang), scoreTitles(ctx), listDirectives(sql, userId, day), listFeedback(sql, userId, 4), store.getLessons(sql, userId), store.getUser(sql, userId),
  ]);
  const done = completedLessonIds(lessons);
  const range = sightreadParamsFor(done, 0, 1);
  return {
    learner: { name: user.displayName || null, ...languageSummary(lang, naming), goals: user.settings.goals || '(not stated – ask when the occasion arises)' },
    instrument: instrumentSummary(user.settings),
    profile: profileForTeacher(profile, naming),
    range: range
      ? { right: `${noteName(range.range.R[0], naming)}–${noteName(range.range.R[1], naming)}`, left: done.has('u3-c-lage-links') ? `${noteName(range.range.L[0], naming)}–${noteName(range.range.L[1], naming)}` : 'not introduced yet' }
      : 'no reading lesson completed yet',
    daily_goal_minutes: user.settings.dailyMinutes,
    drills_unlocked: DRILL_KINDS.filter((k) => isDrillUnlocked(k, done)),
    active_directives: directives.map((d) => directiveForTeacher(d, titles)),
    recent_feedback: feedback.map((f) => ({ day: f.day, kind: f.kind, by: f.source === 'teacher' ? 'teacher' : 'automatic', title: f.title, tips: f.tips.map((t) => t.text), question: f.question, read: !!f.seenAt })),
  };
}

const getLearnerProfile = def({
  name: 'get_learner_profile',
  label: { de: 'Liest dein Lernprofil', en: 'Reading your learner profile' },
  summarize: (r, lang) => { const n = count(field(r, 'profile', 'problem_spots')); return n ? toolText(lang, 'spots', { n }) : toolText(lang, 'noSpots'); },
  description:
    'The learner profile from all data recorded in the last 28 days: ability per skill (reading treble/bass, accidentals, ledger lines, rhythm, timing per hand, both hands, touch, tempo, ear, sight-reading, retention) with trend, ' +
    'problem spots (piece, bar, hand, kind of error), confused notes, practice behaviour, pace, plus the learner’s language, the active directives and your recent feedback. First choice for every review – usually this one tool is enough.',
  shape: {},
  readOnly: true,
  run: async (_args, ctx) => teacherBriefing(ctx.sql, ctx.userId, ctx.today, ctx),
});

const reasonShape = z.string().min(10).max(300).describe('Reason in one sentence, addressed directly to the learner in their language, with the number from the data. It is shown on the plan block under "Why?".');
const daysShape = z.number().int().min(1).max(MAX_DIRECTIVE_DAYS).optional();
const handShape = z.enum(['left', 'right', 'both']);
const HAND_SEL: Record<z.infer<typeof handShape>, HandSel> = { left: 'L', right: 'R', both: 'both' };

async function requireScore(ctx: ToolContext, scoreId: string): Promise<Score> {
  const score = await store.resolveScore(ctx.sql, ctx.userId, scoreId);
  if (!score) throw new ToolInputError(`Unknown piece "${scoreId}". Ids are listed in get_learner_profile (pieces) and get_curriculum.`);
  return score;
}

/** Written measure numbers (1-based) → played measures to loop (0-based). */
function playedRange(score: Score, from: number, to: number): [number, number] {
  const written = score.repeats ? Math.max(...score.repeats.order) + 1 : measureCount(score);
  if (from < 1 || to < from || to > written) throw new ToolInputError(`Invalid bars ${from}–${to}: "${score.title}" has the bars 1 to ${written}.`);
  if (to - from > 7) throw new ToolInputError('A focus covers at most 8 bars – pick the narrowest spot.');
  const pf = playedMeasuresOf(score, from - 1)[0];
  const pt = playedMeasuresOf(score, to - 1).find((p) => p >= pf) ?? pf;
  return [pf, pt];
}

type ChangeT = ReturnType<typeof translator<typeof changeMsg.de>>;

/** Store a directive, record the change (undo lifts it again and brings back what it replaced) and rebuild an untouched plan. */
async function store_(ctx: ToolContext, tool: string, kind: DirectiveKind, payload: DirectivePayload, reason: string, days: number | undefined, summary: (t: ChangeT, until: string) => Promise<string> | string) {
  try {
    const { lang } = await learnerLocale(ctx);
    const prev = (await ctx.sql`SELECT id FROM teacher_directives WHERE user_id = ${ctx.userId} AND source = 'teacher' AND status = 'active'`).map((r) => String(r.id));
    const d = await createDirective(ctx.sql, ctx.userId, ctx.today, { kind, payload, reason, source: 'teacher', days });
    const replaced = prev.length
      ? (await ctx.sql`SELECT id FROM teacher_directives WHERE user_id = ${ctx.userId} AND id IN ${ctx.sql(prev)} AND status = 'replaced'`).map((r) => String(r.id))
      : [];
    const today = await refreshUntouchedPlan(ctx.sql, ctx.userId, ctx.today, lang);
    const after: DirectiveChange = { directiveId: d.id, replaced };
    await recordChange(ctx, {
      tool, kind: 'directive', target: d.id, summary: await summary(translator(changeMsg, lang), shortDate(lang, d.expiresOn)), before: { replaced }, after, undoable: true,
    });
    return {
      saved: true, id: Number(d.id), valid_until: d.expiresOn,
      effect: today ? 'Today’s plan was rebuilt with it.' : 'Takes effect from the next automatically created plan (today’s has already been started or was set by the teacher).',
    };
  } catch (err) {
    if (err instanceof DirectiveLimitError) throw new ToolInputError(err.message);
    throw err;
  }
}

/** A directive in a few words for the learner: kind and piece. */
async function directiveWords(ctx: ToolContext, t: ChangeT, kind: DirectiveKind, p: DirectivePayload): Promise<string> {
  const { lang } = await learnerLocale(ctx);
  const name = t(kind === 'focus' ? 'kindFocus' : kind === 'pace' ? 'kindPace' : kind === 'tempo' ? 'kindTempo' : kind === 'learnOnly' ? 'kindLearnOnly' : kind === 'drill' ? 'kindDrill' : 'kindPauseNew');
  const title = p.scoreId ? (await scoreTitles(ctx)).get(p.scoreId) ?? p.scoreId : p.drill ? drillTitle(p.drill, lang) : '';
  return title ? `${name} (${p.scoreId ? quote(title, lang) : title})` : name;
}

const setFocus = def({
  name: 'set_focus',
  label: { de: 'Setzt einen Schwerpunkt', en: 'Setting a focus' },
  summarize: directiveSummary,
  description:
    `Sets the focus of the next days: a piece, optionally a spot (bars as printed in the music) and a hand. The plan schedules it as the first piece block, with bars as a loop. There is only ever one focus; a new one replaces the old. Valid for ${DEFAULT_DIRECTIVE_DAYS.focus} days unless stated otherwise.`,
  shape: {
    score_id: z.string(),
    from_measure: z.number().int().min(1).max(999).optional().describe('First bar of the spot (printed bar number)'),
    to_measure: z.number().int().min(1).max(999).optional().describe('Last bar of the spot; without it = from_measure'),
    hand: handShape.optional().describe('Have only one hand practised'),
    reason: reasonShape,
    days: daysShape,
  },
  readOnly: false,
  run: async (args, ctx) => {
    const score = await requireScore(ctx, args.score_id);
    const payload: DirectivePayload = { scoreId: args.score_id };
    if (args.from_measure !== undefined) {
      const to = args.to_measure ?? args.from_measure;
      payload.measures = playedRange(score, args.from_measure, to);
      payload.measureLabel = capitalize(measureWord(args.from_measure, to, (await learnerLocale(ctx)).lang));
    }
    if (args.hand && args.hand !== 'both') payload.hands = HAND_SEL[args.hand];
    const { lang } = await learnerLocale(ctx);
    const title = (await scoreTitles(ctx)).get(args.score_id) ?? score.title;
    return store_(ctx, 'set_focus', 'focus', payload, args.reason, args.days, (t, until) => {
      const what = [quote(title, lang), payload.measureLabel, payload.hands ? t(payload.hands === 'L' ? 'leftHand' : 'rightHand') : ''].filter(Boolean).join(', ');
      return t('focus', { until, what });
    });
  },
});

const setPace = def({
  name: 'set_pace',
  label: { de: 'Passt das Lerntempo an', en: 'Adjusting the learning pace' },
  summarize: directiveSummary,
  description:
    `Steers how fast new material comes: "slower" = new lessons already wait with two insecure pieces, "faster" = the path continues despite unfinished pieces, "normal" lifts an earlier directive. Valid for ${DEFAULT_DIRECTIVE_DAYS.pace} days unless stated otherwise.`,
  shape: { pace: z.enum(['slower', 'normal', 'faster']), reason: reasonShape, days: daysShape },
  readOnly: false,
  run: async (args, ctx) =>
    store_(ctx, 'set_pace', 'pace', { pace: args.pace }, args.reason, args.days, (t, until) => t('pace', { until, pace: t(args.pace === 'slower' ? 'paceSlower' : args.pace === 'faster' ? 'paceFaster' : 'paceNormal') })),
});

const setTempoTarget = def({
  name: 'set_tempo_target',
  label: { de: 'Legt ein Übetempo fest', en: 'Setting a practice tempo' },
  summarize: directiveSummary,
  description: `Fixes the practice tempo of a piece (in percent of the target tempo) instead of the step of the tempo ladder – e.g. one step back after two days with hardly any clean runs. Valid for ${DEFAULT_DIRECTIVE_DAYS.tempo} days unless stated otherwise.`,
  shape: { score_id: z.string(), tempo_pct: z.number().int().min(40).max(120), reason: reasonShape, days: daysShape },
  readOnly: false,
  run: async (args, ctx) => {
    const score = await requireScore(ctx, args.score_id);
    const { lang } = await learnerLocale(ctx);
    const title = (await scoreTitles(ctx)).get(args.score_id) ?? score.title;
    return store_(ctx, 'set_tempo_target', 'tempo', { scoreId: args.score_id, tempoPct: args.tempo_pct }, args.reason, args.days, (t, until) => t('tempo', { until, piece: quote(title, lang), pct: args.tempo_pct }));
  },
});

const setLearnMode = def({
  name: 'set_learn_mode',
  label: { de: 'Legt den Lernmodus fest', en: 'Setting learn mode' },
  summarize: directiveSummary,
  description:
    `Keeps a piece in learn mode (no metronome, no tempo) wherever the plan schedules it, also when the focus is on another piece. Use it whenever you agree with the learner to practise a piece without the metronome: a note alone does not change the plan. A tempo target for the same piece has no effect meanwhile. Valid for ${DEFAULT_DIRECTIVE_DAYS.learnOnly} days unless stated otherwise.`,
  shape: { score_id: z.string(), reason: reasonShape, days: daysShape },
  readOnly: false,
  run: async (args, ctx) => {
    const score = await requireScore(ctx, args.score_id);
    const { lang } = await learnerLocale(ctx);
    const title = (await scoreTitles(ctx)).get(args.score_id) ?? score.title;
    return store_(ctx, 'set_learn_mode', 'learnOnly', { scoreId: args.score_id }, args.reason, args.days, (t, until) => t('learnOnly', { until, piece: quote(title, lang) }));
  },
});

const prescribeDrill = def({
  name: 'prescribe_drill',
  label: { de: 'Verordnet einen Trainer', en: 'Prescribing a trainer' },
  summarize: directiveSummary,
  description:
    `Prescribes a trainer as a fixed block of the next days (instead of the rotation) and can aim the task generator: notes that should come up more often (sight-reading, ear training, note reading), a rhythm pattern family for sight-reading, interval/chord tasks. Unlocked trainers only. Valid for ${DEFAULT_DIRECTIVE_DAYS.drill} days unless stated otherwise.`,
  shape: {
    drill: z.enum(DRILL_KINDS as [string, ...string[]]),
    reason: reasonShape,
    days: daysShape,
    focus_notes: z.array(z.number().int().min(21).max(108)).max(6).optional().describe('MIDI numbers of the notes that should come up more often (middle C = 60, the D above = 62, the C below middle C = 48)'),
    rhythm_family: z.enum(RHYTHM_LEVELS.map((l) => l.id) as [string, ...string[]]).optional().describe('Sight-reading only: pattern family of the rhythm trainer that should come up more often'),
    weak_groups: z.array(z.string().regex(/^(int:\d|akk:[A-G][a-z0-9]*)$/)).max(6).optional().describe('Intervals only: tasks such as "int:4" (a fourth) or "akk:G7" (the chord G7)'),
  },
  readOnly: false,
  run: async (args, ctx) => {
    const drill = args.drill as (typeof DRILL_KINDS)[number];
    const done = completedLessonIds(await store.getLessons(ctx.sql, ctx.userId));
    if (!isDrillUnlocked(drill, done)) {
      const gate = nextLockedStage(drill, done);
      throw new ToolInputError(`"${drillTitle(drill, 'en')}" (${drill}) is still locked${gate ? ` (${gateText(gate, 'en')})` : ''}. Prescribe an unlocked trainer – or use set_focus to put the lesson or the piece before it at the centre.`);
    }
    const payload: DirectivePayload = { drill };
    if (args.focus_notes?.length) payload.focusNotes = args.focus_notes;
    if (args.rhythm_family) {
      const level = RHYTHM_LEVELS.find((l) => l.id === args.rhythm_family)!;
      if (!level.requires || !done.has(level.requires)) throw new ToolInputError(`The learner has not learned the pattern family "${stageTitle(level, 'en')}" (${level.id}) yet.`);
      payload.focusRhythms = level.cells.filter((c) => Number.isInteger(c.reduce((s, d) => s + Math.abs(d), 0)));
    }
    if (args.weak_groups?.length) payload.weakGroups = args.weak_groups;
    const { lang } = await learnerLocale(ctx);
    return store_(ctx, 'prescribe_drill', 'drill', payload, args.reason, args.days, (t, until) => t('drill', { until, drill: drillTitle(drill, lang) }));
  },
});

const pauseNew = def({
  name: 'pause_new',
  label: { de: 'Setzt Neues aus', en: 'Pausing new material' },
  summarize: directiveSummary,
  description: `Suspends new lesson material (e.g. with three or more insecure pieces or after a long break). Valid for ${DEFAULT_DIRECTIVE_DAYS.pauseNew} days unless stated otherwise.`,
  shape: { reason: reasonShape, days: daysShape },
  readOnly: false,
  run: async (args, ctx) => store_(ctx, 'pause_new', 'pauseNew', {}, args.reason, args.days, (t, until) => t('pauseNew', { until })),
});

const revoke = def({
  name: 'revoke_directive',
  label: { de: 'Hebt eine Vorgabe auf', en: 'Lifting a directive' },
  summarize: (_r, lang) => toolText(lang, 'directiveRevoked'),
  description: `Lifts an active directive (ids are listed in get_learner_profile under active_directives). At most ${MAX_TEACHER_DIRECTIVES} directives of your own can be active at the same time.`,
  shape: { id: z.number().int() },
  readOnly: false,
  run: async (args, ctx) => {
    const [dir] = await ctx.sql`SELECT kind, payload, source FROM teacher_directives WHERE user_id = ${ctx.userId} AND id = ${args.id} AND status = 'active'`;
    if (!dir || !(await revokeDirective(ctx.sql, ctx.userId, String(args.id)))) throw new ToolInputError(`No active directive with the id ${args.id}.`);
    const { lang } = await learnerLocale(ctx);
    await refreshUntouchedPlan(ctx.sql, ctx.userId, ctx.today, lang);
    const t = translator(changeMsg, lang);
    const before: RevokeChange = { directiveId: String(args.id), kind: dir.kind as DirectiveKind, payload: dir.payload as DirectivePayload, source: dir.source as string };
    await recordChange(ctx, {
      tool: 'revoke_directive', kind: 'revoke', target: String(args.id), summary: t('revoke', { what: await directiveWords(ctx, t, before.kind, before.payload) }), before, after: { status: 'revoked' }, undoable: true,
    });
    return { revoked: true, id: args.id };
  },
});

const tipShape = z.object({
  text: z.string().min(10).max(300).describe('One concrete practice tip in one sentence, in the learner’s language, e.g. "Left hand, bar 5 first on its own: the notes come too early there."'),
  score_id: z.string().optional().describe('Piece the tip belongs to – it then also appears on its practice page'),
  from_measure: z.number().int().min(1).max(999).optional(),
  to_measure: z.number().int().min(1).max(999).optional(),
  hand: handShape.optional(),
});

const giveFeedback = def({
  name: 'give_feedback',
  label: { de: 'Schreibt dir eine Rückmeldung', en: 'Writing feedback for you' },
  summarize: (r, lang) => { const n = Number(field(r, 'tips') ?? 0); return n ? toolText(lang, 'feedbackTips', { n }) : toolText(lang, 'feedbackSaved'); },
  description:
    'Writes your feedback so that the learner reads it on the start page, at the end of the session and on the teacher page (session review, weekly letter or checkpoint – depending on the task). ' +
    'Mandatory for every review; in the normal chat only when the learner wants feedback for the start page. A second call in the same run replaces the first. Title, text, tips and question are in the learner’s language.',
  shape: {
    title: z.string().min(3).max(80).describe('Short title without a date, e.g. "Bar 5 needs the left hand alone"'),
    body: z.string().min(40).max(1800).describe('The text in Markdown: concrete, with numbers from the data, in the learner’s language and the style of the "Language" rules. Session: 4–7 sentences. Weekly letter: up to 12 sentences or short lists.'),
    tips: z.array(tipShape).max(3).optional().describe('One to three tips for the next session'),
    question: z.string().min(10).max(300).optional().describe('One question to the learner about something the data do not show (posture, tension, motivation)'),
  },
  readOnly: false,
  run: async (args, ctx) => {
    const tips: Tip[] = [];
    for (const t of args.tips ?? []) {
      const tip: Tip = { text: t.text };
      if (t.score_id) {
        const score = await requireScore(ctx, t.score_id);
        tip.scoreId = t.score_id;
        if (t.from_measure !== undefined) {
          tip.measures = [t.from_measure, Math.max(t.from_measure, t.to_measure ?? t.from_measure)];
          const [pf, pt] = playedRange(score, tip.measures[0], tip.measures[1]);
          tip.played = [pf + 1, pt + 1];
        }
        if (t.hand) tip.hands = HAND_SEL[t.hand];
      }
      tips.push(tip);
    }
    const kind = ctx.feedbackKind ?? 'session';
    if (ctx.jobId) {
      const old = await feedbackOfJob(ctx.sql, ctx.userId, ctx.jobId);
      if (old) await ctx.sql`DELETE FROM teacher_feedback WHERE id = ${old.id}`;
    } else {
      const [{ n }] = await ctx.sql`SELECT count(*)::int AS n FROM teacher_feedback WHERE user_id = ${ctx.userId} AND day = ${ctx.today} AND source = 'teacher' AND job_id IS NULL`;
      if (n >= 5) throw new ToolInputError('There are already five pieces of feedback on the start page for today. Answer directly in the chat.');
    }
    const f = await insertFeedback(ctx.sql, ctx.userId, { kind, source: 'teacher', day: ctx.today, jobId: ctx.jobId ?? null, title: args.title, body: args.body, tips, question: args.question ?? null });
    return { saved: true, id: Number(f.id), kind, tips: tips.length };
  },
});

export const ADAPTIVE_TOOLS = [getLearnerProfile, setFocus, setPace, setTempoTarget, setLearnMode, prescribeDrill, pauseNew, revoke, giveFeedback] as const;


