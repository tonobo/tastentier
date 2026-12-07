// Rules that turn the learner profile into plan directives, generator biases and tips.
// Deterministic and explainable: every directive carries the sentence the learner reads under "Warum?" / "Why?",
// in the learner's language (`lang`, default German).

import { CURRICULUM_SCORES, type DrillKind } from '../curriculum/index.js';
import { diffDays } from '../dates.js';
import { capitalize, percentText, quote } from '../format.js';
import { isDrillUnlocked } from '../gating.js';
import { defaultNaming, translator, type Lang } from '../i18n/core.js';
import { stageTitle } from '../localTitles.js';
import { noteName, type NoteNaming } from '../music.js';
import { pieceGoalMet, type PlanDirective } from '../plan.js';
import { LADDER, type PieceProgress } from '../progress.js';
import { RHYTHM_LEVELS, type RhythmCell } from '../rhythm.js';
import { readingCardId } from '../srs.js';
import { NATURE_TEXT, rulesMsg } from './i18n.js';
import type { GeneratorBias, LearnerProfile, ProblemSpot, RuleOutput, Skill, SkillId, Tip } from './types.js';

export interface RuleContext {
  /** the day the plan is for */
  today: string;
  completedLessons: readonly string[];
  pieces: Record<string, PieceProgress>;
  /** language of reasons and tips (default German) */
  lang?: Lang;
  /** note naming in texts that name notes (default: the naming that fits `lang`) */
  naming?: NoteNaming;
}

const pct = (x: number, lang: Lang) => percentText(Math.round(x * 100), lang);
const HAND_ALONE = { L: 'aloneL', R: 'aloneR', both: 'aloneBoth' } as const;

/** Spots worth a loop in the plan: clearly wrong, seen more than once, in a piece that is still being worked on. */
function focusSpots(profile: LearnerProfile, ctx: RuleContext): ProblemSpot[] {
  return profile.weakSpots.measures.filter((s) => {
    if (s.errorRate < 0.3 || (s.days < 2 && s.attempts < 3)) return false;
    if (diffDays(ctx.today, s.lastDay) > 5) return false;
    const known = CURRICULUM_SCORES.has(s.scoreId) || !!ctx.pieces[s.scoreId];
    return known && !pieceGoalMet(s.scoreId, ctx.pieces[s.scoreId]);
  });
}

export function focusReason(s: ProblemSpot, lang: Lang = 'de'): string {
  const t = translator(rulesMsg, lang);
  const p = { label: capitalize(s.label), title: quote(s.title, lang), days: s.days, errors: s.errors, notes: s.notes, nature: NATURE_TEXT[lang][s.nature], hand: t(HAND_ALONE[s.hand]) };
  return t(s.days >= 3 ? 'focusDays' : s.days === 2 ? 'focusTwoDays' : 'focusRecent', p);
}

export function spotTip(s: ProblemSpot, lang: Lang = 'de'): Tip {
  const t = translator(rulesMsg, lang);
  const who = s.hand === 'L' ? t('whoL') : s.hand === 'R' ? t('whoR') : '';
  const advice = t(s.nature === 'early' ? 'adviceEarly' : s.nature === 'late' ? 'adviceLate' : s.nature === 'missed' ? 'adviceMissed' : 'adviceWrong');
  return {
    text: t('spotTip', { who, label: who ? s.label : capitalize(s.label), errors: s.errors, notes: s.notes, nature: NATURE_TEXT[lang][s.nature], advice }),
    scoreId: s.scoreId, measures: [s.fromMeasure + 1, s.toMeasure + 1], played: [s.playedFrom + 1, s.playedTo + 1], hands: s.hand,
  };
}

const DRILL_OF_SKILL: Partial<Record<SkillId, DrillKind>> = {
  'read-treble': 'noten', 'read-bass': 'noten', rhythm: 'rhythmus', sightread: 'blattspiel', ear: 'gehoer', intervals: 'intervalle',
};

function drillReason(s: Skill, lang: Lang): string {
  const key = s.id === 'read-treble' ? 'drillTreble' : s.id === 'read-bass' ? 'drillBass' : s.id === 'rhythm' ? 'drillRhythm' : s.id === 'sightread' ? 'drillSightread' : s.id === 'ear' ? 'drillEar' : 'drillIntervals';
  return translator(rulesMsg, lang)(key, { pct: pct(s.score!, lang) });
}

export function ruleDirectives(profile: LearnerProfile, ctx: RuleContext): RuleOutput {
  const lang = ctx.lang ?? 'de';
  const t = translator(rulesMsg, lang);
  const directives: PlanDirective[] = [];
  const tips: Tip[] = [];

  // ---- focus: the worst spot becomes a loop
  const spots = focusSpots(profile, ctx);
  if (spots[0]) {
    const s = spots[0];
    directives.push({ type: 'focus', scoreId: s.scoreId, measures: [s.playedFrom, s.playedTo], ...(s.hand !== 'both' ? { hands: s.hand } : {}), reason: focusReason(s, lang) });
  }
  const tipped = new Set<string>();
  for (const s of profile.weakSpots.measures) {
    if (tipped.has(s.scoreId) || s.errorRate < 0.25) continue;
    tipped.add(s.scoreId);
    tips.push(spotTip(s, lang));
  }

  // ---- tempo: two weak days on one step → one step back
  for (const p of profile.pieces) {
    if (p.weakDays < 2 || p.ladderIdx <= 0 || p.ladderIdx >= LADDER.length || pieceGoalMet(p.scoreId, ctx.pieces[p.scoreId])) continue;
    const back = LADDER[p.ladderIdx - 1];
    directives.push({
      type: 'tempo', scoreId: p.scoreId, tempoPct: back,
      reason: t('tempoBack', { title: quote(p.title, lang), tempo: p.tempoPct, days: p.weakDays, clean: p.cleanRuns, runs: p.runs, back }),
    });
    if (!tipped.has(p.scoreId)) {
      tipped.add(p.scoreId);
      tips.push({ text: t('tempoBackTip', { tempo: p.tempoPct, clean: p.cleanRuns, runs: p.runs, back }), scoreId: p.scoreId });
    }
  }

  // ---- pace and pauses
  const since = profile.behaviour.lastPracticeDay ? diffDays(ctx.today, profile.behaviour.lastPracticeDay) : null;
  if (since !== null && since >= 7) {
    directives.push({ type: 'pauseNew', reason: t('pauseAfterBreak', { days: since }) });
  }
  if (profile.pace.recommendation !== 'normal') directives.push({ type: 'pace', pace: profile.pace.recommendation, reason: profile.pace.reason });

  // ---- an extra drill for the weakest trained skill, every other day so that the rotation stays alive
  const weak = profile.skills
    .filter((s) => DRILL_OF_SKILL[s.id] && s.score !== null && s.score < 0.6 && s.confidence >= 0.4 && isDrillUnlocked(DRILL_OF_SKILL[s.id]!, ctx.completedLessons))
    .sort((a, b) => a.score! - b.score! || a.id.localeCompare(b.id));
  const { R, L } = profile.weakSpots.hands;
  const sameDrift = R.tendency && R.tendency !== 'ausgeglichen' && R.tendency === L.tendency;
  const everyOther = Math.abs(diffDays(ctx.today, '2024-01-01')) % 2 === 0;
  if (sameDrift && isDrillUnlocked('rhythmus', ctx.completedLessons) && everyOther) {
    const ms = Math.round((Math.abs(R.biasMs ?? 0) + Math.abs(L.biasMs ?? 0)) / 2);
    directives.push({ type: 'drill', drill: 'rhythmus', reason: t(R.tendency === 'eilt' ? 'bothRush' : 'bothDrag', { ms }) });
  } else if (weak[0] && everyOther) {
    directives.push({ type: 'drill', drill: DRILL_OF_SKILL[weak[0].id]!, reason: drillReason(weak[0], lang) });
  }

  return { directives, bias: generatorBias(profile, lang, ctx.naming), tips };
}

/** What the generators should feature: notes that went wrong, the weakest rhythm family, weak interval groups and cards. */
export function generatorBias(profile: LearnerProfile, lang: Lang = 'de', naming: NoteNaming = defaultNaming(lang)): GeneratorBias {
  const t = translator(rulesMsg, lang);
  const count = new Map<number, number>();
  for (const p of profile.weakSpots.notePairs) if (p.count >= 2) count.set(p.expected, (count.get(p.expected) ?? 0) + p.count);
  for (const n of profile.weakSpots.readingNotes) count.set(n.pitch, (count.get(n.pitch) ?? 0) + (n.seen - Math.round(n.accuracy * n.seen)));
  const pitches = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([p]) => p);
  const names = (ps: number[]) => ps.map((p) => noteName(p, naming)).join(', ');

  // the weakest pattern family that sight-reading can use (4/4, no sixteenths)
  const family = [...profile.rhythmFamilies].filter((f) => f.runs >= 3 && f.score < 0.6).sort((a, b) => a.score - b.score || a.level - b.level)
    .find((f) => RHYTHM_LEVELS[f.level].timeSig[0] === 4 && RHYTHM_LEVELS[f.level].cells.every((c) => c.every((d) => Math.abs(d) >= 0.5)));
  const focusRhythms: RhythmCell[] = family ? RHYTHM_LEVELS[family.level].cells.filter((c) => Number.isInteger(c.reduce((s, d) => s + Math.abs(d), 0))) : [];

  const focusNotes = pitches.slice(0, 4);
  const earNotes = pitches.filter((p) => p >= 60 && p <= 74).slice(0, 3);
  const intervals = profile.weakSpots.groups.filter((g) => g.kind === 'intervalle');
  const cards = profile.weakSpots.readingNotes.slice(0, 5);
  const srReasons = [
    focusNotes.length ? t('biasNotes', { names: names(focusNotes) }) : '',
    family ? t('biasFamily', { title: quote(stageTitle(RHYTHM_LEVELS[family.level], lang), lang), clean: family.clean, runs: family.runs }) : '',
  ].filter(Boolean);
  return {
    sightread: { focusNotes, focusRhythms, reason: srReasons.length ? t('biasSightread', { what: srReasons.join(t('and')) }) : null },
    ear: { focusNotes: earNotes, reason: earNotes.length ? t('biasEar', { names: names(earNotes) }) : null },
    intervals: {
      weak: Object.fromEntries(intervals.map((g) => [g.group, g.accuracy < 0.5 ? 3 : 2])),
      reason: intervals.length ? t('biasIntervals') : null,
    },
    reading: {
      focusCards: cards.map((c) => readingCardId(c.clef, c.pitch)),
      reason: cards.length ? t('biasReading', { cards: cards.map((c) => `${noteName(c.pitch, naming)} (${t(c.clef === 'treble' ? 'clefTreble' : 'clefBass')})`).join(', ') }) : null,
    },
  };
}

/** Teacher directives win over rule directives of the same kind and target. */
export function mergeBias(rules: GeneratorBias, teacher: Partial<{ [K in keyof GeneratorBias]: Partial<GeneratorBias[K]> }>): GeneratorBias {
  const out = structuredClone(rules);
  if (teacher.sightread) {
    if (teacher.sightread.focusNotes?.length) out.sightread.focusNotes = teacher.sightread.focusNotes;
    if (teacher.sightread.focusRhythms?.length) out.sightread.focusRhythms = teacher.sightread.focusRhythms;
    if (teacher.sightread.reason) out.sightread.reason = teacher.sightread.reason;
  }
  if (teacher.ear) {
    if (teacher.ear.focusNotes?.length) out.ear.focusNotes = teacher.ear.focusNotes;
    if (teacher.ear.reason) out.ear.reason = teacher.ear.reason;
  }
  if (teacher.intervals) {
    if (teacher.intervals.weak && Object.keys(teacher.intervals.weak).length) out.intervals.weak = { ...out.intervals.weak, ...teacher.intervals.weak };
    if (teacher.intervals.reason) out.intervals.reason = teacher.intervals.reason;
  }
  if (teacher.reading) {
    if (teacher.reading.focusCards?.length) out.reading.focusCards = [...new Set([...teacher.reading.focusCards, ...out.reading.focusCards])].slice(0, 8);
    if (teacher.reading.reason) out.reading.reason = teacher.reading.reason;
  }
  return out;
}
