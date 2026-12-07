// Digests of a session, a week and a checkpoint – and the rule-based feedback written from them when no
// teacher is available. The same digests go to the Claude teacher as compact context.

import type { DrillKind } from '../curriculum/types.js';
import { capitalize, percentText, quote } from '../format.js';
import { formatDate, plural, translator, type Lang } from '../i18n/core.js';
import { DRILL_UNIT, NATURE_WORD, QUESTIONS, feedbackMsg } from './i18n.js';
import { spotTip } from './rules.js';
import type { LearnerProfile, ProblemSpot, Skill, SkillId, Tip } from './types.js';

export interface SessionPiece {
  scoreId: string;
  title: string;
  learnRuns: number;
  /** play-mode runs (full and loops) */
  playRuns: number;
  fullRuns: number;
  cleanRuns: number;
  tempoMin: number | null;
  tempoMax: number | null;
  /** mean share of correct pitches in play mode */
  accuracy: number | null;
  /** timing bias (ms, + = late) and spread per hand over the play-mode runs */
  biasR: number | null;
  biasL: number | null;
  spreadR: number | null;
  spreadL: number | null;
  /** tempo step and stars after the session */
  ladderTempo: number;
  stars: number;
  /** pieces with pedal marks: marks judged in play-mode runs with a pedal, and how many were right (ok or late) */
  pedal?: { marks: number; ok: number; missing: number; early: number; blurred: number };
  /** fermatas played too short in play mode */
  fermataShort?: number;
}

export interface SessionDigest {
  day: string;
  /** active minutes of the session */
  minutes: number;
  pieces: SessionPiece[];
  drills: { kind: DrillKind; title: string; rounds: number; total: number; correct: number }[];
  /** problem measures of this session only */
  spots: ProblemSpot[];
  plan: { done: number; total: number } | null;
  /** skills that moved since the previous profile */
  delta: { id: SkillId; label: string; from: number; to: number }[];
}

export interface FeedbackDraft {
  title: string;
  /** markdown */
  body: string;
  tips: Tip[];
  question: string | null;
}

function pieceLine(p: SessionPiece, lang: Lang): string {
  const t = translator(feedbackMsg, lang);
  const parts: string[] = [];
  if (p.learnRuns) parts.push(t('learnRuns', { n: p.learnRuns }));
  if (p.fullRuns) parts.push(t('fullRuns', { n: p.fullRuns, tempo: p.tempoMax ? t('atTempo', { tempo: p.tempoMin === p.tempoMax ? p.tempoMax : `${p.tempoMin}–${p.tempoMax}` }) : '', clean: p.cleanRuns }));
  else if (p.playRuns) parts.push(t('loops', { n: p.playRuns }));
  if (p.pedal?.marks && p.pedal.missing + p.pedal.early > 0) parts.push(t('pedalPart', { ok: p.pedal.ok, total: p.pedal.marks }));
  if (p.fermataShort) parts.push(t('fermataPart', { n: p.fermataShort }));
  return t('pieceLine', { title: quote(p.title, lang), parts: parts.join(', ') || t('playedBriefly') });
}

const drillTotal = (kind: DrillKind, total: number, lang: Lang) => plural(lang, total, DRILL_UNIT[lang][kind]);

/** Something that verifiably went well in this session, most convincing first. */
function successes(d: SessionDigest, lang: Lang): string[] {
  const t = translator(feedbackMsg, lang);
  const pct = (x: number) => percentText(Math.round(x * 100), lang);
  const out: string[] = [];
  const best = [...d.pieces].filter((p) => p.cleanRuns > 0).sort((a, b) => b.cleanRuns - a.cleanRuns || (b.tempoMax ?? 0) - (a.tempoMax ?? 0))[0];
  if (best) out.push(t(best.cleanRuns === 1 ? 'cleanOnce' : 'cleanTimes', { title: quote(best.title, lang), n: best.cleanRuns, upTo: best.tempoMax ? t('upTo', { tempo: best.tempoMax }) : '' }));
  const up = [...d.delta].filter((x) => x.to > x.from).sort((a, b) => b.to - b.from - (a.to - a.from))[0];
  if (up) out.push(t('skillUp', { label: up.label, from: pct(up.from), to: pct(up.to) }));
  const drill = [...d.drills].filter((x) => x.total >= 4 && x.correct / x.total >= 0.85).sort((a, b) => b.correct / b.total - a.correct / a.total)[0];
  if (drill) out.push(t('drillGood', { title: drill.title, correct: drill.correct, total: drillTotal(drill.kind, drill.total, lang) }));
  if (d.plan && d.plan.total > 0 && d.plan.done === d.plan.total) out.push(t('planDone', { n: d.plan.total }));
  const learned = d.pieces.find((p) => p.learnRuns > 0 && p.playRuns === 0);
  if (learned) out.push(t('learned', { title: quote(learned.title, lang) }));
  if (!out.length && d.minutes >= 5) out.push(t('minutesFocused', { n: d.minutes }));
  return out;
}

/**
 * Feedback for a finished session from the numbers alone (used without a teacher or when the teacher fails),
 * written in `lang`. Titles and labels inside the digest and the profile are used as they are.
 */
export function ruleSessionFeedback(d: SessionDigest, profile: LearnerProfile, lang: Lang = 'de'): FeedbackDraft {
  const t = translator(feedbackMsg, lang);
  const lines: string[] = [];
  const what = [...d.pieces.map((p) => pieceLine(p, lang)), ...d.drills.map((x) => t('drillLine', { title: x.title, correct: x.correct, total: drillTotal(x.kind, x.total, lang) }))];
  lines.push(t('practised', { n: d.minutes, what: what.length ? what.join('; ') : t('noScored') }));

  const good = successes(d, lang);
  const spot = d.spots[0] ?? profile.weakSpots.measures.find((s) => d.pieces.some((p) => p.scoreId === s.scoreId));
  if (good.length > 1) lines.push(t('good', { text: good[0] }));
  if (spot) {
    lines.push(t('spot', {
      label: capitalize(spot.label), title: quote(spot.title, lang), hand: spot.hand === 'L' ? t('handL') : spot.hand === 'R' ? t('handR') : '', errors: spot.errors, notes: spot.notes,
      nature: NATURE_WORD[lang][spot.nature], alone: spot.hand === 'L' ? t('aloneL') : spot.hand === 'R' ? t('aloneR') : '',
    }));
  } else {
    const drift = d.pieces.find((p) => Math.abs(p.biasL ?? 0) >= 40 || Math.abs(p.biasR ?? 0) >= 40);
    const unclean = d.pieces.find((p) => p.fullRuns >= 3 && p.cleanRuns === 0);
    if (drift) {
      const l = Math.abs(drift.biasL ?? 0) >= Math.abs(drift.biasR ?? 0);
      const v = l ? drift.biasL! : drift.biasR!;
      lines.push(t('drift', { title: quote(drift.title, lang), early: v < 0 ? 1 : 0, left: l ? 1 : 0, ms: Math.abs(Math.round(v)) }));
    } else if (unclean) {
      lines.push(t('unclean', { title: quote(unclean.title, lang), runs: unclean.fullRuns, tempo: unclean.tempoMax ?? 0 }));
    }
  }
  // the session ends with something that worked
  const last = good.length > 1 ? good[1] : good[0];
  if (last) lines.push(t('last', { text: last }));

  const tips: Tip[] = [];
  for (const s of d.spots.slice(0, 2)) tips.push(spotTip(s, lang));
  if (!tips.length && spot) tips.push(spotTip(spot, lang));
  return { title: t('sessionTitle'), body: lines.join('\n\n'), tips: tips.slice(0, 3), question: null };
}

export interface WeekDigest {
  /** Monday and Sunday of the week the letter looks back on */
  from: string;
  to: string;
  practiceDays: number;
  weeklyGoal: number;
  minutes: number;
  /** full play-mode runs of that week */
  runs: number;
  cleanRuns: number;
  lessonsCompleted: string[];
  /** different pieces with a clean full run at 80 % of the target tempo or more */
  piecesAt80: number;
}

/** The weekly letter from the numbers alone, written in `lang`. `seed` picks the question (e.g. the week number). */
export function ruleWeekLetter(w: WeekDigest, profile: LearnerProfile, seed = 0, lang: Lang = 'de'): FeedbackDraft {
  const t = translator(feedbackMsg, lang);
  const pct = (x: number) => percentText(Math.round(x * 100), lang);
  const trendLine = (s: Skill) => t('trend', { label: s.label, sign: s.trend! > 0 ? '+' : '−', points: Math.abs(Math.round(s.trend! * 100)), pct: pct(s.score!), detail: s.detail });
  const bullets = (xs: string[]) => xs.map((x) => `- ${x}`).join('\n');
  const lines: string[] = [];
  lines.push(`${t('weekIntro', { days: w.practiceDays, goal: w.weeklyGoal, minutes: w.minutes })}${w.runs ? t('weekRuns', { runs: w.runs, clean: w.cleanRuns }) : ''}`);

  const moved = profile.skills.filter((s) => s.trend !== null && s.score !== null && s.confidence >= 0.3);
  const better = moved.filter((s) => s.trend! >= 0.05).sort((a, b) => b.trend! - a.trend!).slice(0, 3);
  const worse = moved.filter((s) => s.trend! <= -0.05).sort((a, b) => a.trend! - b.trend!).slice(0, 2);
  const improved = [
    ...better.map(trendLine),
    ...(w.lessonsCompleted.length ? [t('lessonsDone', { n: w.lessonsCompleted.length, list: w.lessonsCompleted.slice(0, 3).map((x) => quote(x, lang)).join(', ') })] : []),
    ...(w.piecesAt80 ? [t('piecesAt80', { n: w.piecesAt80 })] : []),
  ];
  if (improved.length) lines.push(`${t('improvedHead')}\n${bullets(improved)}`);

  const stuckSpots = profile.weakSpots.measures.filter((s) => s.days >= 2).slice(0, 2);
  const stuck = [
    ...stuckSpots.map((s) => t('stuckSpot', { label: capitalize(s.label), title: quote(s.title, lang), days: s.days, errors: s.errors, notes: s.notes })),
    ...worse.map(trendLine),
    ...profile.pieces.filter((p) => p.weakDays >= 2).slice(0, 1).map((p) => t('stuckPiece', { title: quote(p.title, lang), tempo: p.tempoPct, clean: p.cleanRuns, runs: p.runs })),
  ];
  if (stuck.length) lines.push(`${t('stuckHead')}\n${bullets(stuck)}`);

  const plan: string[] = [];
  if (stuckSpots[0]) {
    const s = stuckSpots[0];
    plan.push(t('planSpot', { label: s.label, title: quote(s.title, lang), alone: s.hand === 'L' ? t('planAloneL') : s.hand === 'R' ? t('planAloneR') : '' }));
  }
  plan.push(profile.pace.reason);
  if (w.practiceDays < w.weeklyGoal) plan.push(t('planShort', { goal: w.weeklyGoal }));
  lines.push(`${t('planHead')}\n${bullets(plan)}`);

  if (!improved.length && w.practiceDays > 0) lines.push(t('littleChange', { n: w.practiceDays }));
  const questions = QUESTIONS[lang];
  return { title: t('weekTitle'), body: lines.join('\n\n'), tips: stuckSpots.map((s) => spotTip(s, lang)), question: questions[Math.abs(seed) % questions.length] };
}

// ------------------------------------------------------------------ checkpoint ("Standortbestimmung")

export interface CheckpointTask {
  kind: 'piece' | 'blattspiel' | 'noten';
  scoreId?: string;
  title: string;
}

export interface CheckpointResult {
  kind: CheckpointTask['kind'];
  scoreId?: string;
  title: string;
  done: boolean;
  /** piece: first full run after the start – tempo, share of correct pitches, timing quality, clean */
  tempoPct?: number;
  accuracy?: number | null;
  timing?: number | null;
  clean?: boolean;
  /** reading: median response time of the correct answers */
  medianRtMs?: number | null;
}

export interface CheckpointDigest {
  day: string;
  results: CheckpointResult[];
  /** the checkpoint before this one, if any */
  previous: { day: string; results: CheckpointResult[] } | null;
}

function checkpointLine(r: CheckpointResult, prev: CheckpointResult | undefined, lang: Lang): string {
  const t = translator(feedbackMsg, lang);
  const pct = (x: number) => percentText(Math.round(x * 100), lang);
  // one decimal only when there is one ("2 s", "2,3 s"), as these lines always read
  const num = (x: number) => (lang === 'de' ? String(x).replace('.', ',') : String(x));
  if (!r.done) return t('cpNotPlayed', { title: r.title });
  const cmp = (now: number | null | undefined, before: number | null | undefined, unit: 'pct' | 's') => {
    if (now === null || now === undefined || before === null || before === undefined) return '';
    const diff = unit === 'pct' ? Math.round((now - before) * 100) : Math.round((now - before) / 100) / 10;
    if (diff === 0) return t('cpSame');
    const sign = diff > 0 ? '+' : '−';
    return unit === 'pct' ? t('cpPoints', { sign, diff: Math.abs(diff) }) : t('cpSeconds', { sign, diff: num(Math.abs(diff)) });
  };
  const acc = r.accuracy === null || r.accuracy === undefined ? '–' : pct(r.accuracy);
  if (r.kind === 'piece') return t('cpPiece', { title: quote(r.title, lang), tempo: r.tempoPct ?? 0, acc, cmp: cmp(r.accuracy, prev?.accuracy, 'pct'), clean: t(r.clean ? 'cpClean' : 'cpNotClean') });
  if (r.kind === 'blattspiel') return t('cpSightread', { acc, cmp: cmp(r.accuracy, prev?.accuracy, 'pct') });
  return t('cpReading', {
    acc, cmp: cmp(r.accuracy, prev?.accuracy, 'pct'),
    rt: r.medianRtMs ? t('cpReadingRt', { s: num(Math.round(r.medianRtMs / 100) / 10), cmp: cmp(r.medianRtMs, prev?.medianRtMs, 's') }) : '',
  });
}

/** Checkpoint feedback from the numbers alone, written in `lang`. */
export function ruleCheckpointFeedback(c: CheckpointDigest, profile: LearnerProfile, lang: Lang = 'de'): FeedbackDraft {
  const t = translator(feedbackMsg, lang);
  const pct = (x: number) => percentText(Math.round(x * 100), lang);
  // German keeps the ISO date it always showed; English spells the date out
  const date = (day: string) => (lang === 'de' ? day : formatDate(lang, day));
  const prevOf = (r: CheckpointResult) => c.previous?.results.find((p) => p.kind === r.kind && (r.kind !== 'piece' || p.scoreId === r.scoreId) && p.done);
  const lines = [
    c.previous ? t('cpCompared', { day: date(c.day), prev: date(c.previous.day) }) : t('cpFirst', { day: date(c.day) }),
    c.results.map((r) => `- ${checkpointLine(r, prevOf(r), lang)}`).join('\n'),
  ];
  const strong = profile.skills.filter((s) => s.score !== null && s.confidence >= 0.4).sort((a, b) => b.score! - a.score!)[0];
  const weak = profile.skills.filter((s) => s.score !== null && s.confidence >= 0.4).sort((a, b) => a.score! - b.score!)[0];
  if (weak && strong && weak.id !== strong.id) lines.push(t('cpStrength', { strong: strong.label, strongPct: pct(strong.score!), weak: weak.label, weakPct: pct(weak.score!), detail: weak.detail }));
  return { title: t('cpTitle'), body: lines.join('\n\n'), tips: profile.weakSpots.measures.slice(0, 1).map((s) => spotTip(s, lang)), question: QUESTIONS[lang][0] };
}
