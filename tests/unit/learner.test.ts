import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/shared/dates';
import {
  computeProfile, focusReason, generatorBias, isLedgerNote, mergeBias, profileDelta, ruleCheckpointFeedback, ruleDirectives, ruleSessionFeedback, ruleWeekLetter, EMPTY_BIAS,
  type AttemptFact, type LearnerInput, type MeasureFact, type SessionDigest, type TrainerFact,
} from '../../src/shared/learner';
import { emptyProgress, type PieceProgress } from '../../src/shared/progress';
import { generateSightread, sightreadParamsFor } from '../../src/shared/sightread';
import { generatePlan } from '../../src/shared/plan';
import { LESSONS, UNITS } from '../../src/shared/curriculum';

const TODAY = '2026-03-20';
const d = (ago: number) => addDays(TODAY, -ago);
const prog = (over: Partial<PieceProgress>): PieceProgress => ({ ...emptyProgress(), ...over });
const lessonsUpTo = (unitN: number) => UNITS.filter((u) => u.n <= unitN).flatMap((u) => u.lessons.map((l) => l.id));

let clock = 0;
function attempt(over: Partial<AttemptFact> & { day: string; scoreId: string }): AttemptFact {
  return {
    hour: 19, atMs: Date.parse(over.day + 'T18:00:00Z') + clock++ * 60_000, mode: 'play', hands: 'both', full: true, finished: true, tempoPct: 60, bpm: 58, clean: false, accuracy: 0.9, timingScore: 0.8,
    biasR: 5, spreadR: 40, biasL: 5, spreadL: 45, velocityStd: 12, durationMs: 60_000, noteNames: false, ...over,
  };
}
function measure(over: Partial<MeasureFact> & { day: string; scoreId: string; measure: number }): MeasureFact {
  return { mode: 'play', hand: 'L', played: [over.measure], attempts: 3, notes: 12, errors: 0, wrong: 0, missed: 0, early: 0, late: 0, extras: 0, ...over };
}
function trainer(over: Partial<TrainerFact> & Pick<TrainerFact, 'kind' | 'n' | 'correct'>): TrainerFact {
  return { recent: true, stage: 0, clef: null, medianRtMs: null, avgAccuracy: null, ...over };
}

function input(over: Partial<LearnerInput> = {}): LearnerInput {
  return {
    today: TODAY, attempts: [], measures: [], pitches: [], errorClasses: [], wrongPairs: [], trainer: [], weakNotes: [], rhythmMeanDeltaMs: null, groups: [],
    practiceDays: [], plans: [], pieces: {}, completedLessons: [], dailyMinutes: 20, weeklyGoal: 5, ...over,
  };
}

/** A learner in unit 4: "Hänschen klein" keeps breaking in measure 3 (written, index 2) in the left hand, which comes in early. */
function struggling(): LearnerInput {
  const days = [3, 2, 1];
  return input({
    attempts: [
      ...days.flatMap((ago) => [0, 1, 2].map(() => attempt({ day: d(ago), scoreId: 'u4-haenschen', biasL: -48, biasR: -6, spreadL: 62, spreadR: 30 }))),
      attempt({ day: d(1), scoreId: 'u4-haenschen', clean: true, biasL: -40 }),
      attempt({ day: d(20), scoreId: 'u2-freude', clean: true, accuracy: 1, hands: 'R', spreadR: 55, spreadL: null, biasL: null }),
      attempt({ day: d(18), scoreId: 'u2-freude', clean: true, accuracy: 1, hands: 'R', spreadR: 52, spreadL: null, biasL: null }),
      attempt({ day: d(17), scoreId: 'u2-freude', clean: true, accuracy: 1, hands: 'R', spreadR: 50, spreadL: null, biasL: null }),
    ],
    measures: [
      ...days.map((ago) => measure({ day: d(ago), scoreId: 'u4-haenschen', measure: 2, hand: 'L', notes: 9, errors: 6, early: 5, wrong: 1 })),
      ...days.map((ago) => measure({ day: d(ago), scoreId: 'u4-haenschen', measure: 2, hand: 'R', notes: 12, errors: 1, wrong: 1 })),
      ...days.map((ago) => measure({ day: d(ago), scoreId: 'u4-haenschen', measure: 0, hand: 'R', notes: 12, errors: 0 })),
      measure({ day: d(2), scoreId: 'u4-haenschen', measure: 5, hand: 'R', notes: 12, errors: 2, wrong: 2 }),
    ],
    pitches: [
      { recent: true, mode: 'play', hand: 'R', pitch: 64, notes: 60, wrong: 3 }, { recent: true, mode: 'play', hand: 'L', pitch: 48, notes: 40, wrong: 10 },
      { recent: false, mode: 'play', hand: 'R', pitch: 64, notes: 40, wrong: 8 }, { recent: true, mode: 'play', hand: 'R', pitch: 66, notes: 20, wrong: 8 },
      { recent: true, mode: 'play', hand: 'R', pitch: 60, notes: 20, wrong: 2 },
    ],
    errorClasses: [{ recent: true, cls: 'early', count: 15 }, { recent: true, cls: 'neighbour', count: 6 }, { recent: true, cls: 'accidental', count: 4 }, { recent: false, cls: 'missed', count: 5 }],
    wrongPairs: [{ expected: 65, played: 64, cls: 'neighbour', count: 4 }, { expected: 48, played: 50, cls: 'neighbour', count: 3 }, { expected: 67, played: 65, cls: 'neighbour', count: 1 }],
    trainer: [
      trainer({ kind: 'noten', clef: 'treble', n: 40, correct: 36, medianRtMs: 1400 }), trainer({ kind: 'noten', clef: 'treble', recent: false, n: 40, correct: 28, medianRtMs: 2600 }),
      trainer({ kind: 'noten', clef: 'bass', n: 30, correct: 15, medianRtMs: 3800 }),
      trainer({ kind: 'rhythmus', stage: 0, n: 6, correct: 6 }), trainer({ kind: 'rhythmus', stage: 2, n: 8, correct: 2 }),
      trainer({ kind: 'blattspiel', n: 4, correct: 1, avgAccuracy: 0.7 }), trainer({ kind: 'gehoer', n: 16, correct: 14 }), trainer({ kind: 'intervalle', n: 20, correct: 11 }),
    ],
    weakNotes: [{ clef: 'bass', pitch: 53, seen: 8, correct: 3, confusedWith: 55 }, { clef: 'treble', pitch: 65, seen: 6, correct: 4, confusedWith: 64 }, { clef: 'treble', pitch: 60, seen: 9, correct: 9, confusedWith: null }],
    groups: [{ kind: 'intervalle', group: 'int:3', seen: 10, correct: 4 }, { kind: 'intervalle', group: 'int:2', seen: 10, correct: 9 }, { kind: 'gehoer', group: 'melodie:3', seen: 8, correct: 5 }],
    practiceDays: [20, 18, 17, 3, 2, 1].map((ago) => ({ day: d(ago), seconds: 15 * 60, sessions: 4 })),
    plans: [3, 2].map((ago) => ({ day: d(ago), items: [{ kind: 'piece', done: true }, { kind: 'reading', done: false }, { kind: 'review', done: true }] })),
    pieces: {
      'u4-haenschen': prog({ stars: 1, plays: 12, learnDone: true, ladderIdx: 0, cleanRuns: 1, bestCleanTempo: 60, lastPlayed: d(1) }),
      'u2-freude': prog({ stars: 3, plays: 20, learnDone: true, ladderIdx: 4, cleanStreak: 3, cleanRuns: 12, bestCleanTempo: 100, lastPlayed: d(17) }),
    },
    completedLessons: lessonsUpTo(3).map((id) => ({ id, day: d(10) })),
  });
}

describe('learner profile', () => {
  it('is empty but well-formed without any data', () => {
    const p = computeProfile(input());
    expect(p.skills).toHaveLength(14);
    expect(p.skills.every((s) => s.score === null && s.confidence === 0 && s.trend === null && s.detail.length > 10)).toBe(true);
    expect(p.weakSpots.measures).toEqual([]);
    expect(p.behaviour).toMatchObject({ practiceDays28: 0, lastPracticeDay: null, daysSince: null, planAdherence: null, usualHour: null });
    expect(p.pace.recommendation).toBe('normal');
    // nothing is derived from nothing
    expect(ruleDirectives(p, { today: TODAY, completedLessons: [], pieces: {} })).toEqual({ directives: [], bias: EMPTY_BIAS, tips: [] });
  });

  it('scores each skill 0–1 with confidence, trend and a German sentence with the numbers', () => {
    const p = computeProfile(struggling());
    const s = Object.fromEntries(p.skills.map((x) => [x.id, x]));
    for (const x of p.skills) {
      if (x.score !== null) expect(x.score, x.id).toBeGreaterThanOrEqual(0);
      if (x.score !== null) expect(x.score, x.id).toBeLessThanOrEqual(1);
      expect(x.confidence, x.id).toBeLessThanOrEqual(1);
    }
    // treble reading got better and faster, bass reading is weak and slow
    expect(s['read-treble'].score).toBeGreaterThan(0.85);
    expect(s['read-treble'].trend).toBeGreaterThan(0.1);
    expect(s['read-treble'].detail).toMatch(/90 % der 40 Karten richtig, im Mittel 1,4 s pro Note/);
    expect(s['read-bass'].score).toBeLessThan(0.55);
    expect(s['read-bass'].trend).toBeNull();
    // black keys: fis' went wrong 8 of 20 times
    expect(s.accidentals).toMatchObject({ score: 0.6, n: 20 });
    expect(s.accidentals.detail).toMatch(/60 % der 20 schwarzen Tasten/);
    // c' is a ledger-line note for the right hand
    expect(isLedgerNote('R', 60) && isLedgerNote('L', 60) && !isLedgerNote('R', 64) && !isLedgerNote('L', 48)).toBe(true);
    expect(s.ledger).toMatchObject({ score: 0.9, n: 20 });
    // the left hand is less steady than the right, and both hands together are far from clean
    expect(s['timing-L'].score!).toBeLessThan(s['timing-R'].score!);
    expect(s['timing-L'].detail).toMatch(/eilt im Mittel um 4\d ms/);
    expect(s.coordination.score).toBeLessThan(0.6);
    expect(s.coordination.detail).toMatch(/Mit beiden Händen 10 % der 10 Durchläufe sauber/);
    expect(s.rhythm).toMatchObject({ score: 0.57, n: 14 });
    expect(s.sightread.score).toBe(0.7);
    expect(s.ear.score).toBe(0.88);
    expect(s.intervals.score).toBe(0.55);
    // "Freude" came back once after a break of two days (day −18 after day −20) and was clean
    expect(s.retention).toMatchObject({ n: 1, score: 1 });
    expect(s.tempo.score).toBe(0.6);
    expect(p.rhythmFamilies).toEqual([
      { level: 0, id: 'viertel-halbe', title: 'Viertel und Halbe', runs: 6, clean: 6, score: 1 },
      { level: 2, id: 'achtel', title: 'Achtel', runs: 8, clean: 2, score: 0.25 },
    ]);
  });

  it('finds the measure that keeps breaking, with hand, nature and the played measures for the loop', () => {
    const p = computeProfile(struggling());
    expect(p.weakSpots.measures).toHaveLength(1);
    expect(p.weakSpots.measures[0]).toMatchObject({
      scoreId: 'u4-haenschen', title: 'Hänschen klein (1. Teil)', fromMeasure: 2, toMeasure: 2, playedFrom: 2, playedTo: 2, label: 'Takt 3', hand: 'L', notes: 27, errors: 18, errorRate: 0.67,
      days: 3, lastDay: d(1), nature: 'early', attempts: 9,
    });
    expect(p.weakSpots.hands.L).toMatchObject({ tendency: 'eilt' });
    expect(p.weakSpots.hands.R.tendency).toBe('ausgeglichen');
    expect(p.weakSpots.errorTendencies[0]).toMatchObject({ cls: 'early', label: 'deutlich zu früh', count: 15, share: 0.5 });
    expect(p.weakSpots.readingNotes.map((n) => [n.clef, n.pitch, n.confusedWith])).toEqual([['bass', 53, 55], ['treble', 65, 64]]);
    expect(p.weakSpots.groups.map((g) => g.group)).toEqual(['int:3', 'melodie:3']);
  });

  it('a spot that was repaired does not come back, neighbours merge into one loop', () => {
    const base = struggling();
    // on the last day the measure was played three times without an error
    const repaired = computeProfile({ ...base, measures: [...base.measures.filter((m) => !(m.day === d(1) && m.measure === 2)), measure({ day: d(1), scoreId: 'u4-haenschen', measure: 2, hand: 'L', notes: 9, errors: 0 })] });
    expect(repaired.weakSpots.measures).toEqual([]);
    const two = computeProfile({ ...base, measures: [...base.measures, ...[3, 2, 1].map((ago) => measure({ day: d(ago), scoreId: 'u4-haenschen', measure: 3, hand: 'L', notes: 9, errors: 4, wrong: 4 }))] });
    expect(two.weakSpots.measures[0]).toMatchObject({ fromMeasure: 2, toMeasure: 3, label: 'Takt 3–4', hand: 'L', errors: 30, notes: 54 });
  });

  it('describes practice behaviour and the pace', () => {
    const p = computeProfile(struggling());
    expect(p.behaviour).toMatchObject({ practiceDays28: 6, lastPracticeDay: d(1), daysSince: 1, longestBreakDays: 13, sessionMinutes: 15, usualHour: 19, planAdherence: 0.67 });
    expect(p.behaviour.skippedKinds).toEqual([{ kind: 'reading', skipped: 2, planned: 2 }]);
    expect(p.pieces[0]).toMatchObject({ scoreId: 'u4-haenschen', runs: 10, cleanRuns: 1, weakDays: 3, tempoPct: 60, insecure: true });
    expect(p.pieces[1]).toMatchObject({ scoreId: 'u2-freude', insecure: false });
    expect(p.pace).toMatchObject({ recommendation: 'slower', insecurePieces: 1, cleanRate: 0.1, runs: 10 });
    expect(p.pace.reason).toMatch(/„Hänschen klein \(1\. Teil\)“ war an 3 Tagen kaum sauber/);
    // a learner whose runs are nearly all clean may go faster
    const many = [4, 3, 2, 1].flatMap((ago) => [0, 1, 2].map(() => attempt({ day: d(ago), scoreId: 'u2-freude', clean: true, accuracy: 1 })));
    const fast = computeProfile(input({ attempts: many, practiceDays: [4, 3, 2, 1].map((ago) => ({ day: d(ago), seconds: 900, sessions: 3 })), pieces: { 'u2-freude': prog({ plays: 12, stars: 2, learnDone: true }) } }));
    expect(fast.pace).toMatchObject({ recommendation: 'faster', cleanRate: 1 });
    expect(fast.pace.reason).toMatch(/100 % der letzten 12 Durchläufe waren sauber/);
  });

  it('measures retention with the first run after a break', () => {
    const p = computeProfile(input({
      attempts: [
        attempt({ day: d(9), scoreId: 'u2-freude', clean: true, accuracy: 1 }),
        attempt({ day: d(5), scoreId: 'u2-freude', clean: false, accuracy: 0.8 }), attempt({ day: d(5), scoreId: 'u2-freude', clean: true, accuracy: 1 }),
        attempt({ day: d(4), scoreId: 'u2-freude', clean: true, accuracy: 1 }),
        attempt({ day: d(1), scoreId: 'u2-freude', clean: true, accuracy: 1 }),
      ],
    }));
    const r = p.skills.find((s) => s.id === 'retention')!;
    // day −5 (first run unclean, 80 %) and day −1 (clean) are cold runs; day −4 is not
    expect(r.n).toBe(2);
    expect(r.score).toBe(0.74);
    expect(r.detail).toMatch(/1 von 2 ersten Durchläufen/);
  });

  it('reports what changed between two profiles', () => {
    const before = computeProfile(struggling());
    const now = structuredClone(before);
    now.skills.find((s) => s.id === 'read-bass')!.score = 0.62;
    now.skills.find((s) => s.id === 'ear')!.score = 0.9;
    expect(profileDelta(now, before)).toEqual([{ id: 'read-bass', label: 'Noten lesen im Bassschlüssel', from: before.skills.find((s) => s.id === 'read-bass')!.score, to: 0.62 }]);
    expect(profileDelta(now, null)).toEqual([]);
  });
});

describe('rules: directives, bias and tips from the profile', () => {
  const data = struggling();
  const profile = computeProfile(data);
  const ctx = { today: TODAY, completedLessons: lessonsUpTo(3), pieces: data.pieces };

  it('turns the worst spot into a focus loop with a German reason', () => {
    const out = ruleDirectives(profile, ctx);
    const focus = out.directives.find((x) => x.type === 'focus')!;
    expect(focus).toMatchObject({ type: 'focus', scoreId: 'u4-haenschen', measures: [2, 2], hands: 'L' });
    expect(focus.reason).toBe('Takt 3 in „Hänschen klein (1. Teil)“ kippt seit 3 Tagen (die Töne kommen zu früh) – heute als Schleife mit der linken Hand allein.');
    expect(focusReason({ ...profile.weakSpots.measures[0], days: 1, hand: 'both', nature: 'wrong' })).toBe('Takt 3 in „Hänschen klein (1. Teil)“: zuletzt 18 von 27 Tönen daneben (meist falsche Tasten) – heute zuerst diese Stelle als Schleife, langsam und mit beiden Händen.');
    expect(out.tips).toEqual([expect.objectContaining({ scoreId: 'u4-haenschen', measures: [3, 3], hands: 'L', text: expect.stringMatching(/^Linke Hand, Takt 3 zuerst allein in der Schleife: dort gingen zuletzt 18 von 27 Tönen daneben .*Laut mitzählen/) })]);
    // the plan for the day follows: the loop is the first piece block and carries the reason
    const plan = generatePlan({ day: TODAY, dailyMinutes: 20, pieces: data.pieces, completedLessons: ctx.completedLessons, readingDue: 0, directives: out.directives });
    expect(plan.items.find((i) => i.kind === 'piece')).toMatchObject({ ref: { id: 'u4-haenschen' }, fromMeasure: 2, toMeasure: 2, hands: 'L', reason: focus.reason });
  });

  it('slows the pace, steps back on the ladder after weak days and pauses new material after a long break', () => {
    const out = ruleDirectives(profile, ctx);
    expect(out.directives.find((x) => x.type === 'pace')).toMatchObject({ pace: 'slower' });
    // on the lowest step there is nothing to step back to
    expect(out.directives.some((x) => x.type === 'tempo')).toBe(false);
    const higher = { ...data, pieces: { ...data.pieces, 'u4-haenschen': prog({ ...data.pieces['u4-haenschen'], ladderIdx: 2 }) }, attempts: data.attempts.map((a) => ({ ...a, tempoPct: a.scoreId === 'u4-haenschen' ? 80 : a.tempoPct })) };
    const t = ruleDirectives(computeProfile(higher), { ...ctx, pieces: higher.pieces }).directives.find((x) => x.type === 'tempo')!;
    expect(t).toMatchObject({ scoreId: 'u4-haenschen', tempoPct: 70 });
    expect(t.reason).toBe('„Hänschen klein (1. Teil)“ war bei 80 % an 3 Tagen kaum sauber (1 von 10 Durchläufen) – heute eine Stufe zurück auf 70 %.');
    const later = ruleDirectives(profile, { ...ctx, today: addDays(TODAY, 9) });
    expect(later.directives.find((x) => x.type === 'pauseNew')!.reason).toBe('Nach 10 Tagen Pause heute nichts Neues: erst wieder reinkommen, dann geht es im Lernpfad weiter.');
    // the spot is too old by then to be the focus of the day
    expect(later.directives.some((x) => x.type === 'focus')).toBe(false);
  });

  it('prescribes the trainer of the weakest skill every other day – never a locked one', () => {
    const days = [TODAY, addDays(TODAY, 1)].map((today) => ruleDirectives(profile, { ...ctx, today }).directives.find((x) => x.type === 'drill'));
    const drill = days.find((x) => x)!;
    expect(days.filter((x) => x)).toHaveLength(1);
    // bass reading (below 50 %) is the weakest trained skill
    expect(drill).toMatchObject({ drill: 'noten' });
    expect(drill.reason).toMatch(/Im Bassschlüssel sitzen erst \d\d % – heute eine Runde Notenlesen\./);
    // before the first reading lesson no trainer is open
    const none = [TODAY, addDays(TODAY, 1)].flatMap((today) => ruleDirectives(profile, { ...ctx, today, completedLessons: lessonsUpTo(1) }).directives.filter((x) => x.type === 'drill'));
    expect(none.every((x) => x.type === 'drill' && x.drill === 'rhythmus')).toBe(true);
  });

  it('biases the generators towards what went wrong', () => {
    const bias = generatorBias(profile);
    // f' was confused most (in pieces and on the cards), then f in the bass, then c
    expect(bias.sightread.focusNotes).toEqual([65, 53, 48]);
    expect(bias.sightread.focusRhythms).toEqual([[0.5, 0.5, 1], [1, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]);
    expect(bias.sightread.reason).toMatch(/Heute mit Schwerpunkt: mehr f¹, f, c .* und mehr „Achtel“ \(im Rhythmus-Trainer 2 von 8 sauber\)\./);
    expect(bias.ear.focusNotes).toEqual([65]);
    expect(bias.intervals.weak).toEqual({ 'int:3': 3 });
    expect(bias.reading.focusCards).toEqual(['r:b:53', 'r:t:65']);
    // the sight-reading generator really features the notes
    const count = (focusNotes: number[]) => {
      let n = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const params = { ...sightreadParamsFor(LESSONS.map((l) => l.id), 3, seed)!, hands: 'R' as const, range: { R: [60, 67] as [number, number], L: [48, 55] as [number, number] }, focusNotes };
        n += generateSightread(params).notes.filter((x) => x.pitch === 65).length;
      }
      return n;
    };
    expect(count([65])).toBeGreaterThan(count([]) * 1.3);
    // a teacher's prescription replaces the rule's notes and keeps the rest
    const merged = mergeBias(bias, { sightread: { focusNotes: [62], reason: 'Vorgabe des Lehrers: d üben.' }, intervals: { weak: { 'akk:G7': 3 } } });
    expect(merged.sightread).toMatchObject({ focusNotes: [62], focusRhythms: bias.sightread.focusRhythms, reason: 'Vorgabe des Lehrers: d üben.' });
    expect(merged.intervals.weak).toEqual({ 'int:3': 3, 'akk:G7': 3 });
    expect(bias.sightread.focusNotes).toEqual([65, 53, 48]);
  });
});

describe('rule-based feedback (the fallback without a teacher)', () => {
  const data = struggling();
  const profile = computeProfile(data);
  const digest: SessionDigest = {
    day: TODAY, minutes: 18,
    pieces: [{ scoreId: 'u4-haenschen', title: 'Hänschen klein (1. Teil)', learnRuns: 1, playRuns: 4, fullRuns: 4, cleanRuns: 1, tempoMin: 60, tempoMax: 60, accuracy: 0.9, biasR: -5, biasL: -48, spreadR: 30, spreadL: 60, ladderTempo: 60, stars: 1 }],
    drills: [{ kind: 'noten', title: 'Notenlese-Trainer', rounds: 1, total: 12, correct: 11 }],
    spots: profile.weakSpots.measures,
    plan: { done: 2, total: 3 },
    delta: [{ id: 'read-treble', label: 'Noten lesen im Violinschlüssel', from: 0.7, to: 0.9 }],
  };

  it('writes a short session review with numbers, one main issue and a success at the end', () => {
    const f = ruleSessionFeedback(digest, profile);
    expect(f.title).toBe('Rückblick auf deine Session');
    const paragraphs = f.body.split('\n\n');
    expect(paragraphs[0]).toBe('Heute 18 Minuten geübt: „Hänschen klein (1. Teil)“ (1 Durchgang im Lernmodus, 4 ganze Durchläufe mit Metronom bei 60 %, davon 1 sauber); Notenlese-Trainer (11 von 12 Karten).');
    expect(paragraphs[1]).toBe('**Gut:** „Hänschen klein (1. Teil)“ lief einmal sauber durch (bis 60 %).');
    expect(paragraphs[2]).toMatch(/^\*\*Die wichtigste Baustelle:\*\* Takt 3 in „Hänschen klein \(1\. Teil\)“, linke Hand – 18 von 27 Tönen daneben, meist zu früh\. Beim nächsten Mal zuerst nur diese Stelle in der Schleife, linke Hand allein/);
    expect(paragraphs.at(-1)).toBe('**Zum Schluss:** Noten lesen im Violinschlüssel: von 70 % auf 90 %.');
    expect(f.tips).toEqual([expect.objectContaining({ scoreId: 'u4-haenschen', measures: [3, 3], hands: 'L' })]);
    expect(f.body.length).toBeLessThan(900);
  });

  it('still ends with something true when nothing went well, and never invents praise', () => {
    const f = ruleSessionFeedback({ ...digest, pieces: [{ ...digest.pieces[0], cleanRuns: 0, learnRuns: 0 }], drills: [], delta: [], plan: null, spots: [] }, computeProfile(input()));
    expect(f.body).toMatch(/\*\*Die wichtigste Baustelle:\*\* In „Hänschen klein \(1\. Teil\)“ eilt die linke Hand im Mittel um 48 ms/);
    expect(f.body).toMatch(/\*\*Zum Schluss:\*\* 18 Minuten konzentriert am Klavier/);
    expect(f.body).not.toMatch(/\*\*Gut:\*\*/);
    const empty = ruleSessionFeedback({ day: TODAY, minutes: 1, pieces: [], drills: [], spots: [], plan: null, delta: [] }, computeProfile(input()));
    expect(empty.body).toBe('Heute 1 Minute geübt: ohne gewertete Übung.');
  });

  it('writes the weekly letter: what improved with numbers, where it is stuck, the plan and one question', () => {
    const w = ruleWeekLetter({ from: d(11), to: d(5), practiceDays: 3, weeklyGoal: 5, minutes: 47, runs: 10, cleanRuns: 1, lessonsCompleted: ['Hände zusammen'], piecesAt80: 0 }, profile, 2);
    expect(w.title).toBe('Dein Wochenbrief');
    expect(w.body).toMatch(/^Letzte Woche hast du an 3 von 7 Tagen geübt \(Ziel: 5\), zusammen 47 Minuten\. Von 10 ganzen Durchläufen mit Metronom war 1 sauber\./);
    expect(w.body).toMatch(/\*\*Was besser geworden ist\*\*\n(- .+\n)*- Noten lesen im Violinschlüssel: \+27 Punkte auf 89 %\. 90 % der 40 Karten richtig/);
    expect(w.body).toMatch(/- 1 Lektion abgeschlossen: „Hände zusammen“\./);
    expect(w.body).toMatch(/\*\*Wo es hakt\*\*\n- Takt 3 in „Hänschen klein \(1\. Teil\)“: an 3 Tagen fehlerhaft \(18 von 27 Tönen\)\./);
    expect(w.body).toMatch(/\*\*Plan für diese Woche\*\*\n- Jede Session beginnt mit Takt 3 aus „Hänschen klein \(1\. Teil\)“ in der Schleife \(linke Hand allein\)\./);
    expect(w.body).toMatch(/Lieber 5-mal zehn Minuten/);
    expect(w.question).toMatch(/\?/);
    expect(ruleWeekLetter({ from: d(11), to: d(5), practiceDays: 3, weeklyGoal: 5, minutes: 47, runs: 0, cleanRuns: 0, lessonsCompleted: [], piecesAt80: 0 }, profile, 3).question).not.toBe(w.question);
  });

  it('compares a checkpoint with the one before', () => {
    const f = ruleCheckpointFeedback({
      day: TODAY,
      results: [
        { kind: 'piece', scoreId: 'u2-freude', title: 'Freude', done: true, tempoPct: 100, accuracy: 0.97, timing: 0.8, clean: true },
        { kind: 'blattspiel', title: 'Eine Zeile Blattspiel', done: true, accuracy: 0.75, clean: false },
        { kind: 'noten', title: 'Eine Runde Notenlesen', done: true, accuracy: 0.9, medianRtMs: 1600 },
        { kind: 'piece', scoreId: 'u2-lamm', title: 'Lamm', done: false },
      ],
      previous: { day: d(28), results: [{ kind: 'piece', scoreId: 'u2-freude', title: 'Freude', done: true, tempoPct: 80, accuracy: 0.9, clean: false }, { kind: 'noten', title: 'Eine Runde Notenlesen', done: true, accuracy: 0.9, medianRtMs: 2400 }] },
    }, profile);
    expect(f.body).toMatch(new RegExp(`^Standortbestimmung vom ${TODAY} im Vergleich zum ${d(28)}:`));
    expect(f.body).toMatch(/- „Freude“ kalt bei 100 %: 97 % der Töne richtig \(\+7 Punkte\), sauber\./);
    expect(f.body).toMatch(/- Blattspiel: 75 % der Töne getroffen\./);
    expect(f.body).toMatch(/- Notenlesen: 90 % richtig \(wie beim letzten Mal\), 1,6 s pro Note \(−0,8 s\)\./);
    expect(f.body).toMatch(/- Lamm: nicht gespielt\./);
    expect(f.body).toMatch(/Deine Stärke im Moment: .+ Am meisten zu holen ist bei: /);
  });
});
