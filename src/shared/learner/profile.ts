// Computes the learner profile from recorded facts. Pure: same input, same profile.

import { CURRICULUM_SCORES, isLearnModeGoal } from '../curriculum/index.js';
import { addDays, diffDays } from '../dates.js';
import { tendencyLimit } from '../engine/play.js';
import { deNumber, percentText, quote } from '../format.js';
import { translator, type Lang } from '../i18n/core.js';
import { scoreTitle, stageTitle } from '../localTitles.js';
import { isBlackKey } from '../music.js';
import { LADDER, ladderTempo } from '../progress.js';
import { measureRangeLabel, measureWord } from '../repeats.js';
import { RHYTHM_LEVELS } from '../rhythm.js';
import { handsOf, type Hand, type HandSel } from '../score.js';
import { playErrorClassLabel, playErrorClassLabels, profileMsg, skillGroupLabel, skillLabel } from './i18n.js';
import {
  PROFILE_DAYS, PROFILE_VERSION, TREND_DAYS,
  type AttemptFact, type HandTendency, type LearnerInput, type LearnerProfile, type MeasureFact, type PieceStatus, type ProblemSpot, type Skill, type SkillGroup, type SkillId,
} from './types.js';

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const round = (x: number, digits = 2) => Math.round(x * 10 ** digits) / 10 ** digits;
const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** German labels (kept for older call sites); use `playErrorClassLabel(cls, lang)` / `skillGroupLabel(group, lang)`. */
export const ERROR_CLASS_LABELS: Record<string, string> = playErrorClassLabels('de');

export const SKILL_GROUP_LABEL: Record<SkillGroup, string> = { lesen: skillGroupLabel('lesen'), rhythmus: skillGroupLabel('rhythmus'), spiel: skillGroupLabel('spiel'), gehoer: skillGroupLabel('gehoer') };

function title(input: Pick<LearnerInput, 'scoreTitles' | 'lang'>, scoreId: string): string {
  return scoreTitle(scoreId, input.lang ?? 'de', input.scoreTitles);
}

/** Notes on ledger lines, assuming the right hand reads the treble and the left hand the bass staff. */
export function isLedgerNote(hand: Hand, pitch: number): boolean {
  return hand === 'R' ? pitch <= 60 || pitch >= 81 : pitch >= 60 || pitch <= 40;
}

interface Part {
  /** 0–1, null without data */
  score: number | null;
  n: number;
}

/** One skill from its two half-windows. `need` = observations for full confidence, `min` = observations for a trend. */
function skill(id: SkillId, label: string, group: SkillGroup, recent: Part, prev: Part, need: number, min: number, detail: (score: number, n: number) => string, emptyDetail: string): Skill {
  const n = recent.n + prev.n;
  let score: number | null = null;
  if (recent.score !== null && recent.n >= min) score = recent.score;
  else if (n > 0) {
    // too little in the newer half: take the whole window
    const parts = [recent, prev].filter((p) => p.score !== null && p.n > 0);
    const total = parts.reduce((s, p) => s + p.n, 0);
    score = total ? parts.reduce((s, p) => s + p.score! * p.n, 0) / total : null;
  }
  const trend = recent.score !== null && prev.score !== null && recent.n >= min && prev.n >= min ? round(recent.score - prev.score) : null;
  return {
    id, label, group, score: score === null ? null : round(clamp01(score)), confidence: round(Math.min(1, n / need)), trend, n,
    detail: score === null ? emptyDetail : detail(clamp01(score), n),
  };
}

const ratio = (num: number, den: number): number | null => (den > 0 ? num / den : null);

function combine(parts: { score: number | null; n: number; weight?: number }[]): Part {
  const ok = parts.filter((p) => p.score !== null && p.n > 0);
  const w = ok.reduce((s, p) => s + p.n * (p.weight ?? 1), 0);
  return { score: w ? ok.reduce((s, p) => s + p.score! * p.n * (p.weight ?? 1), 0) / w : null, n: ok.reduce((s, p) => s + p.n, 0) };
}

/** Faster answers count more: full marks up to 1.5 s, 60 % of them at 4 s and above. */
function speedFactor(rtMs: number | null): number {
  if (rtMs === null) return 1;
  return 1 - 0.4 * clamp01((rtMs - 1500) / 2500);
}

function bothHands(input: LearnerInput, scoreId: string): boolean {
  const sc = CURRICULUM_SCORES.get(scoreId)?.score;
  return sc ? handsOf(sc).length === 2 : false;
}

export function computeProfile(input: LearnerInput): LearnerProfile {
  const { today } = input;
  const lang: Lang = input.lang ?? 'de';
  const t = translator(profileMsg, lang);
  const pct = (x: number) => percentText(Math.round(x * 100), lang);
  const label = (id: SkillId) => skillLabel(id, lang);
  const windowStart = addDays(today, -(PROFILE_DAYS - 1));
  const recentStart = addDays(today, -(TREND_DAYS - 1));
  const inWindow = (day: string) => day >= windowStart && day <= today;
  const isRecent = (day: string) => day >= recentStart && day <= today;
  const attempts = input.attempts.filter((a) => a.day <= today);
  const windowAttempts = attempts.filter((a) => inWindow(a.day));
  const halves = <T,>(xs: T[], recent: (x: T) => boolean): [T[], T[]] => [xs.filter(recent), xs.filter((x) => !recent(x))];

  // ---------------------------------------------------------------- reading
  const reading = (clef: 'treble' | 'bass', recent: boolean): Part => {
    const hand: Hand = clef === 'treble' ? 'R' : 'L';
    const cards = input.trainer.filter((t) => t.kind === 'noten' && t.clef === clef && t.recent === recent);
    const n = cards.reduce((s, t) => s + t.n, 0);
    const rts = cards.filter((t) => t.medianRtMs !== null);
    const rt = rts.length ? rts.reduce((s, t) => s + t.medianRtMs! * t.n, 0) / rts.reduce((s, t) => s + t.n, 0) : null;
    const acc = ratio(cards.reduce((s, t) => s + t.correct, 0), n);
    const inPieces = input.pitches.filter((p) => p.hand === hand && p.recent === recent);
    const notes = inPieces.reduce((s, p) => s + p.notes, 0);
    const wrong = inPieces.reduce((s, p) => s + p.wrong, 0);
    // a note read in a piece tells less about reading than a card answered cold
    return combine([{ score: acc === null ? null : acc * speedFactor(rt), n }, { score: notes ? 1 - wrong / notes : null, n: notes, weight: 0.25 }]);
  };
  const readingDetail = (clef: 'treble' | 'bass') => {
    const all = input.trainer.filter((t) => t.kind === 'noten' && t.clef === clef);
    // the same window the score comes from: the newer half when it holds enough answers
    const newer = all.filter((t) => t.recent);
    const cards = newer.reduce((s, t) => s + t.n, 0) >= 12 ? newer : all;
    const n = cards.reduce((s, t) => s + t.n, 0);
    const acc = ratio(cards.reduce((s, t) => s + t.correct, 0), n);
    const rts = cards.filter((t) => t.medianRtMs !== null);
    const rt = rts.length ? rts.reduce((s, t) => s + t.medianRtMs! * t.n, 0) / rts.reduce((s, t) => s + t.n, 0) : null;
    if (acc === null) return t('readingEstimated');
    return t('readingCards', { pct: pct(acc), n, rt: rt !== null ? t('readingRt', { s: deNumber(rt / 1000, 1, lang) }) : '' });
  };
  const pitchPart = (recent: boolean, pred: (hand: Hand, pitch: number) => boolean): Part => {
    const xs = input.pitches.filter((p) => p.recent === recent && pred(p.hand, p.pitch));
    const notes = xs.reduce((s, p) => s + p.notes, 0);
    return { score: notes ? 1 - xs.reduce((s, p) => s + p.wrong, 0) / notes : null, n: notes };
  };
  const accClassShare = (() => {
    const all = input.errorClasses.filter((e) => ['neighbour', 'octave', 'accidental', 'other'].includes(e.cls)).reduce((s, e) => s + e.count, 0);
    const acc = input.errorClasses.filter((e) => e.cls === 'accidental').reduce((s, e) => s + e.count, 0);
    return all >= 5 ? acc / all : null;
  })();

  // ---------------------------------------------------------------- trainers
  const trainerPart = (kind: string, recent: boolean, useAccuracy = false): Part => {
    const xs = input.trainer.filter((t) => t.kind === kind && t.recent === recent);
    const n = xs.reduce((s, t) => s + t.n, 0);
    if (useAccuracy) {
      const withAcc = xs.filter((t) => t.avgAccuracy !== null);
      const m = withAcc.reduce((s, t) => s + t.n, 0);
      if (m) return { score: withAcc.reduce((s, t) => s + t.avgAccuracy! * t.n, 0) / m, n };
    }
    return { score: ratio(xs.reduce((s, t) => s + t.correct, 0), n), n };
  };

  // ---------------------------------------------------------------- timing, evenness, coordination, tempo from the attempts
  const plays = windowAttempts.filter((a) => a.mode === 'play' && a.finished);
  const [playsRecent, playsPrev] = halves(plays, (a) => isRecent(a.day));
  const timingPart = (xs: AttemptFact[], hand: Hand): Part => {
    const spreads = xs.map((a) => (hand === 'R' ? a.spreadR : a.spreadL)).filter((x): x is number => x !== null);
    const m = mean(spreads);
    // 25 ms spread is excellent for a beginner, 90 ms is all over the place
    return { score: m === null ? null : clamp01((90 - m) / 65), n: spreads.length };
  };
  const handTendency = (hand: Hand): HandTendency => {
    const xs = playsRecent.length >= 3 ? playsRecent : plays;
    const biases = xs.map((a) => (hand === 'R' ? a.biasR : a.biasL)).filter((x): x is number => x !== null);
    const spreads = xs.map((a) => (hand === 'R' ? a.spreadR : a.spreadL)).filter((x): x is number => x !== null);
    const bias = mean(biases);
    const limit = mean(xs.filter((a) => a.bpm > 0).map((a) => tendencyLimit(60_000 / a.bpm))) ?? tendencyLimit(1000);
    return {
      biasMs: bias === null ? null : round(bias, 1), spreadMs: spreads.length ? round(mean(spreads)!, 1) : null,
      tendency: bias === null || biases.length < 3 ? null : bias > limit ? 'schleppt' : bias < -limit ? 'eilt' : 'ausgeglichen',
    };
  };
  const hands: Record<Hand, HandTendency> = { R: handTendency('R'), L: handTendency('L') };
  const timingDetail = (hand: Hand) => (_s: number, n: number) => {
    const h = hands[hand];
    const tend = h.tendency === 'eilt' ? t('timingRushes', { ms: Math.abs(Math.round(h.biasMs!)) }) : h.tendency === 'schleppt' ? t('timingDrags', { ms: Math.round(h.biasMs!) }) : '';
    return t('timing', { spread: h.spreadMs === null ? '–' : Math.round(h.spreadMs), n, tend });
  };
  const evenPart = (xs: AttemptFact[]): Part => {
    const stds = xs.map((a) => a.velocityStd).filter((x): x is number => x !== null);
    const m = mean(stds);
    return { score: m === null ? null : clamp01((22 - m) / 16), n: stds.length };
  };
  const coordPart = (xs: AttemptFact[]): Part => {
    const both = xs.filter((a) => a.full && a.hands === 'both' && bothHands(input, a.scoreId));
    const acc = mean(both.map((a) => a.accuracy).filter((x): x is number => x !== null));
    const clean = ratio(both.filter((a) => a.clean).length, both.length);
    return { score: acc === null || clean === null ? null : 0.5 * acc + 0.5 * clean, n: both.length };
  };
  const coordDetail = () => {
    const both = plays.filter((a) => a.full && a.hands === 'both' && bothHands(input, a.scoreId));
    const single = plays.filter((a) => a.hands !== 'both' && bothHands(input, a.scoreId));
    const b = ratio(both.filter((a) => a.clean).length, both.length);
    const s = ratio(single.filter((a) => a.clean).length, single.length);
    return t('coordination', { both: b === null ? '–' : pct(b), n: both.length, single: s !== null ? t('coordinationSingle', { pct: pct(s) }) : '' });
  };
  const tempoPart = (xs: AttemptFact[]): Part => {
    const best = new Map<string, number>();
    for (const a of xs) if (a.full) best.set(a.scoreId, Math.max(best.get(a.scoreId) ?? 0, a.clean ? Math.min(100, a.tempoPct) : 0));
    const vals = [...best.values()];
    // nothing clean yet counts as half of the lowest step
    return { score: vals.length ? mean(vals.map((v) => (v > 0 ? v / 100 : LADDER[0] / 200)))! : null, n: vals.length };
  };

  // ---------------------------------------------------------------- retention: the first full run of a day after a break of two days or more
  const coldRuns: { day: string; accuracy: number; clean: boolean }[] = [];
  {
    const byScore = new Map<string, AttemptFact[]>();
    for (const a of attempts) {
      const list = byScore.get(a.scoreId) ?? [];
      list.push(a);
      byScore.set(a.scoreId, list);
    }
    for (const list of byScore.values()) {
      list.sort((x, y) => x.atMs - y.atMs);
      const days = [...new Set(list.map((x) => x.day))].sort();
      for (const day of days) {
        const prev = days.filter((d) => d < day).at(-1);
        if (!prev || diffDays(day, prev) < 2 || !inWindow(day)) continue;
        const first = list.find((x) => x.day === day && x.mode === 'play' && x.full && x.finished);
        if (first && first.accuracy !== null) coldRuns.push({ day, accuracy: first.accuracy, clean: first.clean });
      }
    }
  }
  const coldPart = (xs: typeof coldRuns): Part => ({ score: xs.length ? 0.6 * mean(xs.map((c) => c.accuracy))! + 0.4 * (xs.filter((c) => c.clean).length / xs.length) : null, n: xs.length });
  const [coldRecent, coldPrev] = halves(coldRuns, (c) => isRecent(c.day));

  const skills: Skill[] = [
    skill('read-treble', label('read-treble'), 'lesen', reading('treble', true), reading('treble', false), 60, 12, () => readingDetail('treble'), t('noData')),
    skill('read-bass', label('read-bass'), 'lesen', reading('bass', true), reading('bass', false), 60, 12, () => readingDetail('bass'), t('noData')),
    skill('accidentals', label('accidentals'), 'lesen', pitchPart(true, (_h, p) => isBlackKey(p)), pitchPart(false, (_h, p) => isBlackKey(p)), 40, 10,
      (s, n) => t('accidentals', { pct: pct(s), n, missed: accClassShare !== null && accClassShare >= 0.2 ? t('accidentalsMissed', { pct: pct(accClassShare) }) : '' }),
      t('accidentalsEmpty')),
    skill('ledger', label('ledger'), 'lesen', pitchPart(true, isLedgerNote), pitchPart(false, isLedgerNote), 40, 10, (s, n) => t('ledger', { pct: pct(s), n }), t('ledgerEmpty')),
    skill('sightread', label('sightread'), 'lesen', trainerPart('blattspiel', true, true), trainerPart('blattspiel', false, true), 12, 3, (s, n) => t('sightread', { pct: pct(s), n }), t('sightreadEmpty')),
    skill('rhythm', label('rhythm'), 'rhythmus', trainerPart('rhythmus', true), trainerPart('rhythmus', false), 20, 5,
      (s, n) => t('rhythm', {
        pct: pct(s), n,
        bias: input.rhythmMeanDeltaMs !== null && Math.abs(input.rhythmMeanDeltaMs) >= 25 ? t(input.rhythmMeanDeltaMs > 0 ? 'rhythmLate' : 'rhythmEarly', { ms: Math.abs(Math.round(input.rhythmMeanDeltaMs)) }) : '',
      }),
      t('rhythmEmpty')),
    skill('timing-R', label('timing-R'), 'rhythmus', timingPart(playsRecent, 'R'), timingPart(playsPrev, 'R'), 12, 3, timingDetail('R'), t('timingEmptyR')),
    skill('timing-L', label('timing-L'), 'rhythmus', timingPart(playsRecent, 'L'), timingPart(playsPrev, 'L'), 12, 3, timingDetail('L'), t('timingEmptyL')),
    skill('coordination', label('coordination'), 'spiel', coordPart(playsRecent), coordPart(playsPrev), 12, 3, coordDetail, t('coordinationEmpty')),
    skill('evenness', label('evenness'), 'spiel', evenPart(playsRecent), evenPart(playsPrev), 12, 3,
      (_s, n) => t('evenness', { std: deNumber(mean(plays.map((a) => a.velocityStd).filter((x): x is number => x !== null)) ?? 0, 0, lang), n }),
      t('evennessEmpty')),
    skill('tempo', label('tempo'), 'spiel', tempoPart(playsRecent), tempoPart(playsPrev), 4, 1, (s, n) => t('tempo', { pct: pct(s), n }), t('tempoEmpty')),
    skill('retention', label('retention'), 'spiel', coldPart(coldRecent), coldPart(coldPrev), 6, 2,
      (_s, n) => t('retention', { clean: coldRuns.filter((c) => c.clean).length, n }),
      t('retentionEmpty')),
    skill('ear', label('ear'), 'gehoer', trainerPart('gehoer', true), trainerPart('gehoer', false), 30, 8, (s, n) => t('ear', { pct: pct(s), n }), t('earEmpty')),
    skill('intervals', label('intervals'), 'gehoer', trainerPart('intervalle', true), trainerPart('intervalle', false), 40, 10, (s, n) => t('intervals', { pct: pct(s), n }), t('intervalsEmpty')),
  ];

  // ---------------------------------------------------------------- rhythm families
  const rhythmFamilies = RHYTHM_LEVELS.flatMap((lv, level) => {
    const xs = input.trainer.filter((t) => t.kind === 'rhythmus' && t.stage === level);
    const runs = xs.reduce((s, t) => s + t.n, 0);
    const clean = xs.reduce((s, t) => s + t.correct, 0);
    return runs ? [{ level, id: lv.id, title: stageTitle(lv, lang), runs, clean, score: round(clean / runs) }] : [];
  });

  // ---------------------------------------------------------------- problem measures
  const measures = problemSpots(input, recentStart);

  // ---------------------------------------------------------------- pieces
  const pieces: PieceStatus[] = Object.entries(input.pieces)
    .filter(([, p]) => p.plays > 0)
    .map(([scoreId, p]) => {
      const runs = playsRecent.filter((a) => a.scoreId === scoreId && a.full);
      const byDay = new Map<string, AttemptFact[]>();
      for (const a of runs.filter((r) => r.tempoPct === ladderTempo(p))) byDay.set(a.day, [...(byDay.get(a.day) ?? []), a]);
      const weakDays = [...byDay.values()].filter((xs) => xs.length >= 3 && xs.filter((a) => a.clean).length / xs.length < 0.3).length;
      const kind = CURRICULUM_SCORES.get(scoreId)?.kind;
      const secure = isLearnModeGoal(scoreId) ? p.stars >= 1 : kind === 'uebung' ? p.bestCleanTempo >= LADDER[0] : p.stars >= 2;
      return {
        scoreId, title: title(input, scoreId), runs: runs.length, cleanRuns: runs.filter((a) => a.clean).length, cleanRate: runs.length ? round(runs.filter((a) => a.clean).length / runs.length) : null,
        weakDays, tempoPct: ladderTempo(p), ladderIdx: p.ladderIdx, stars: p.stars, lastPlayed: p.lastPlayed, insecure: kind !== 'technik' && !secure,
      };
    })
    .sort((a, b) => (b.lastPlayed ?? '').localeCompare(a.lastPlayed ?? '') || a.scoreId.localeCompare(b.scoreId));

  // ---------------------------------------------------------------- weak spots besides measures
  const errorTotal = input.errorClasses.filter((e) => e.cls !== 'ghost').reduce((s, e) => s + e.count, 0);
  const byClass = new Map<string, number>();
  for (const e of input.errorClasses) byClass.set(e.cls, (byClass.get(e.cls) ?? 0) + e.count);
  const errorTendencies = [...byClass.entries()]
    .filter(([cls]) => cls !== 'ghost')
    .map(([cls, count]) => ({ cls, label: playErrorClassLabel(cls, lang), count, share: errorTotal ? round(count / errorTotal) : 0 }))
    .sort((a, b) => b.count - a.count || a.cls.localeCompare(b.cls));

  // ---------------------------------------------------------------- behaviour
  const practiced = input.practiceDays.filter((d) => d.sessions > 0 && d.day <= today).sort((a, b) => a.day.localeCompare(b.day));
  const practiced28 = practiced.filter((d) => inWindow(d.day));
  let longestBreak = 0;
  for (let i = 1; i < practiced28.length; i++) longestBreak = Math.max(longestBreak, diffDays(practiced28[i].day, practiced28[i - 1].day) - 1);
  const lastPracticeDay = practiced.at(-1)?.day ?? null;
  const planDays = input.plans.filter((p) => practiced.some((d) => d.day === p.day) && p.day < today && p.items.length > 0);
  const planned = planDays.reduce((s, p) => s + p.items.length, 0);
  const kinds = new Map<string, { skipped: number; planned: number }>();
  for (const p of planDays) {
    for (const it of p.items) {
      const k = kinds.get(it.kind) ?? { skipped: 0, planned: 0 };
      k.planned++;
      if (!it.done) k.skipped++;
      kinds.set(it.kind, k);
    }
  }
  const hours = windowAttempts.map((a) => a.hour).filter((h): h is number => h !== null);
  const firstDay = practiced[0]?.day ?? null;
  const weeks = firstDay ? Math.min(4, Math.max(1, (diffDays(today, firstDay) + 1) / 7)) : 4;

  // ---------------------------------------------------------------- pace
  const fullRecent = playsRecent.filter((a) => a.full);
  const cleanRate = fullRecent.length ? fullRecent.filter((a) => a.clean).length / fullRecent.length : null;
  const lessonsRecent = input.completedLessons.filter((l) => isRecent(l.day)).length;
  const lessonWeeks = firstDay ? Math.min(2, Math.max(1, (diffDays(today, firstDay) + 1) / 7)) : 2;
  const insecure = pieces.filter((p) => p.insecure).length;
  const weakPieces = pieces.filter((p) => p.weakDays >= 2);
  let recommendation: 'slower' | 'normal' | 'faster' = 'normal';
  let reason = t('paceNormal');
  if (weakPieces.length || (cleanRate !== null && fullRecent.length >= 8 && cleanRate < 0.3)) {
    recommendation = 'slower';
    reason = weakPieces.length
      ? t('paceSlowerPiece', { title: quote(weakPieces[0].title, lang), days: weakPieces[0].weakDays })
      : t('paceSlowerRate', { pct: pct(cleanRate!), runs: fullRecent.length });
  } else if (cleanRate !== null && fullRecent.length >= 8 && cleanRate > 0.85 && practiced.filter((d) => isRecent(d.day)).length >= 4) {
    recommendation = 'faster';
    reason = t('paceFaster', { pct: pct(cleanRate), runs: fullRecent.length });
  }

  return {
    version: PROFILE_VERSION,
    day: today,
    lang,
    skills,
    rhythmFamilies,
    weakSpots: {
      measures,
      notePairs: input.wrongPairs.slice(0, 8).map((p) => ({ expected: p.expected, played: p.played, cls: p.cls, count: p.count })),
      readingNotes: input.weakNotes
        .filter((w) => w.seen >= 3 && w.correct / w.seen < 0.8)
        .slice(0, 6)
        .map((w) => ({ clef: w.clef, pitch: w.pitch, accuracy: round(w.correct / w.seen), seen: w.seen, confusedWith: w.confusedWith })),
      groups: input.groups
        .filter((g) => g.seen >= 4 && g.correct / g.seen < 0.75)
        .map((g) => ({ kind: g.kind, group: g.group, accuracy: round(g.correct / g.seen), seen: g.seen }))
        .sort((a, b) => a.accuracy - b.accuracy || a.group.localeCompare(b.group))
        .slice(0, 6),
      errorTendencies,
      hands,
    },
    behaviour: {
      usualHour: hours.length >= 3 ? Math.round(median(hours)!) : null,
      sessionMinutes: practiced28.length ? Math.round(median(practiced28.map((d) => d.seconds / 60))!) : null,
      practiceDays28: practiced28.length,
      daysPerWeek: round(practiced28.length / weeks, 1),
      lastPracticeDay,
      daysSince: lastPracticeDay ? diffDays(today, lastPracticeDay) : null,
      longestBreakDays: longestBreak,
      planAdherence: planned ? round(planDays.reduce((s, p) => s + p.items.filter((i) => i.done).length, 0) / planned) : null,
      skippedKinds: [...kinds.entries()].filter(([, k]) => k.skipped >= 2).map(([kind, k]) => ({ kind, ...k })).sort((a, b) => b.skipped - a.skipped || a.kind.localeCompare(b.kind)),
    },
    pace: { lessonsPerWeek: round(lessonsRecent / lessonWeeks, 1), cleanRate: cleanRate === null ? null : round(cleanRate), runs: fullRecent.length, insecurePieces: insecure, recommendation, reason },
    pieces,
  };
}

/** Measures that keep going wrong, worst first. Adjacent problem measures form one spot. */
export function problemSpots(input: Pick<LearnerInput, 'measures' | 'today' | 'scoreTitles' | 'lang'>, recentStart: string): ProblemSpot[] {
  const lang = input.lang ?? 'de';
  interface Acc {
    notes: number;
    errors: number;
    /** per day and mode: attempts that touched the measure (the larger of the two hands) */
    att: Map<string, number>;
    byHand: Record<Hand, number>;
    notesByHand: Record<Hand, number>;
    kinds: { wrong: number; missed: number; early: number; late: number };
    days: Map<string, { notes: number; errors: number; attempts: number }>;
    played: Set<number>;
  }
  const byScore = new Map<string, Map<number, Acc>>();
  for (const f of input.measures as MeasureFact[]) {
    if (f.day < recentStart || f.day > input.today) continue;
    const ms = byScore.get(f.scoreId) ?? new Map<number, Acc>();
    byScore.set(f.scoreId, ms);
    const a = ms.get(f.measure) ?? { notes: 0, errors: 0, att: new Map<string, number>(), byHand: { R: 0, L: 0 }, notesByHand: { R: 0, L: 0 }, kinds: { wrong: 0, missed: 0, early: 0, late: 0 }, days: new Map(), played: new Set<number>() };
    ms.set(f.measure, a);
    const errors = f.errors + f.extras;
    a.notes += f.notes;
    a.errors += errors;
    a.att.set(`${f.day}|${f.mode}`, Math.max(a.att.get(`${f.day}|${f.mode}`) ?? 0, f.attempts));
    if (f.hand) a.byHand[f.hand] += f.errors;
    if (f.hand) a.notesByHand[f.hand] += f.notes;
    a.kinds.wrong += f.wrong + f.extras;
    a.kinds.missed += f.missed;
    a.kinds.early += f.early;
    a.kinds.late += f.late;
    const d = a.days.get(f.day) ?? { notes: 0, errors: 0, attempts: 0 };
    d.notes += f.notes;
    d.errors += errors;
    d.attempts = Math.max(d.attempts, f.attempts);
    a.days.set(f.day, d);
    for (const p of f.played) a.played.add(p);
  }

  const spots: ProblemSpot[] = [];
  for (const [scoreId, ms] of byScore) {
    const bad = (m: number) => {
      const a = ms.get(m);
      if (!a || a.notes < 4 || a.errors < 3) return null;
      // one hand that keeps failing must not be hidden behind the notes the other hand gets right
      const rate = Math.max(a.errors / a.notes, ...(['R', 'L'] as Hand[]).map((h) => (a.notesByHand[h] >= 3 ? a.byHand[h] / a.notesByHand[h] : 0)));
      if (rate < 0.2) return null;
      // solved in the meantime: on the last day it was played at least twice and nearly without errors
      const last = [...a.days.entries()].sort((x, y) => y[0].localeCompare(x[0]))[0];
      if (a.days.size > 1 && last[1].attempts >= 2 && last[1].errors / Math.max(1, last[1].notes) < 0.1) return null;
      return { a, rate, lastDay: last[0] };
    };
    const used = new Set<number>();
    const candidates = [...ms.keys()].map((m) => ({ m, b: bad(m) })).filter((x): x is { m: number; b: NonNullable<ReturnType<typeof bad>> } => !!x.b).sort((x, y) => y.b.a.errors - x.b.a.errors || x.m - y.m);
    for (const { m, b } of candidates) {
      if (used.has(m)) continue;
      used.add(m);
      let from = m;
      let to = m;
      const parts = [b];
      // one neighbour that is nearly as bad joins the loop
      for (const n of [m + 1, m - 1]) {
        const nb = used.has(n) ? null : bad(n);
        if (nb && nb.a.errors >= b.a.errors * 0.5 && to - from < 1) {
          from = Math.min(from, n);
          to = Math.max(to, n);
          parts.push(nb);
          used.add(n);
        }
      }
      const r = parts.reduce((s, p) => s + p.a.byHand.R, 0);
      const l = parts.reduce((s, p) => s + p.a.byHand.L, 0);
      const hand: HandSel = r + l > 0 && l / (r + l) >= 0.7 ? 'L' : r + l > 0 && r / (r + l) >= 0.7 ? 'R' : 'both';
      // when one hand causes the trouble, the numbers are that hand's
      const notes = hand === 'both' ? parts.reduce((s, p) => s + p.a.notes, 0) : parts.reduce((s, p) => s + p.a.notesByHand[hand], 0);
      const errors = hand === 'both' ? parts.reduce((s, p) => s + p.a.errors, 0) : hand === 'L' ? l : r;
      const kinds = parts.reduce((s, p) => ({ wrong: s.wrong + p.a.kinds.wrong, missed: s.missed + p.a.kinds.missed, early: s.early + p.a.kinds.early, late: s.late + p.a.kinds.late }), { wrong: 0, missed: 0, early: 0, late: 0 });
      const top = (Object.entries(kinds) as [ProblemSpot['nature'], number][]).sort((x, y) => y[1] - x[1])[0];
      const kindTotal = kinds.wrong + kinds.missed + kinds.early + kinds.late;
      const days = new Set(parts.flatMap((p) => [...p.a.days.entries()].filter(([, d]) => d.errors > 0).map(([day]) => day)));
      const playedOf = (measure: number) => Math.min(...(ms.get(measure)?.played.size ? [...ms.get(measure)!.played] : [measure]));
      const playedFrom = playedOf(from);
      const playedTo = Math.max(playedFrom, playedOf(to));
      const sc = CURRICULUM_SCORES.get(scoreId)?.score;
      spots.push({
        scoreId, title: title(input, scoreId), fromMeasure: from, toMeasure: to, playedFrom, playedTo,
        label: sc ? measureRangeLabel(sc, playedFrom, playedTo, lang) : measureWord(from + 1, to + 1, lang),
        hand, notes, errors, errorRate: round(errors / notes), attempts: Math.max(...parts.map((p) => [...p.a.att.values()].reduce((x, y) => x + y, 0))), days: days.size,
        lastDay: parts.map((p) => p.lastDay).sort().at(-1)!, nature: kindTotal > 0 && top[1] / kindTotal >= 0.6 ? top[0] : 'mixed',
      });
    }
  }
  // recent and frequent first
  const weight = (s: ProblemSpot) => s.errors * (1 + s.days) * (diffDays(input.today, s.lastDay) <= 2 ? 1.5 : 1);
  return spots.sort((a, b) => weight(b) - weight(a) || a.scoreId.localeCompare(b.scoreId) || a.fromMeasure - b.fromMeasure).slice(0, 8);
}

/** Compact difference between two profiles: skills that moved by at least five points. */
export function profileDelta(now: LearnerProfile, before: LearnerProfile | null): { id: SkillId; label: string; from: number; to: number }[] {
  if (!before) return [];
  const old = new Map(before.skills.map((s) => [s.id, s]));
  return now.skills.flatMap((s) => {
    const o = old.get(s.id);
    if (s.score === null || !o || o.score === null || Math.abs(s.score - o.score) < 0.05) return [];
    return [{ id: s.id, label: s.label, from: o.score, to: s.score }];
  });
}
