// The hands on the practice page as data: the sentences (German and English), what the keyboard draws at each grip
// of learn mode and the simulation, the start position figure, and the simulation transport (timing, pause, steps).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import { deriveHandPlan, planEventAt } from '../../src/shared/engine/handPositions';
import { translator } from '../../src/shared/i18n/core';
import { buildEvents, type HandSel, type Score } from '../../src/shared/score';
import { handsMsg } from '../../src/web/components/Hands.i18n';
import { fingerLabel, moveText, nowText, startLines } from '../../src/web/lib/handText';
import { handsContext, lineAt, simSteps, simViews, startFigure, startViews, viewsAt } from '../../src/web/lib/handViews';
import { GLIDE_MS, HandsTransport, type TransportState } from '../../src/web/lib/handsTransport';
import { handShape, handsMode, keyPoint, laneHeight } from '../../src/web/components/Hands';

const de = translator(handsMsg, 'de');
const en = translator(handsMsg, 'en');

function ctxOf(id: string, hands: HandSel = 'both', from = 0) {
  const score = getScore(id)!;
  const plan = deriveHandPlan(score);
  const sel = { hands, fromMeasure: from };
  const events = buildEvents(score, sel);
  return { score, plan, ctx: handsContext(plan, events, hands, events[0]?.start ?? 0) };
}

const frameAtBeat = (score: Score, beat: number, hand: 'R' | 'L') => planEventAt(deriveHandPlan(score), beat)!.hands[hand]!;

describe('sentences about the hands', () => {
  it('says the moves of unit 1 in plain German and English', () => {
    const w = getScore('u1-weisse-tasten')!;
    const shift = frameAtBeat(w, 4, 'R').move;
    expect(moveText(de, shift, 'de')).toBe('Hand umsetzen: Daumen von C auf F – in der Pause');
    expect(moveText(en, shift, 'en')).toBe('Move your hand: thumb from C to F – during the rest');
    expect(moveText(de, frameAtBeat(w, 18, 'R').move, 'de')).toBe('Hand umsetzen: Mittelfinger (3) auf E, der Daumen kommt auf C – in der Pause');
    const c = getScore('u1-c-finden')!;
    expect(moveText(de, frameAtBeat(c, 2, 'R').move, 'de')).toBe('Sprung: Mittelfinger (3) aufs nächste C, eine Oktave höher – schau auf die Zwillinge');
    expect(moveText(en, frameAtBeat(c, 2, 'R').move, 'en')).toBe('Jump: middle finger (3) to the next C, one octave up – look for the twins');
    expect(moveText(de, frameAtBeat(c, 10, 'L').move, 'de')).toBe('Sprung: Mittelfinger (3) aufs nächste C, eine Oktave tiefer – schau auf die Zwillinge');
    expect(moveText(de, frameAtBeat(w, 1, 'R').move, 'de')).toBeNull();
  });

  it('names crossings and stretches', () => {
    const s = getScore('u11-c-dur-2-oktaven')!;
    expect(moveText(de, frameAtBeat(s, 1.5, 'R').move, 'de')).toBe('Daumen unter dem 3. Finger durch auf F');
    expect(moveText(en, frameAtBeat(s, 1.5, 'R').move, 'en')).toBe('Thumb under finger 3 onto F');
    expect(moveText(de, frameAtBeat(s, 9.5, 'R').move, 'de')).toBe('Mittelfinger (3) über den Daumen auf E');
    const a = getScore('u11-arpeggio-c')!;
    expect(moveText(de, frameAtBeat(a, 0.5, 'R').move, 'de')).toBe('Zeigefinger (2) streckt sich bis E – die Hand bleibt liegen');
    expect(fingerLabel(de, 5, true)).toBe('Kleiner Finger (5)');
    expect(fingerLabel(en, 1)).toBe('thumb (1)');
  });

  it('says which finger plays now and where the hands start', () => {
    const c = getScore('u1-c-finden')!;
    expect(nowText(de, 'R', frameAtBeat(c, 0, 'R'), 'de')).toBe('Rechts: Mittelfinger (3) auf c¹');
    expect(nowText(en, 'R', frameAtBeat(c, 0, 'R'), 'en')).toBe('Right: middle finger (3) on C4');
    const start = startLines(de, 'R', frameAtBeat(c, 0, 'R'), 'de');
    expect(start.head).toBe('Rechte Hand: Mittelfinger (3) auf c¹');
    expect(start.frame).toBe('Daumen auf a, kleiner Finger auf e¹.');
    expect(start.landmark).toBe('C ist die weiße Taste links neben den Zwillingen (zwei schwarze Tasten).');
    const w = getScore('u1-weisse-tasten')!;
    expect(startLines(de, 'R', frameAtBeat(w, 0, 'R'), 'de').frame).toBe('Die anderen Finger liegen daneben, bis g¹.');
  });

  it('tells G and A apart in the triplets, and D in the twins (genitive, not "von den")', () => {
    const h = getScore('u4-haenschen')!;
    const g = frameAtBeat(h, 0, 'R');
    expect(startLines(de, 'R', g, 'de').landmark).toBe('G liegt zwischen der ersten und der zweiten schwarzen Taste der Drillinge (drei schwarze Tasten).');
    expect(startLines(en, 'R', g, 'en').landmark).toBe('G lies between the first and the second black key of the triplets (three black keys).');
    const at = (pitch: number) => ({ ...g, plays: [{ ...g.plays[0], finger: 1 as const, pitch }] });
    expect(startLines(de, 'R', at(69), 'de').landmark).toBe('A liegt zwischen der zweiten und der dritten schwarzen Taste der Drillinge (drei schwarze Tasten).');
    expect(startLines(en, 'R', at(69), 'en').landmark).toBe('A lies between the second and the third black key of the triplets (three black keys).');
    expect(startLines(de, 'R', at(62), 'de').landmark).toBe('D liegt zwischen den beiden schwarzen Tasten der Zwillinge (zwei schwarze Tasten).');
    expect(startLines(de, 'R', at(66), 'de').landmark).toBe('Fis ist eine schwarze Taste der Drillinge (drei schwarze Tasten).');
    expect(startLines(de, 'R', at(65), 'de').landmark).toBe('F ist die weiße Taste links neben den Drillingen (drei schwarze Tasten).');
  });
});

describe('what the keyboard draws', () => {
  it('learn mode: start position first, then the old position with a ghost and an arrow, then the new one', () => {
    const { ctx } = ctxOf('u1-weisse-tasten');
    const start = startViews(ctx);
    expect(start).toEqual([expect.objectContaining({ hand: 'R', keys: [60, 62, 64, 65, 67], active: [1] })]);
    // grip 4 is the f after the rest: before the move the hand still lies on C, the ghost on F
    const before = viewsAt(ctx, 3, 'before')[0];
    expect(before).toMatchObject({ keys: [60, 62, 64, 65, 67], ghost: [65, 67, 69, 71, 72], arrow: { from: 60, to: 65 }, active: [1], move: 'shift' });
    const moved = viewsAt(ctx, 3, 'moved')[0];
    expect(moved).toMatchObject({ keys: [65, 67, 69, 71, 72], ghost: null, arrow: null, next: [2] });
    expect(lineAt(ctx, 3, de, 'de', 0)).toEqual({ text: 'Hand umsetzen: Daumen von C auf F – in der Pause', move: 'shift' });
    expect(lineAt(ctx, 1, de, 'de', 0)).toEqual({ text: 'Rechts: Zeigefinger (2) auf d¹', move: 'none' });
    // the next finger is not pre-marked when a move comes first
    expect(viewsAt(ctx, 2, 'moved')[0].next).toEqual([]);
  });

  it('a hand that rests is drawn quietly in its start position; only the selected hand is drawn', () => {
    const { ctx } = ctxOf('u1-c-finden');
    const views = startViews(ctx);
    expect(views.map((v) => [v.hand, v.resting, v.keys[2]])).toEqual([['R', false, 60], ['L', true, 48]]);
    const left = ctxOf('u1-c-finden', 'L').ctx;
    expect(startViews(left).map((v) => v.hand)).toEqual(['L']);
    expect(startViews(left)[0]).toMatchObject({ resting: false, active: [3] });
  });

  it('the simulation presses the fingers of the sounding keys and prepares before a move', () => {
    const { ctx } = ctxOf('u1-c-finden');
    const steps = simSteps(ctx);
    expect(steps.map((s) => [s.start, s.notes.map((n) => n.pitch), s.moves])).toEqual([
      [0, [60], false], [2, [72], true], [4, [60], true], [8, [48], false], [10, [36], true], [12, [48], true],
    ]);
    const st = (p: Partial<TransportState>): TransportState => ({ index: 0, phase: 'press', playing: true, speed: 60, total: steps.length, ended: false, sounding: [], ...p });
    expect(simViews(ctx, st({ phase: 'press', index: 1, sounding: [72] })).find((v) => v.hand === 'R')).toMatchObject({ keys: [69, 71, 72, 74, 76], pressed: [3] });
    expect(simViews(ctx, st({ phase: 'prepare', index: 1 })).find((v) => v.hand === 'R')).toMatchObject({ keys: [57, 59, 60, 62, 64], ghost: [69, 71, 72, 74, 76] });
    expect(simViews(ctx, st({ phase: 'ready' })).find((v) => v.hand === 'R')!.keys).toEqual([57, 59, 60, 62, 64]);
  });

  it('a loop that starts later shows the position of that passage', () => {
    const { ctx } = ctxOf('u1-weisse-tasten', 'both', 1);
    expect(startViews(ctx)[0].keys).toEqual([65, 67, 69, 71, 72]);
    expect(viewsAt(ctx, 0, 'before')[0].ghost ?? null).toBeNull();
  });

  it('the start figure numbers the fingers of both hands in their colours', () => {
    const { ctx } = ctxOf('u1-c-finden');
    const fig = startFigure(ctx)!;
    expect(fig.keys.filter((k) => k.hand === 'R').map((k) => [k.pitch, k.label, k.group])).toEqual([[57, '1', 1], [59, '2', 1], [60, '3', 1], [62, '4', 1], [64, '5', 1]]);
    expect(fig.keys.filter((k) => k.hand === 'L').map((k) => k.label)).toEqual(['1', '2', '3', '4', '5']);
    expect(fig.from).toBeLessThan(45);
    expect(fig.to).toBeGreaterThan(64);
  });
});

describe('hand drawing geometry', () => {
  const l = { lo: 48, whites: 15, width: 900, height: 130 };

  it('puts the finger tips on the key centres: white keys low, black keys higher up', () => {
    expect(keyPoint(l, 48)).toEqual({ x: 30, y: 130 * 0.73 });
    expect(keyPoint(l, 49).x).toBe(60);
    expect(keyPoint(l, 49).y).toBeLessThan(keyPoint(l, 48).y);
  });

  it('draws hands on wide keys and dots on narrow ones; the palm lane only with hands', () => {
    expect(handsMode(l)).toBe('hand');
    expect(laneHeight(l)).toBeGreaterThan(40);
    const narrow = { ...l, width: 300 };
    expect(handsMode(narrow)).toBe('dots');
    expect(laneHeight(narrow)).toBe(0);
    expect(handsMode({ ...l, dots: true })).toBe('dots');
  });

  it('mirrors the hands: the right thumb is on the left of the palm, the left thumb on the right', () => {
    const g = (keys: number[]) => ({ tips: keys.map((p) => keyPoint(l, p)) });
    const r = handShape(l, 'R', g([60, 62, 64, 65, 67]));
    const left = handShape(l, 'L', g([55, 53, 52, 50, 48]));
    expect(r.fingers[0].knuckle.x).toBeLessThan(r.fingers[4].knuckle.x);
    expect(left.fingers[0].knuckle.x).toBeGreaterThan(left.fingers[4].knuckle.x);
    for (const f of r.fingers) expect(f.knuckle.y).toBeGreaterThan(l.height);
  });
});

describe('simulation transport', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function setup(id = 'u1-weisse-tasten', speed = 60) {
    const { ctx, score } = ctxOf(id);
    const log: string[] = [];
    const tr = new HandsTransport(simSteps(ctx), score.tempo, { noteOn: (p) => log.push(`on ${p}`), noteOff: (p) => log.push(`off ${p}`) }, speed);
    const phases: string[] = [];
    tr.subscribe(() => {
      const s = tr.getState();
      const k = `${s.index}:${s.phase}`;
      if (phases.at(-1) !== k) phases.push(k);
    });
    return { tr, log, phases, score };
  }

  it('plays the grips in order, slower at 60 %, and prepares the move into the rest', () => {
    const { tr, log, phases, score } = setup();
    const beatMs = 60_000 / (score.tempo * 0.6);
    tr.play();
    vi.advanceTimersByTime(700);
    expect(log).toEqual(['on 60']);
    vi.advanceTimersByTime(beatMs);
    expect(log.filter((x) => x.startsWith('on'))).toEqual(['on 60', 'on 62']);
    vi.advanceTimersByTime(beatMs * 3 + GLIDE_MS);
    expect(phases).toContain('3:prepare');
    expect(phases).toContain('3:glide');
    expect(phases.indexOf('3:prepare')).toBeLessThan(phases.indexOf('3:press'));
    expect(log.filter((x) => x.startsWith('on'))).toEqual(['on 60', 'on 62', 'on 64', 'on 65']);
    vi.advanceTimersByTime(60_000);
    expect(tr.getState()).toMatchObject({ playing: false, ended: true, index: 15, sounding: [] });
    // every key that went down came up again
    expect(log.filter((x) => x.startsWith('on')).length).toBe(log.filter((x) => x.startsWith('off')).length);
  });

  it('pauses, steps back and forth, changes speed and stops without hanging notes', () => {
    const { tr, log } = setup();
    tr.play();
    vi.advanceTimersByTime(1500);
    tr.pause();
    const i = tr.getState().index;
    const n = log.length;
    vi.advanceTimersByTime(5000);
    expect(log.slice(n).every((x) => x.startsWith('off'))).toBe(true);
    expect(tr.getState()).toMatchObject({ playing: false, index: i });
    tr.step(1);
    vi.advanceTimersByTime(3000);
    expect(tr.getState()).toMatchObject({ index: i + 1, phase: 'press', playing: false });
    tr.step(-1);
    tr.step(-1);
    vi.advanceTimersByTime(3000);
    expect(tr.getState().index).toBe(Math.max(0, i - 1));
    tr.setSpeed(40);
    expect(tr.getState().speed).toBe(40);
    tr.play();
    vi.advanceTimersByTime(300);
    tr.dispose();
    const ons = log.filter((x) => x.startsWith('on')).length;
    expect(log.filter((x) => x.startsWith('off')).length).toBe(ons);
  });

  it('starts again from the beginning after the end', () => {
    const { tr } = setup('u1-c-finden');
    tr.play();
    vi.advanceTimersByTime(120_000);
    expect(tr.getState().ended).toBe(true);
    tr.play();
    expect(tr.getState()).toMatchObject({ index: 0, phase: 'ready', playing: true });
    tr.dispose();
  });
});
