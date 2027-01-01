// Learn mode in the plan: pieces whose goal is learn mode, and the "learn mode only" directive.
import { describe, expect, it } from 'vitest';
import { getLesson, isLearnModeGoal } from '../../src/shared/curriculum';
import { generatePlan, mergeDirectives, pieceGoalMet, refreshPlanTexts, scoreReadyForLesson, type PlanDirective, type PlanInput } from '../../src/shared/plan';
import { emptyProgress, type PieceProgress } from '../../src/shared/progress';
import { beatInBar } from '../../src/shared/score';
import { getScore } from '../../src/shared/curriculum';

const BLACK = 'u1-schwarze-tasten';
const prog = (over: Partial<PieceProgress>): PieceProgress => ({ ...emptyProgress(), ...over });
const learned = (over: Partial<PieceProgress> = {}) => prog({ plays: 5, stars: 1, learnDone: true, lastPlayed: '2026-03-02', ...over });
const base: PlanInput = { day: '2026-03-03', dailyMinutes: 20, pieces: {}, completedLessons: ['u1-haltung'], openedLessons: ['u1-haltung', BLACK], readingDue: 0 };

describe('a piece whose goal is learn mode', () => {
  it('is only the orientation piece on the black keys', () => {
    expect(isLearnModeGoal(BLACK)).toBe(true);
    expect(isLearnModeGoal('u1-c-finden')).toBe(false);
    expect(isLearnModeGoal('u2-lamm')).toBe(false);
  });

  it('is ready for its lesson and finished for the plan with the learn-mode star', () => {
    expect(scoreReadyForLesson(BLACK, learned())).toBe(true);
    expect(pieceGoalMet(BLACK, learned())).toBe(true);
    expect(scoreReadyForLesson(BLACK, prog({ plays: 3 }))).toBe(false);
    expect(pieceGoalMet(BLACK, prog({ plays: 3 }))).toBe(false);
  });

  it('leaves the rule for every other piece as it was', () => {
    expect(scoreReadyForLesson('u2-lamm', learned())).toBe(false);
    expect(scoreReadyForLesson('u2-lamm', learned({ bestCleanTempo: 60 }))).toBe(true);
  });

  it('does not count towards the backlog that holds back new material', () => {
    const pieces = { [BLACK]: learned(), 'u1-c-finden': learned(), 'own-song': learned() };
    const p = generatePlan({ ...base, completedLessons: ['u1-haltung', BLACK], pieces, extraScores: { 'own-song': 'Eigenes Lied' } });
    expect(p.items.find((i) => i.kind === 'new')?.targetScoreId).toBe('u1-weisse-tasten');
  });

  it('asks for learn mode, not for a clean metronome run, while the lesson is open', () => {
    const p = generatePlan({ ...base, pieces: { [BLACK]: prog({ plays: 2, lastPlayed: '2026-03-02' }) } });
    const notes = p.notes!.join(' ');
    expect(notes).toMatch(/Lernmodus/);
    expect(notes).not.toMatch(/Spielmodus/);
    expect(getLesson(BLACK)!.scores).toEqual([BLACK]);
  });

  it('opens in learn mode when the focus is on it, also after a refresh of the texts', () => {
    const pieces = { [BLACK]: learned() };
    const plan = generatePlan({ ...base, completedLessons: ['u1-haltung', BLACK], pieces, directives: [{ type: 'focus', scoreId: BLACK, reason: 'Fokus.' }] });
    const block = () => plan.items.find((i) => i.ref.id === BLACK)!;
    expect(block()).toMatchObject({ mode: 'learn', instruction: expect.stringMatching(/Lernmodus/) });
    expect(block().tempoPct).toBeUndefined();
    delete block().reason;
    refreshPlanTexts(plan, { pieces });
    expect(block()).toMatchObject({ mode: 'learn', instruction: expect.stringMatching(/Lernmodus/) });
    expect(block().tempoPct).toBeUndefined();
  });

  it('names the metronome, not learn mode, when a tempo directive asks for play mode', () => {
    const pieces = { [BLACK]: learned() };
    const plan = generatePlan({
      ...base, completedLessons: ['u1-haltung', BLACK], pieces,
      directives: [{ type: 'focus', scoreId: BLACK, reason: 'Fokus.' }, { type: 'tempo', scoreId: BLACK, tempoPct: 80, reason: 'Mit Puls.' }],
    });
    refreshPlanTexts(plan, { pieces });
    const block = plan.items.find((i) => i.ref.id === BLACK)!;
    expect(block).toMatchObject({ mode: 'play', tempoPct: 80, instruction: expect.stringMatching(/Metronom bei 80 %/) });
    expect(block.instruction).not.toMatch(/Lernmodus/);
  });

  it('does not pause new material because of unclean runs with the metronome', () => {
    const p = generatePlan({
      ...base, completedLessons: ['u1-haltung', BLACK], pieces: { [BLACK]: learned() }, recent: { [BLACK]: { runs: 9, cleanRuns: 0, days: 3 } },
      directives: [{ type: 'focus', scoreId: BLACK, reason: 'Fokus.' }],
    });
    expect(p.items.some((i) => i.kind === 'new')).toBe(true);
  });
});

describe('directive "learn mode only"', () => {
  const pieces = {
    'u2-lamm': learned({ lastPlayed: '2026-03-02', cleanRuns: 2 }),
    'u2-freude': learned({ lastPlayed: '2026-03-01', cleanRuns: 2 }),
  };
  const learnOnly = (scoreId: string): PlanDirective => ({ type: 'learnOnly', scoreId, reason: 'Erst ohne Metronom.' });
  const input = (...directives: PlanDirective[]): PlanInput => ({ ...base, pieces, directives });
  const item = (i: PlanInput, id: string) => generatePlan(i).items.find((x) => x.ref.id === id)!;

  it('opens the piece in learn mode without a tempo and says why', () => {
    const it_ = item(input(learnOnly('u2-lamm')), 'u2-lamm');
    expect(it_.mode).toBe('learn');
    expect(it_.tempoPct).toBeUndefined();
    expect(it_.reason).toBe('Erst ohne Metronom.');
    expect(it_.instruction).toMatch(/Lernmodus/);
    expect(it_.instruction).not.toMatch(/%/);
  });

  it('also holds for the second piece, while the focus is on another one', () => {
    const i = input({ type: 'focus', scoreId: 'u2-lamm', reason: 'Fokus.' }, learnOnly('u2-freude'));
    expect(item(i, 'u2-lamm').mode).toBe('play');
    expect(item(i, 'u2-freude').mode).toBe('learn');
  });

  it('keeps the bars of a focus on the same piece', () => {
    const i = input({ type: 'focus', scoreId: 'u2-lamm', measures: [1, 4], reason: 'Fokus.' }, learnOnly('u2-lamm'));
    expect(item(i, 'u2-lamm')).toMatchObject({ mode: 'learn', fromMeasure: 1, toMeasure: 4, reason: 'Fokus. Erst ohne Metronom.' });
  });

  it('beats a tempo for the same piece: learn mode has none', () => {
    const it_ = item(input({ type: 'tempo', scoreId: 'u2-lamm', tempoPct: 50, reason: 'Langsam.' }, learnOnly('u2-lamm')), 'u2-lamm');
    expect(it_).toMatchObject({ mode: 'learn', reason: 'Erst ohne Metronom.' });
    expect(it_.tempoPct).toBeUndefined();
  });

  it('holds for a review too', () => {
    const due = { ...pieces, 'u1-c-finden': learned({ cleanRuns: 1, bestCleanTempo: 60, reviewDue: '2026-03-01' }) };
    const it_ = item({ ...input(learnOnly('u1-c-finden')), pieces: due, dailyMinutes: 60 }, 'u1-c-finden');
    expect(it_).toMatchObject({ kind: 'review', mode: 'learn' });
    expect(it_.tempoPct).toBeUndefined();
    expect(it_.instruction).toMatch(/im Lernmodus/);
  });

  it('survives the refresh of the texts after an attempt', () => {
    const i = input(learnOnly('u2-lamm'));
    const plan = generatePlan(i);
    const before = structuredClone(plan.items.find((x) => x.ref.id === 'u2-lamm'));
    refreshPlanTexts(plan, { pieces });
    expect(plan.items.find((x) => x.ref.id === 'u2-lamm')).toEqual(before);
  });

  it('is kept per piece when rules and teacher are merged', () => {
    expect(mergeDirectives([], [learnOnly('u2-lamm'), learnOnly('u2-freude')])).toHaveLength(2);
  });
});

describe('beatInBar', () => {
  it('names the beat a note starts on, counted from 1 in its bar', () => {
    const score = getScore(BLACK)!;
    const left = score.notes.filter((n) => n.hand === 'L').sort((a, b) => a.start - b.start);
    expect(left.map((n) => beatInBar(score, n.start))).toEqual([1, 3, 1, 3, 1, 3]);
  });

  it('gives fractions for notes between the beats', () => {
    const score = { ...getScore(BLACK)! };
    expect(beatInBar(score, 4.5)).toBe(1.5);
  });
});
