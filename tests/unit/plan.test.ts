import { describe, expect, it } from 'vitest';
import {
  currentLessonId, directiveKey, DRILL_PLAN_KIND, drillOfPlanKind, drillRotation, generatePlan, mergeDirectives, mascotLine, markPlanDone, MAX_PLAN_BLOCKS, MIN_BLOCK_MINUTES, pieceGoalMet, pieceInstruction, PLAN_KIND_LABEL, refreshPlanTexts,
  scoreReadyForLesson, type PlanDirective, type PlanInput,
} from '../../src/shared/plan';
import { emptyProgress, type PieceProgress } from '../../src/shared/progress';
import { CURRICULUM_SCORES, LESSONS, UNITS, getLesson, isLearnModeGoal } from '../../src/shared/curriculum';
import { DRILL_KINDS, isDrillUnlocked } from '../../src/shared/gating';
import { earnedMilestones, mascotStage, MILESTONE_IDS, MILESTONES, MASCOT_STAGES, type MilestoneSnapshot } from '../../src/shared/milestones';

const base: PlanInput = { day: '2026-03-03', dailyMinutes: 20, pieces: {}, completedLessons: [], readingDue: 5 };
const prog = (over: Partial<PieceProgress>): PieceProgress => ({ ...emptyProgress(), ...over });
const lessonsUpTo = (unitN: number) => UNITS.filter((u) => u.n <= unitN).flatMap((u) => u.lessons.map((l) => l.id));
const kinds = (input: PlanInput) => generatePlan(input).items.map((i) => i.kind);
const total = (input: PlanInput) => generatePlan(input).items.reduce((s, i) => s + i.minutes, 0);

// a learner at the start of unit 4 with two pieces on the ladder, one piece due for review and a known technique exercise
const mid: PlanInput = {
  ...base,
  dailyMinutes: 30,
  completedLessons: lessonsUpTo(3),
  openedLessons: lessonsUpTo(3),
  pieces: {
    'u2-lamm': prog({ stars: 3, plays: 20, learnDone: true, ladderIdx: 4, cleanStreak: 3, cleanRuns: 16, bestCleanTempo: 100, reviewDue: '2026-03-01', reviewIntervalDays: 5, lastPlayed: '2026-02-24' }),
    'u2-freude': prog({ stars: 1, plays: 6, learnDone: true, ladderIdx: 1, cleanStreak: 2, cleanRuns: 5, bestCleanTempo: 70, lastPlayed: '2026-03-01' }),
    'u3-mondschein': prog({ stars: 1, plays: 4, learnDone: true, ladderIdx: 1, cleanRuns: 3, bestCleanTempo: 60, lastPlayed: '2026-02-28', reviewDue: '2026-03-20' }),
    'u2-fuenfton': prog({ stars: 2, plays: 12, learnDone: true, ladderIdx: 3, cleanRuns: 9, bestCleanTempo: 80, lastPlayed: '2026-02-27', reviewDue: '2026-03-25' }),
  },
};

describe('generatePlan', () => {
  it('starts day 1 with the lesson text, not with an exercise the learner has never seen (C4)', () => {
    const p = generatePlan(base);
    expect(p.source).toBe('auto');
    // no trainer on day 1: nothing has been explained yet, least of all reading notes
    // two short new exercises on the first day: the first units move quickly while everything is clean
    expect(p.items.map((i) => i.kind)).toEqual(['new', 'new']);
    expect(p.items.some((i) => i.ref.type === 'drill')).toBe(false);
    expect(p.items[0].ref).toEqual({ type: 'lesson', id: LESSONS[0].id });
    expect(p.items[1]).toMatchObject({ ref: { type: 'lesson', id: LESSONS[1].id }, targetScoreId: LESSONS[1].scores[0], reason: expect.stringMatching(/kurz.*sauber abgeschlossen/) });
    expect(p.items[1].instruction).toMatch(/^Lies zuerst den Text der Lektion\. Danach neu: „/);
    expect(p.items[0].instruction).toMatch(/Lies zuerst den Text/);
    expect(p.items[0].targetScoreId).toBe(LESSONS[0].scores[0]);
    expect(p.message).toMatch(/Willkommen/);
    expect(p.items.every((i) => !i.done && i.instruction.length > 10)).toBe(true);
  });

  it('never has more than four blocks and none shorter than four minutes; the minutes add up (C7)', () => {
    const rich: PlanInput = { ...mid, bossId: 'u16-elise' };
    for (const m of [10, 15, 20, 30, 45, 60]) {
      for (const input of [{ ...base, dailyMinutes: m }, { ...rich, dailyMinutes: m }]) {
        const items = generatePlan(input).items;
        expect(items.length).toBeLessThanOrEqual(MAX_PLAN_BLOCKS);
        expect(items.length).toBeLessThanOrEqual(Math.floor(m / MIN_BLOCK_MINUTES));
        expect(Math.min(...items.map((i) => i.minutes))).toBeGreaterThanOrEqual(MIN_BLOCK_MINUTES);
        expect(total(input)).toBe(m);
      }
    }
    expect(generatePlan({ ...rich, dailyMinutes: 10 }).items).toHaveLength(2);
    expect(generatePlan({ ...rich, dailyMinutes: 15 }).items).toHaveLength(3);
    expect(total({ ...base, dailyMinutes: 500 })).toBe(60);
    expect(total({ ...base, dailyMinutes: 1 })).toBe(10);
  });

  it('plans new material, the current piece on its ladder and a drill; review, second piece and warm-up take turns', () => {
    const p = generatePlan(mid);
    expect(p.items.slice(0, 3).map((i) => i.kind)).toEqual(['new', 'reading', 'piece']);
    const piece = p.items.find((i) => i.kind === 'piece')!;
    expect(piece.ref).toEqual({ type: 'score', id: 'u2-freude' });
    expect(piece).toMatchObject({ tempoPct: 70, mode: 'play' });
    expect(piece.instruction).toMatch(/noch 1 sauberer Durchlauf in Folge/);
    expect(p.items.find((i) => i.kind === 'new')!.ref).toEqual({ type: 'lesson', id: 'u4-gegenbewegung' });
    // over consecutive days the fourth block rotates: nothing is starved
    const fourth = ['2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'].map((day) => {
      const items = generatePlan({ ...mid, day }).items;
      expect(items).toHaveLength(4);
      return items.filter((i) => i.kind === 'review' || i.kind === 'warmup' || (i.kind === 'piece' && i.ref.id === 'u3-mondschein')).map((i) => i.kind)[0];
    });
    expect(new Set(fourth)).toEqual(new Set(['review', 'piece', 'warmup']));
    expect(generatePlan({ ...mid, day: '2026-03-04' }).items.find((i) => i.kind === 'warmup')?.ref.id ?? 'u2-fuenfton').toBe('u2-fuenfton');
  });

  it('puts the review last, at the highest clean ladder step and without aids (C4)', () => {
    const day = ['2026-03-03', '2026-03-04', '2026-03-05'].find((d) => generatePlan({ ...mid, day: d }).items.some((i) => i.kind === 'review'))!;
    const p = generatePlan({ ...mid, day });
    const review = p.items.at(-1)!;
    expect(review).toMatchObject({ kind: 'review', ref: { type: 'score', id: 'u2-lamm' }, tempoPct: 100, mode: 'play', aidsOff: true });
    expect(review.instruction).toMatch(/ohne Hilfen bei 100 %/);
    // a piece whose best clean run was at 70 % is reviewed at 70 %, never above its own ladder
    const low = generatePlan({ ...mid, day, pieces: { ...mid.pieces, 'u2-lamm': prog({ stars: 1, plays: 9, learnDone: true, ladderIdx: 2, cleanRuns: 6, bestCleanTempo: 75, reviewDue: '2026-03-01', reviewIntervalDays: 2, lastPlayed: '2026-02-27' }) } });
    // (now unfinished itself, it is no longer a review but may be a current piece)
    expect(low.items.filter((i) => i.kind === 'review').every((i) => (i.tempoPct ?? 0) <= 70)).toBe(true);
    const starOnly = generatePlan({ ...base, day, completedLessons: lessonsUpTo(2), pieces: { 'u2-schritte': prog({ stars: 1, plays: 3, learnDone: true, bestCleanTempo: 60, cleanRuns: 1, reviewDue: '2026-03-01', lastPlayed: '2026-02-20' }) } });
    expect(starOnly.items.find((i) => i.kind === 'review')).toMatchObject({ tempoPct: 60, aidsOff: true });
  });

  it('keeps a piece with three stars from one lucky run in the plan until its ladder is complete (C1)', () => {
    expect(pieceGoalMet('u2-lamm', prog({ stars: 3, ladderIdx: 4, cleanStreak: 1 }))).toBe(false);
    expect(pieceGoalMet('u2-lamm', prog({ stars: 2, ladderIdx: 4, cleanStreak: 3 }))).toBe(true);
    const p = generatePlan({ ...mid, pieces: { 'u2-lamm': prog({ stars: 2, plays: 12, learnDone: true, ladderIdx: 4, cleanStreak: 1, cleanRuns: 13, bestCleanTempo: 100, lastPlayed: '2026-03-02' }) } });
    expect(p.items.find((i) => i.kind === 'piece')).toMatchObject({ ref: { type: 'score', id: 'u2-lamm' }, tempoPct: 100 });
  });

  it('files reading exercises after one clean run with metronome; technique after two stars', () => {
    const uebung = [...CURRICULUM_SCORES].find(([, c]) => c.kind === 'uebung')![0];
    const technik = [...CURRICULUM_SCORES].find(([, c]) => c.kind === 'technik')![0];
    expect(pieceGoalMet(uebung, prog({ stars: 1, bestCleanTempo: 0 }))).toBe(false);
    expect(pieceGoalMet(uebung, prog({ stars: 1, bestCleanTempo: 60 }))).toBe(true);
    expect(pieceGoalMet(technik, prog({ stars: 1, bestCleanTempo: 70 }))).toBe(false);
    expect(pieceGoalMet(technik, prog({ stars: 2 }))).toBe(true);
    expect(pieceGoalMet('eigen-x', undefined)).toBe(false);
    // reading pieces (kind 'lesestueck') have the same goal as exercises; repertoire climbs the whole ladder
    expect(CURRICULUM_SCORES.get('u2-lese-1')!.kind).toBe('lesestueck');
    expect(pieceGoalMet('u2-lese-1', prog({ stars: 1, bestCleanTempo: 0 }))).toBe(false);
    expect(pieceGoalMet('u2-lese-1', prog({ stars: 1, bestCleanTempo: 60 }))).toBe(true);
    expect(pieceGoalMet('u2-lamm', prog({ stars: 1, bestCleanTempo: 60 }))).toBe(false);
    expect(pieceInstruction('u2-lese-1', prog({ stars: 1, plays: 2, learnDone: true }))).toMatch(/dieses Lesestück abgelegt/);
    expect(pieceInstruction(uebung, prog({ stars: 1, plays: 2, learnDone: true }))).toMatch(/diese Übung abgelegt/);
    // a clean reading piece does not hold back new material
    const withLese = (p: PieceProgress) => generatePlan({ ...base, completedLessons: lessonsUpTo(1), openedLessons: lessonsUpTo(1), pieces: { a: p, 'u2-lese-1': p, 'u2-lese-2': p, 'u3-lese-3': p } });
    expect(withLese(prog({ stars: 1, plays: 3, learnDone: true, bestCleanTempo: 60, lastPlayed: '2026-03-01' })).items.some((i) => i.kind === 'new')).toBe(true);
    expect(withLese(prog({ stars: 0, plays: 3, lastPlayed: '2026-03-01' })).notes!.join(' ')).toMatch(/Heute nichts Neues/);
  });

  it('runs two pieces side by side (interleaving)', () => {
    const p = generatePlan({ ...mid, dailyMinutes: 45, completedLessons: LESSONS.map((l) => l.id) });
    const pieces = p.items.filter((i) => i.kind === 'piece').map((i) => i.ref.id);
    expect(pieces).toEqual(['u2-freude', 'u3-mondschein']);
    expect(p.items.some((i) => i.kind === 'new')).toBe(false);
  });

  it('introduces one new exercise per day and names it', () => {
    const lesson = LESSONS.find((l) => l.scores.length >= 3)!;
    const before = LESSONS.slice(0, LESSONS.indexOf(lesson)).map((l) => l.id);
    const first = generatePlan({ ...base, completedLessons: before }).items.find((i) => i.kind === 'new')!;
    expect(first.targetScoreId).toBe(lesson.scores[0]);
    expect(first.instruction).toContain(`(1 von ${lesson.scores.length})`);
    // the first one is started: tomorrow's new block is the second exercise, the first has become a current piece
    const next = generatePlan({ ...base, completedLessons: before, openedLessons: [lesson.id], pieces: { [lesson.scores[0]]: prog({ plays: 3, stars: 1, learnDone: true, lastPlayed: '2026-03-02' }) } });
    const item = next.items.find((i) => i.kind === 'new')!;
    expect(item.targetScoreId).toBe(lesson.scores[1]);
    expect(item.instruction).toContain(`(2 von ${lesson.scores.length})`);
    expect(item.instruction).not.toMatch(/Lies zuerst/);
    expect(next.items.find((i) => i.kind === 'piece')!.ref.id).toBe(lesson.scores[0]);
  });

  it('pauses new material when three pieces are not secure yet, and says why (C7)', () => {
    const stueck = [...CURRICULUM_SCORES].filter(([, c]) => c.kind === 'stueck').map(([id]) => id).filter((id) => !isLearnModeGoal(id)).slice(0, 3);
    const lessonIdx = Math.max(...stueck.map((id) => LESSONS.findIndex((l) => l.scores.includes(id))));
    const pieces = Object.fromEntries(stueck.map((id, i) => [id, prog({ stars: 1, plays: 5, learnDone: true, bestCleanTempo: 60, cleanRuns: 2, lastPlayed: `2026-03-0${i + 1}` })]));
    const input: PlanInput = { ...base, dailyMinutes: 30, completedLessons: LESSONS.slice(0, lessonIdx + 1).map((l) => l.id), pieces };
    const p = generatePlan(input);
    expect(p.items.some((i) => i.kind === 'new')).toBe(false);
    expect(p.items.filter((i) => i.kind === 'piece')).toHaveLength(2);
    expect(p.notes!.join(' ')).toMatch(/Heute nichts Neues: 3 Stücke sind noch nicht sicher/);
    expect(p.message).toMatch(/gefestigt/);
    // with two of them through the 80 % step, new material comes back
    const better = { ...pieces, [stueck[0]]: prog({ ...pieces[stueck[0]], stars: 2, ladderIdx: 3 }), [stueck[1]]: prog({ ...pieces[stueck[1]], stars: 2, ladderIdx: 3 }) };
    const q = generatePlan({ ...input, pieces: better });
    expect(q.items.some((i) => i.kind === 'new')).toBe(true);
    expect(q.notes).toBeUndefined();
  });

  it('pauses new material and changes the advice when the current piece hardly ever runs clean (C7)', () => {
    const p = generatePlan({ ...mid, recent: { 'u2-freude': { runs: 8, cleanRuns: 1, days: 2 } } });
    expect(p.items.some((i) => i.kind === 'new')).toBe(false);
    expect(p.notes![0]).toMatch(/„Freude.*lief zuletzt kaum sauber/);
    expect(p.items.find((i) => i.kind === 'piece')!.instruction).toMatch(/nur 1 von 8 Durchläufen sauber.*Schleife.*eine Stufe zurück/);
    // one bad evening is not a trend
    expect(generatePlan({ ...mid, recent: { 'u2-freude': { runs: 8, cleanRuns: 1, days: 1 } } }).items.some((i) => i.kind === 'new')).toBe(true);
    expect(generatePlan({ ...mid, recent: { 'u2-freude': { runs: 3, cleanRuns: 0, days: 2 } } }).items.some((i) => i.kind === 'new')).toBe(true);
    // going well: say so
    expect(pieceInstruction('u2-freude', mid.pieces['u2-freude'], { runs: 6, cleanRuns: 6, days: 2 })).toMatch(/läuft gerade rund/);
  });

  it('explains what blocks the lesson when all its exercises are started but not yet clean', () => {
    const lesson = LESSONS.find((l) => l.scores.length >= 2)!;
    const before = LESSONS.slice(0, LESSONS.indexOf(lesson)).map((l) => l.id);
    const pieces = Object.fromEntries(lesson.scores.map((id) => [id, prog({ plays: 2, stars: 1, learnDone: true, lastPlayed: '2026-03-02' })]));
    const p = generatePlan({ ...base, completedLessons: before, openedLessons: [lesson.id], pieces });
    expect(p.items.some((i) => i.kind === 'new')).toBe(false);
    expect(p.notes!.join(' ')).toMatch(/schließt ab, sobald jede Übung einen Stern und einen sauberen Durchlauf im Spielmodus hat/);
    // never opened: the text itself becomes the block
    const unread = generatePlan({ ...base, completedLessons: before, pieces });
    expect(unread.items.find((i) => i.kind === 'new')!.instruction).toMatch(/Lies den Text/);
    expect(scoreReadyForLesson('u2-lamm', prog({ stars: 1, bestCleanTempo: 0 }))).toBe(false);
    expect(scoreReadyForLesson('u2-lamm', prog({ stars: 1, bestCleanTempo: 60 }))).toBe(true);
    expect(scoreReadyForLesson('u2-lamm', undefined)).toBe(false);
  });

  it('says what comes after a theory lesson', () => {
    const theory = LESSONS.find((l, i) => l.scores.length === 0 && LESSONS[i + 1])!;
    const p = generatePlan({ ...base, completedLessons: LESSONS.slice(0, LESSONS.indexOf(theory)).map((l) => l.id) });
    const item = p.items.find((i) => i.kind === 'new')!;
    expect(item.ref.id).toBe(theory.id);
    expect(item.reason).toContain(LESSONS[LESSONS.indexOf(theory) + 1].title);
  });

  it('warms up with a known technique exercise from the current topic, never with today’s new one', () => {
    const technik = [...CURRICULUM_SCORES].filter(([, c]) => c.kind === 'technik').map(([id]) => id);
    const first = generatePlan({ ...base, dailyMinutes: 30 });
    expect(first.items.some((i) => i.kind === 'warmup')).toBe(false);
    const pieces = Object.fromEntries(technik.slice(0, 3).map((id) => [id, prog({ plays: 5, stars: 2, learnDone: true, ladderIdx: 3, lastPlayed: '2026-03-01' })]));
    const lessonIdx = Math.max(...technik.slice(0, 3).map((id) => LESSONS.findIndex((l) => l.scores.includes(id))));
    const input: PlanInput = { ...base, dailyMinutes: 30, completedLessons: LESSONS.slice(0, lessonIdx + 1).map((l) => l.id), pieces };
    const warm = new Set(['2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'].flatMap((day) => generatePlan({ ...input, day }).items.filter((i) => i.kind === 'warmup').map((i) => i.ref.id)));
    // rotates between the two most recent technique exercises
    expect(warm).toEqual(new Set(technik.slice(1, 3)));
    const p = generatePlan(input);
    expect(p.items[0].kind).toBe(p.items.some((i) => i.kind === 'warmup') ? 'warmup' : 'new');
  });

  it('never schedules the same score twice', () => {
    const pieces: Record<string, PieceProgress> = {};
    for (const id of CURRICULUM_SCORES.keys()) pieces[id] = prog({ stars: 2, plays: 5, learnDone: true, ladderIdx: 3, bestCleanTempo: 80, cleanRuns: 9, lastPlayed: '2026-02-20', reviewDue: '2026-02-25' });
    for (const day of ['2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06']) {
      const p = generatePlan({ ...base, day, dailyMinutes: 30, pieces, completedLessons: lessonsUpTo(5), bossId: 'u16-elise' });
      const refs = p.items.filter((i) => i.ref.type === 'score').map((i) => i.ref.id);
      expect(new Set(refs).size).toBe(refs.length);
      const target = p.items.find((i) => i.kind === 'new')?.targetScoreId;
      if (target) expect(refs).not.toContain(target);
    }
  });

  it('opens the challenge as a small portion: learn mode, right hand, first four measures (C4)', () => {
    const withBoss = generatePlan({ ...base, completedLessons: lessonsUpTo(1), dailyMinutes: 30, bossId: 'u16-elise' });
    const boss = withBoss.items.find((i) => i.kind === 'boss')!;
    expect(boss).toMatchObject({ mode: 'learn', hands: 'R', fromMeasure: 0, toMeasure: 3 });
    expect(boss.tempoPct).toBeUndefined();
    expect(boss.minutes).toBeLessThanOrEqual(8);
    expect(generatePlan({ ...base, dailyMinutes: 15, bossId: 'u16-elise' }).items.some((i) => i.kind === 'boss')).toBe(false);
    expect(generatePlan({ ...base, dailyMinutes: 30, bossId: 'gibt-es-nicht' }).items.some((i) => i.kind === 'boss')).toBe(false);
  });

  const DRILL_PLAN_KINDS = Object.values(DRILL_PLAN_KIND) as string[];
  const twoWeeks = Array.from({ length: 14 }, (_x, i) => `2026-03-${String(i + 1).padStart(2, '0')}`);
  const drillsOver = (completedLessons: string[]) => twoWeeks.map((day) => generatePlan({ ...base, day, dailyMinutes: 30, completedLessons }).items.filter((i) => i.ref.type === 'drill'));
  const lessonsThrough = (id: string) => LESSONS.slice(0, LESSONS.findIndex((l) => l.id === id) + 1).map((l) => l.id);

  it('plans no trainer before its lesson: nothing on day 1, rhythm after the pulse lesson, reading only with the treble clef', () => {
    // day 1 and every day until the first lesson that opens a trainer
    expect(drillRotation([])).toEqual([]);
    expect(drillsOver([]).flat()).toEqual([]);
    // the pulse lesson opens the rhythm trainer – and only that one
    const afterPulse = lessonsThrough('u1-puls');
    expect(new Set(drillRotation(afterPulse))).toEqual(new Set(['rhythmus']));
    for (const d of drillsOver(afterPulse)) expect(d.map((i) => i.ref.id)).toEqual(['rhythmus']);
    // the reading trainer waits for the lesson on the treble clef
    const beforeClef = lessonsThrough('u2-violinschluessel').slice(0, -1);
    expect(drillRotation(beforeClef)).not.toContain('noten');
    expect(drillsOver(beforeClef).flat().some((i) => i.kind === 'reading')).toBe(false);
    expect(drillRotation(lessonsThrough('u2-violinschluessel'))).toContain('noten');
  });

  it('lets exactly the unlocked drills take turns, one a day, for all five trainers', () => {
    const stages: [string, string[]][] = [
      ['u2-violinschluessel', ['noten', 'rhythmus']],
      ['u2-schritte', ['noten', 'rhythmus', 'blattspiel', 'gehoer']],
      ['u2-terzen', ['noten', 'rhythmus', 'blattspiel', 'gehoer', 'intervalle']],
    ];
    for (const [lesson, expected] of stages) {
      const done = lessonsThrough(lesson);
      // the rotation is the gating function, nothing else
      expect(new Set(drillRotation(done)), lesson).toEqual(new Set(DRILL_KINDS.filter((k) => isDrillUnlocked(k, done))));
      expect(new Set(drillRotation(done)), lesson).toEqual(new Set(expected));
      const perDay = drillsOver(done);
      for (const d of perDay) expect(d, lesson).toHaveLength(1);
      // within two weeks every unlocked trainer had its turn, and no locked one
      expect(new Set(perDay.flat().map((i) => i.ref.id)), lesson).toEqual(new Set(expected));
    }
    // reading comes up most often once everything is open
    const all = drillsOver(lessonsUpTo(3)).flat().map((i) => i.ref.id);
    for (const k of ['rhythmus', 'intervalle', 'blattspiel', 'gehoer']) expect(all.filter((x) => x === 'noten').length).toBeGreaterThan(all.filter((x) => x === k).length);
  });

  it('names drills one way: the ref carries the DrillKind (route and recordDrill kind), the block kind follows from it', () => {
    expect(Object.keys(DRILL_PLAN_KIND).sort()).toEqual([...DRILL_KINDS].sort());
    expect(DRILL_PLAN_KIND).toEqual({ noten: 'reading', rhythmus: 'rhythm', intervalle: 'intervals', blattspiel: 'sightread', gehoer: 'ear' });
    for (const k of DRILL_KINDS) expect(drillOfPlanKind(DRILL_PLAN_KIND[k])).toBe(k);
    expect(drillOfPlanKind('piece')).toBeUndefined();
    expect(PLAN_KIND_LABEL.sightread).toBe('Blattspiel');
    expect(PLAN_KIND_LABEL.ear).toBe('Gehör');
    expect(PLAN_KIND_LABEL.intervals).toBe('Intervalle');
    for (const item of drillsOver(lessonsUpTo(3)).flat()) {
      expect(DRILL_KINDS).toContain(item.ref.id);
      expect(item.kind).toBe(DRILL_PLAN_KIND[item.ref.id as keyof typeof DRILL_PLAN_KIND]);
      expect(DRILL_PLAN_KINDS).toContain(item.kind);
    }
    // every planned drill is ticked by the kind recordDrill reports
    for (const k of DRILL_KINDS) {
      const p = generatePlan({ ...mid, completedLessons: LESSONS.map((l) => l.id), directives: [{ type: 'drill', drill: k, reason: 'x' }] });
      expect(markPlanDone(p, { type: 'drill', id: k }), k).toBe(true);
      expect(p.items.find((i) => i.ref.type === 'drill')!.done, k).toBe(true);
    }
  });

  it('tells how many reading cards are due', () => {
    const done = lessonsThrough('u2-violinschluessel');
    const reading = (readingDue: number) => twoWeeks.map((day) => generatePlan({ ...base, day, completedLessons: done, readingDue }).items.find((i) => i.kind === 'reading')).find((i) => !!i)!;
    expect(reading(1).instruction).toMatch(/^1 Karte ist fällig/);
    expect(reading(7).instruction).toMatch(/^7 Karten sind fällig/);
    expect(reading(0).instruction).not.toMatch(/fällig/);
  });

  it('is deterministic and pure', () => {
    const frozen = JSON.stringify(mid);
    expect(generatePlan(mid)).toEqual(generatePlan(mid));
    expect(JSON.stringify(mid)).toBe(frozen);
  });

  it('still produces a plan when the whole curriculum is done', () => {
    const p = generatePlan({ ...base, completedLessons: LESSONS.map((l) => l.id) });
    expect(p.items.length).toBeGreaterThanOrEqual(1);
    expect(p.items.some((i) => i.kind === 'new')).toBe(false);
    expect(total({ ...base, completedLessons: LESSONS.map((l) => l.id) })).toBe(20);
    expect(currentLessonId(LESSONS.map((l) => l.id))).toBeNull();
  });

  it('refers only to existing lessons', () => {
    const p = generatePlan({ ...base, completedLessons: lessonsUpTo(3) });
    const l = p.items.find((i) => i.kind === 'new')!;
    expect(getLesson(l.ref.id)).toBeDefined();
  });
});

describe('pace of the first units: the first song read from notation within the first week (decision 3.2)', () => {
  const SONG = 'u2-lamm';
  const days = (n: number) => Array.from({ length: n }, (_, i) => `2026-03-${String(2 + i).padStart(2, '0')}`);
  const scoresBefore = LESSONS.flatMap((l) => l.scores).indexOf(SONG);

  /** Practise day by day; `play` says how an exercise that was new today went. Returns the day (1-based) each exercise was introduced. */
  function simulate(n: number, play: (scoreId: string, day: string) => Partial<PieceProgress>, dailyMinutes = 20) {
    const pieces: Record<string, PieceProgress> = {};
    const completed: string[] = [];
    const introduced = new Map<string, number>();
    const perDay: number[] = [];
    days(n).forEach((day, i) => {
      const plan = generatePlan({ ...base, day, dailyMinutes, pieces, completedLessons: completed, openedLessons: LESSONS.map((l) => l.id) });
      expect(plan.items.length).toBeLessThanOrEqual(MAX_PLAN_BLOCKS);
      expect(plan.items.reduce((s, it) => s + it.minutes, 0)).toBe(dailyMinutes);
      const fresh = plan.items.filter((it) => it.kind === 'new' && it.targetScoreId);
      perDay.push(fresh.length);
      for (const it of fresh) {
        introduced.set(it.targetScoreId!, i + 1);
        pieces[it.targetScoreId!] = prog({ plays: 2, lastPlayed: day, firstPlayed: day, ...play(it.targetScoreId!, day) });
      }
      // a lesson closes once every exercise has a star and a clean run with the metronome
      for (const l of LESSONS) if (!completed.includes(l.id) && l.scores.length && l.scores.every((sc) => scoreReadyForLesson(sc, pieces[sc])) && LESSONS.slice(0, LESSONS.indexOf(l)).every((x) => completed.includes(x.id))) completed.push(l.id);
    });
    return { introduced, perDay, pieces };
  }
  const clean = () => ({ stars: 1 as const, learnDone: true, cleanRuns: 1, bestCleanTempo: 60 });

  it('a learner who plays everything cleanly reaches the first read song by day 5', () => {
    // nine or more short exercises stand before the song: one per day would mean day ten or later
    expect(scoresBefore).toBeGreaterThanOrEqual(9);
    const { introduced, perDay } = simulate(7, clean);
    expect(introduced.get(SONG)).toBeLessThanOrEqual(5);
    expect(perDay[0]).toBe(2);
    expect(Math.max(...perDay)).toBe(3);
    // nothing is skipped: every exercise before the song was introduced before it, in curriculum order
    const order = LESSONS.flatMap((l) => l.scores).slice(0, scoresBefore + 1);
    expect(order.every((sc) => introduced.has(sc))).toBe(true);
    expect(order.map((sc) => introduced.get(sc)!)).toEqual([...order.map((sc) => introduced.get(sc)!)].sort((a, b) => a - b));
    // also with a short daily goal
    expect(simulate(7, clean, 15).introduced.get(SONG)).toBeLessThanOrEqual(5);
  });

  it('a struggling learner is not rushed: while something is open there is one new exercise a day, then none', () => {
    // learn mode works, but no clean run with the metronome
    const { introduced, perDay } = simulate(7, () => ({ stars: 0 as const, learnDone: true, cleanRuns: 0, bestCleanTempo: 0 }));
    expect(perDay[0]).toBe(2);
    expect(perDay.slice(1).every((n) => n <= 1)).toBe(true);
    expect(introduced.has(SONG)).toBe(false);
    // one exercise that does not sit is enough to fall back to one a day
    const { perDay: mixed } = simulate(4, (sc) => (sc === LESSONS[1].scores[0] ? { stars: 0 as const, learnDone: true } : clean()));
    expect(mixed.slice(1).every((n) => n <= 1)).toBe(true);
  });

  it('after the first units it is one new exercise a day – a second short one only with the pace directive "faster"', () => {
    const done = lessonsUpTo(2);
    const pieces = Object.fromEntries(done.flatMap((id) => getLesson(id)!.scores).map((sc) => [sc, prog({ stars: 3, plays: 9, learnDone: true, ladderIdx: 4, cleanStreak: 3, cleanRuns: 6, bestCleanTempo: 100, lastPlayed: '2026-02-20', reviewDue: '2026-04-01' })]));
    const later: PlanInput = { ...base, pieces, completedLessons: done, openedLessons: done };
    const news = (p: PlanInput) => generatePlan(p).items.filter((i) => i.kind === 'new');
    expect(news(later)).toHaveLength(1);
    const fast = news({ ...later, directives: [{ type: 'pace', pace: 'faster', reason: '9 von 10 Durchläufen waren sauber – es darf zügiger weitergehen.' }] });
    expect(fast).toHaveLength(2);
    expect(fast[1].reason).toBe('9 von 10 Durchläufen waren sauber – es darf zügiger weitergehen.');
    expect(news({ ...mid, directives: [{ type: 'pace', pace: 'slower', reason: 'x' }] }).length).toBeLessThanOrEqual(1);
  });
});

describe('plan directives (extension point for the learner model and the teacher)', () => {
  const dir = (...directives: PlanDirective[]): PlanInput => ({ ...mid, directives });

  it('changes nothing without directives', () => {
    expect(generatePlan({ ...mid, directives: [] })).toEqual(generatePlan(mid));
  });

  it('focus: puts the score first among the pieces, as a passage with one hand, and shows the reason', () => {
    const p = generatePlan(dir({ type: 'focus', scoreId: 'u3-mondschein', measures: [2, 3], hands: 'R', reason: 'In Takt 3–4 gehen seit drei Tagen die meisten Töne daneben.' }));
    const piece = p.items.find((i) => i.kind === 'piece')!;
    expect(piece).toMatchObject({ ref: { type: 'score', id: 'u3-mondschein' }, fromMeasure: 2, toMeasure: 3, hands: 'R', reason: 'In Takt 3–4 gehen seit drei Tagen die meisten Töne daneben.' });
    expect(piece.instruction).toMatch(/Nur Takt 3–4, rechte Hand/);
    // a score the learner has not touched yet can be focused too; unknown scores are ignored
    expect(generatePlan(dir({ type: 'focus', scoreId: 'u2-treppauf', reason: 'Vom Lehrer.' })).items.find((i) => i.kind === 'piece')).toMatchObject({ ref: { id: 'u2-treppauf' }, mode: 'learn', reason: 'Vom Lehrer.' });
    expect(generatePlan(dir({ type: 'focus', scoreId: 'gibt-es-nicht', reason: 'x' }))).toEqual(generatePlan(mid));
    // a single measure reads naturally
    expect(generatePlan(dir({ type: 'focus', scoreId: 'u2-freude', measures: [4, 4], reason: 'x' })).items.find((i) => i.kind === 'piece')!.instruction).toMatch(/^Nur Takt 5:/);
  });

  it('tempo: overrides the ladder step for that score and shows the reason', () => {
    const p = generatePlan(dir({ type: 'tempo', scoreId: 'u2-freude', tempoPct: 60, reason: 'Die Streuung ist bei 70 % doppelt so groß wie bei 60 %.' }));
    expect(p.items.find((i) => i.ref.id === 'u2-freude')).toMatchObject({ kind: 'piece', tempoPct: 60, reason: 'Die Streuung ist bei 70 % doppelt so groß wie bei 60 %.' });
    // clamped to what the practice page offers; combined with a focus the reasons are joined
    expect(generatePlan(dir({ type: 'tempo', scoreId: 'u2-freude', tempoPct: 500, reason: 'x' })).items.find((i) => i.ref.id === 'u2-freude')!.tempoPct).toBe(150);
    const both = generatePlan(dir({ type: 'focus', scoreId: 'u3-mondschein', reason: 'Fokus.' }, { type: 'tempo', scoreId: 'u3-mondschein', tempoPct: 65, reason: 'Langsamer.' }));
    expect(both.items.find((i) => i.ref.id === 'u3-mondschein')).toMatchObject({ tempoPct: 65, reason: 'Fokus. Langsamer.' });
  });

  it('pauseNew: leaves out new material and gives the reason as a note', () => {
    const p = generatePlan(dir({ type: 'pauseNew', reason: 'Diese Woche festigen wir, was da ist.' }));
    expect(p.items.some((i) => i.kind === 'new')).toBe(false);
    expect(p.notes).toEqual(['Diese Woche festigen wir, was da ist.']);
    expect(p.items.filter((i) => i.kind === 'piece')).toHaveLength(2);
  });

  it('pace: slower pauses new material earlier, faster keeps it despite unfinished pieces', () => {
    // two insecure pieces: normally fine, with "slower" a reason to wait
    expect(generatePlan(mid).items.some((i) => i.kind === 'new')).toBe(true);
    const slow = generatePlan(dir({ type: 'pace', pace: 'slower', reason: 'Du übst gerade nur zweimal pro Woche.' }));
    expect(slow.items.some((i) => i.kind === 'new')).toBe(false);
    expect(slow.notes!.join(' ')).toContain('Du übst gerade nur zweimal pro Woche.');
    expect(generatePlan(dir({ type: 'pace', pace: 'normal', reason: 'x' })).items).toEqual(generatePlan(mid).items);
    // three insecure pieces: normally paused, "faster" continues and says why
    const three = { ...mid.pieces, 'u2-lamm': prog({ stars: 1, plays: 4, learnDone: true, bestCleanTempo: 60, cleanRuns: 1, lastPlayed: '2026-02-27' }) };
    expect(generatePlan({ ...mid, pieces: three }).items.some((i) => i.kind === 'new')).toBe(false);
    const fast = generatePlan({ ...mid, pieces: three, directives: [{ type: 'pace', pace: 'faster', reason: 'Die Stücke laufen stabil – es darf weitergehen.' }] });
    expect(fast.items.some((i) => i.kind === 'new')).toBe(true);
    expect(fast.notes).toEqual(['Die Stücke laufen stabil – es darf weitergehen.']);
  });

  it('drill: schedules the requested drill whatever the rotation says, with the reason on the item', () => {
    for (const day of ['2026-03-02', '2026-03-03', '2026-03-04']) {
      const p = generatePlan({ ...mid, day, directives: [{ type: 'drill', drill: 'rhythmus', reason: 'Du eilst in beiden Händen – Puls festigen.' }] });
      expect(p.items.filter((i) => i.ref.type === 'drill')).toHaveLength(1);
      expect(p.items.find((i) => i.ref.type === 'drill')).toMatchObject({ kind: 'rhythm', ref: { id: 'rhythmus' }, reason: 'Du eilst in beiden Händen – Puls festigen.' });
    }
    // drills from package D can be requested as well, even on a short day
    const ear = generatePlan({ ...mid, dailyMinutes: 10, directives: [{ type: 'drill', drill: 'gehoer', reason: 'x' }] });
    expect(ear.items.map((i) => i.kind)).toContain('ear');
    expect(ear.items).toHaveLength(2);
  });

  it('drill: a trainer whose lesson is still open is not scheduled – the plan says why and keeps the rotation', () => {
    // unit 3 is done; "Dur oder Moll" and the chords are far away, but the first interval stage is open – quarte/quinte is not a drill of its own
    const early: PlanInput = { ...base, dailyMinutes: 20, completedLessons: lessonsUpTo(1), pieces: {} };
    expect(isDrillUnlocked('blattspiel', early.completedLessons)).toBe(false);
    const p = generatePlan({ ...early, directives: [{ type: 'drill', drill: 'blattspiel', reason: 'Lesen braucht Menge.' }] });
    expect(p.items.some((i) => i.ref.type === 'drill' && i.ref.id === 'blattspiel')).toBe(false);
    expect(p.notes!.join(' ')).toMatch(/„Blattspiel“ war vorgesehen, ist aber noch gesperrt – wird freigeschaltet mit Lektion „.+“\. \(Lesen braucht Menge\.\)/);
    // whatever the rotation would have scheduled is still there
    expect(p.items.map((i) => [i.kind, i.ref.id])).toEqual(generatePlan(early).items.map((i) => [i.kind, i.ref.id]));
  });

  it('mergeDirectives: the teacher wins on a conflict, everything else is kept', () => {
    const rules: PlanDirective[] = [
      { type: 'focus', scoreId: 'u2-freude', measures: [4, 5], hands: 'L', reason: 'Regel: Takt 5–6 kippt.' },
      { type: 'tempo', scoreId: 'u2-freude', tempoPct: 60, reason: 'Regel: Stufe zurück.' },
      { type: 'tempo', scoreId: 'u3-mondschein', tempoPct: 60, reason: 'Regel: Mondschein zurück.' },
      { type: 'pauseNew', reason: 'Regel: nach der Pause nichts Neues.' },
      { type: 'drill', drill: 'noten', reason: 'Regel: Lesen.' },
    ];
    const teacher: PlanDirective[] = [
      { type: 'focus', scoreId: 'u2-freude', measures: [0, 1], reason: 'Lehrer: Anfang festigen.' },
      { type: 'pace', pace: 'faster', reason: 'Lehrer: es darf weitergehen.' },
    ];
    const merged = mergeDirectives(rules, teacher);
    expect(merged.map(directiveKey).sort()).toEqual(['drill', 'focus', 'pace', 'tempo:u3-mondschein']);
    expect(merged.find((d) => d.type === 'focus')).toMatchObject({ measures: [0, 1], reason: 'Lehrer: Anfang festigen.' });
    // the teacher's focus on a piece also decides its tempo; "faster" beats the rule's pause
    expect(merged.some((d) => d.type === 'tempo' && d.scoreId === 'u2-freude')).toBe(false);
    expect(merged.some((d) => d.type === 'pauseNew')).toBe(false);
    // a teacher's pause beats a rule that wants to go faster
    expect(mergeDirectives([{ type: 'pace', pace: 'faster', reason: 'r' }], [{ type: 'pauseNew', reason: 't' }]).map((d) => d.type)).toEqual(['pauseNew']);
    expect(mergeDirectives(rules, [])).toEqual(rules);
    // the merged set drives the plan: the loop comes from the teacher
    const plan = generatePlan({ ...mid, directives: merged });
    expect(plan.items.find((i) => i.kind === 'piece')).toMatchObject({ ref: { id: 'u2-freude' }, fromMeasure: 0, toMeasure: 1, reason: 'Lehrer: Anfang festigen.' });
  });
});

describe('plan bookkeeping', () => {
  it('marks drills and lessons done by reference', () => {
    const p = generatePlan({ ...base, completedLessons: ['u2-violinschluessel'], directives: [{ type: 'drill', drill: 'noten', reason: 'x' }] });
    expect(markPlanDone(p, { type: 'drill', id: 'noten' })).toBe(true);
    expect(p.items.find((i) => i.kind === 'reading')!.done).toBe(true);
    expect(markPlanDone(p, { type: 'drill', id: 'noten' })).toBe(false);
    expect(markPlanDone(p, { type: 'score', id: 'unbekannt' })).toBe(false);
    expect(markPlanDone(p, { type: 'lesson', id: LESSONS[0].id })).toBe(true);
  });

  it('ticks a piece only after a full run in the mode the block asks for (C4)', () => {
    const p = generatePlan(mid);
    const ref = { type: 'score' as const, id: 'u2-freude' };
    expect(markPlanDone(p, ref, { full: false, mode: 'play' })).toBe(false); // a one-measure loop
    expect(markPlanDone(p, ref, { full: true, mode: 'learn' })).toBe(false); // the block is on the ladder
    expect(markPlanDone(p, ref, { full: true, mode: 'play' })).toBe(true);
  });

  it('ticks "new" with a full run of the day’s new exercise, passages and the challenge with any finished attempt', () => {
    const p = generatePlan({ ...base, dailyMinutes: 30, bossId: 'u16-elise' });
    const target = p.items.find((i) => i.kind === 'new')!.targetScoreId!;
    expect(markPlanDone(p, { type: 'score', id: target }, { full: false, mode: 'learn' })).toBe(false);
    expect(markPlanDone(p, { type: 'score', id: target }, { full: true, mode: 'learn' })).toBe(true);
    expect(markPlanDone(p, { type: 'score', id: 'u16-elise' }, { full: false, mode: 'learn' })).toBe(true);
    const f = generatePlan({ ...mid, directives: [{ type: 'focus', scoreId: 'u2-freude', measures: [0, 1], reason: 'x' }] });
    expect(markPlanDone(f, { type: 'score', id: 'u2-freude' }, { full: false, mode: 'play' })).toBe(true);
  });

  it('brings the texts of an automatic plan up to date after practising (B10)', () => {
    const p = generatePlan(mid);
    const before = p.items.find((i) => i.kind === 'piece')!.instruction;
    expect(before).toMatch(/noch 1 sauberer Durchlauf/);
    const pieces = { ...mid.pieces, 'u2-freude': prog({ ...mid.pieces['u2-freude'], ladderIdx: 2, cleanStreak: 0 }) };
    expect(refreshPlanTexts(p, { pieces })).toBe(true);
    expect(p.items.find((i) => i.kind === 'piece')).toMatchObject({ tempoPct: 80 });
    expect(p.items.find((i) => i.kind === 'piece')!.instruction).toMatch(/bei 80 %: noch 3 saubere Durchläufe/);
    expect(refreshPlanTexts(p, { pieces })).toBe(false);
    // teacher plans and directive-driven tempi are left alone
    expect(refreshPlanTexts({ ...generatePlan(mid), source: 'teacher' }, { pieces })).toBe(false);
    const d = generatePlan({ ...mid, directives: [{ type: 'tempo', scoreId: 'u2-freude', tempoPct: 60, reason: 'x' }] });
    refreshPlanTexts(d, { pieces });
    expect(d.items.find((i) => i.kind === 'piece')!.tempoPct).toBe(60);
  });
});

describe('mascot lines', () => {
  const ctx = { day: '2026-03-02', firstVisit: false, planDone: false, weekMet: false, practisedYesterday: false, practisedToday: false };
  it('never guilt-trips after a rest day', () => {
    const line = mascotLine(ctx);
    expect(line).toMatch(/Pause|Ruhetage/);
    expect(line).not.toMatch(/verloren|verpasst|schade/i);
  });
  it('greets on the first visit and celebrates a finished plan', () => {
    expect(mascotLine({ ...ctx, firstVisit: true })).toBeTruthy();
    expect(mascotLine({ ...ctx, planDone: true, practisedYesterday: true, practisedToday: true })).toMatch(/geschafft|erledigt/);
  });
  it('does not talk about a pause on the very first practice day (C3)', () => {
    for (const day of ['2026-03-01', '2026-03-02', '2026-03-03']) {
      expect(mascotLine({ ...ctx, day, firstDay: true })).not.toMatch(/Pause|Ruhetage/);
      expect(mascotLine({ ...ctx, day, firstDay: true, practisedToday: true })).not.toMatch(/Pause|Ruhetage/);
      // practised yesterday: no pause either, whatever the weekday
      expect(mascotLine({ ...ctx, day, practisedYesterday: true })).not.toMatch(/Pause|Ruhetage/);
    }
  });
  it('celebrates the weekly goal on the day it is reached (C10)', () => {
    expect(mascotLine({ ...ctx, weekMet: true, goalReachedToday: true, practisedToday: true, practisedYesterday: true })).toMatch(/Wochenziel/);
  });
});

describe('milestones', () => {
  const snap: MilestoneSnapshot = {
    attempts: 0, pieces: {}, completedLessons: [], readingBestStreak: 0, readingLearnedTreble: 0, readingLearnedBass: 0, rhythmClean: false,
    dynamicsShown: false, weekGoalMet: false, weekStreak: 0, calibrated: false, customScores: 0, bossId: null,
  };
  it('has unique ids and descriptions', () => {
    expect(new Set(MILESTONE_IDS).size).toBe(MILESTONES.length);
    expect(MILESTONES.length).toBeGreaterThanOrEqual(MASCOT_STAGES[MASCOT_STAGES.length - 1].at);
  });
  it('earns nothing from nothing', () => {
    expect(earnedMilestones(snap)).toEqual([]);
  });
  it('derives musical milestones from progress', () => {
    const got = earnedMilestones({
      ...snap,
      attempts: 12,
      pieces: {
        'u2-lamm': prog({ stars: 1 }),
        'u4-haenschen': prog({ stars: 2, cleanRuns: 2 }),
        'u6-weihnachtsmann-akkorde': prog({ stars: 3, cleanRuns: 4, ladderIdx: 4, cleanStreak: 3 }),
        'u8-c-dur-zusammen': prog({ stars: 2, cleanRuns: 1 }),
        'u16-elise': prog({ stars: 3, cleanRuns: 1 }),
      },
      readingBestStreak: 30, readingLearnedTreble: 5, readingLearnedBass: 5, calibrated: true, bossId: 'u16-elise', weekGoalMet: true,
      completedLessons: lessonsUpTo(4),
    });
    expect(got).toEqual(expect.arrayContaining([
      'erster-ton', 'erster-stern', 'erster-sauberer-durchlauf', 'beide-haende', 'zieltempo', 'tempo-leiter', 'lesen-25', 'bassschluessel',
      'erstes-akkordlied', 'drei-akkorde', 'c-dur-tonleiter', 'kalibriert', 'boss', 'wochenziel', 'grundlagen',
    ]));
    expect(got).not.toContain('lesen-100');
    expect(got).not.toContain('fuenf-stuecke');
    expect(got).not.toContain('drei-monate');
    for (const id of got) expect(MILESTONE_IDS).toContain(id);
    expect(got.some((id) => MILESTONES.find((m) => m.id === id)!.teacherOnly)).toBe(false);
  });
  it('couples mascot stages to the number of milestones', () => {
    expect(mascotStage(0).stage.stage).toBe(0);
    expect(mascotStage(1)).toMatchObject({ toNext: 1 });
    expect(mascotStage(2).stage.stage).toBe(1);
    expect(mascotStage(9).stage.stage).toBe(3);
    expect(mascotStage(99).stage.stage).toBe(5);
    expect(mascotStage(99).next).toBeNull();
  });
});
