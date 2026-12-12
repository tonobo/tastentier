// Motion of the 3D hands (web/hands3d/motion.ts): everything is derived from the notes by rules. The whole timeline
// of every curriculum piece and of a generated stress piece is swept at 240 Hz – no fingertip, anchor or lift may
// jump – and the rules are checked one by one: shift, jump with an arc, letting go early, a move in a rest, thumb
// under, finger over, stretch, chords, both hands, black keys; learn mode and the demonstration ("Show me") live.

import { describe, expect, it } from 'vitest';
import '../../src/shared/curriculum';
import { getScore } from '../../src/shared/curriculum';
import { registry } from '../../src/shared/curriculum/registry';
import { deriveHandPlan } from '../../src/shared/engine/handPositions';
import { parseScoreText } from '../../src/shared/parser';
import { buildEvents, type Hand, type HandSel, type Score } from '../../src/shared/score';
import { handsContext, simSteps, type HandsContext } from '../../src/web/lib/handViews';
import type { SimPhase, TransportState } from '../../src/web/lib/handsTransport';
import {
  BLACK_TOP, buildTimeline, focusOf, gripOf, HOVER, isBlack, KEY_DIP, keyX, LiveHands, passageFocus, RULES, sampleTimeline, TIP_Y, travel,
  type HandSample, type HandsFrame,
} from '../../src/web/hands3d/motion';

function ctxOf(score: Score, hands: HandSel = 'both', fromMeasure = 0, toMeasure?: number): HandsContext {
  const plan = deriveHandPlan(score);
  const events = buildEvents(score, { hands, fromMeasure, toMeasure });
  return handsContext(plan, events, hands, events[0]?.start ?? 0);
}

const HZ = 240;
/** a step is a jump if it is > 0.12 units per 1/240 s (≈ 29 key widths/s) or > 5× its neighbours (the prototype's check) */
const LIMIT = 0.12;

/** all numbers that must be continuous, per hand: anchor, reach, lift and the five fingertips */
function channels(f: HandsFrame): number[][] {
  return f.hands.flatMap((h) => [[h.anchor, 0, 0], [0, h.lift, h.reach], ...h.tips.map((p) => [p.x, p.y, p.z])]);
}

function sweep(sampleAt: (t: number) => HandsFrame, from: number, to: number, seeks: number[] = []): string[] {
  const steps: number[] = [];
  const times: number[] = [];
  let prev: number[][] | null = null;
  for (let k = 0; from + k / HZ <= to; k++) {
    const t = from + k / HZ;
    const cur = channels(sampleAt(t));
    if (prev) {
      let worst = 0;
      cur.forEach((v, i) => {
        worst = Math.max(worst, Math.hypot(v[0] - prev![i][0], v[1] - prev![i][1], v[2] - prev![i][2]));
      });
      steps.push(worst);
      times.push(t);
    }
    prev = cur;
  }
  const bad: string[] = [];
  for (let i = 2; i < steps.length - 2; i++) {
    if (seeks.some((s) => Math.abs(times[i] - s) < 2 / HZ)) continue;
    const v = steps[i];
    const nb = Math.max(steps[i - 2], steps[i + 2], 1e-3);
    if (v > LIMIT || (v > 0.02 && v > 5 * nb)) bad.push(`t=${times[i].toFixed(3)} step=${v.toFixed(3)} neighbours=${nb.toFixed(3)}`);
  }
  return bad;
}

const sweepTimeline = (ctx: HandsContext, tempo: number) => {
  const tl = buildTimeline(ctx, tempo);
  return sweep((t) => sampleTimeline(tl, ctx, t), 0, tl.duration);
};

const hand = (f: HandsFrame, h: Hand): HandSample => f.hands.find((x) => x.hand === h)!;

// every kind of movement, both hands, chords, black keys, no finger numbers at all in the second half (like a new piece)
const STRESS = `titel: Stress
takt: 4/4
tonart: D
tempo: 100
R: d'8-1 e'-2 fis'-3 g'-1 a'-2 h'-3 cis''-4 d''-5 | d''8-5 cis''-4 h'-3 a'-2 g'-1 fis'-3 e'-2 d'-1 | <d'-1 fis' a'>4 <d'' fis'' a''>4 d''4-5 d'4-1 | es'8-2 b'-4 r4 c''4-3 c'4-3 | d'8-1 e' fis' g' d'4 <d' a' d''>4 |
L: d8-5 e-4 fis-3 g-2 a-1 h-3 cis'-2 d'-1 | d'8-1 cis'-2 h-3 a-1 g-2 fis-3 e4-4 | <d,-5 d>4 r4 <fis a d'>2 | r2 gis4-2 b,4-3 | <d a>2 d4 d'4 |
`;

describe('keyboard geometry and grips', () => {
  it('puts the keys where the scene draws them', () => {
    expect(keyX(60)).toBe(0);
    expect(keyX(62)).toBe(1);
    expect(keyX(72)).toBe(7);
    expect(keyX(21)).toBe(-23);
    expect(keyX(108)).toBe(28);
    expect(keyX(61)).toBeCloseTo(0.45);
    expect(isBlack(66)).toBe(true);
    expect(isBlack(65)).toBe(false);
  });

  it('fits the hand to the keys: right thumb left, left thumb right', () => {
    const r = gripOf('R', [60, 62, 64, 65, 67]);
    expect(r.anchor).toBe(0);
    expect(r.tips.map((p) => p.x)).toEqual([0, 1, 2, 3, 4]);
    expect(r.reach).toBe(0);
    const l = gripOf('L', [55, 53, 52, 50, 48]);
    expect(l.anchor).toBe(keyX(55));
    expect(l.tips.map((p) => p.x)).toEqual([-3, -4, -5, -6, -7]);
  });

  it('black keys: the finger lies further in and higher, and the hand goes into the keys', () => {
    const white = gripOf('R', [62, 64, 65, 67, 69]);
    const d = gripOf('R', [62, 64, 66, 67, 69]);
    expect(d.tips[2].z).toBeLessThan(white.tips[2].z - 0.8);
    expect(d.tips[2].y).toBeCloseTo(white.tips[2].y + BLACK_TOP);
    expect(d.reach).toBeLessThan(0);
    expect(d.tips[2].x).toBeCloseTo(keyX(66));
    // a thumb on a black key takes the hand in further
    expect(gripOf('R', [61, 63, 65, 66, 68]).reach).toBeLessThan(d.reach);
  });

  it('grows the time of a move with its distance and arcs a jump higher', () => {
    expect(travel(3).dur).toBeGreaterThan(travel(1).dur);
    expect(travel(7).dur).toBeGreaterThan(travel(3).dur);
    expect(travel(21).dur).toBeGreaterThan(travel(7).dur);
    expect(travel(7).arc).toBeGreaterThan(travel(4).arc);
    expect(travel(14).arc).toBeGreaterThan(travel(7).arc);
    expect(travel(0).arc).toBe(0);
    // never faster than a hand can be followed
    for (const d of [1, 3, 7, 14, 21, 35]) expect((1.5 * d) / travel(d).dur / HZ).toBeLessThan(LIMIT);
  });
});

describe('continuity', () => {
  const all = [...registry.values()].map((c) => c.score);

  it('sweeps every curriculum piece at 240 Hz without a jump', () => {
    expect(all.length).toBeGreaterThan(50);
    const failed: string[] = [];
    for (const score of all) {
      const bad = sweepTimeline(ctxOf(score), score.tempo);
      if (bad.length) failed.push(`${score.id}: ${bad.length} (${bad.slice(0, 3).join('; ')})`);
    }
    expect(failed).toEqual([]);
  });

  it('single hands and a passage of bars', () => {
    const failed: string[] = [];
    for (const score of all.filter((s) => s.notes.some((n) => n.hand === 'L') && s.notes.some((n) => n.hand === 'R')).slice(0, 25)) {
      for (const h of ['R', 'L'] as const) {
        const bad = sweepTimeline(ctxOf(score, h, 1), score.tempo);
        if (bad.length) failed.push(`${score.id} ${h}: ${bad[0]}`);
      }
    }
    expect(failed).toEqual([]);
  });

  it('a stress piece: every kind of movement, chords, black keys, both hands, notes without finger numbers', () => {
    const score = parseScoreText(STRESS, { id: 'stress' });
    const plan = deriveHandPlan(score);
    const kinds = new Set(plan.events.flatMap((e) => plan.hands.map((h) => e.hands[h]!.move.kind)));
    for (const k of ['shift', 'jump', 'thumb-under', 'finger-over', 'start', 'none']) expect(kinds, k).toContain(k);
    expect(plan.events.some((e) => e.hands.R!.plays.some((p) => p.source !== 'score'))).toBe(true);
    expect(sweepTimeline(ctxOf(score), score.tempo)).toEqual([]);
    expect(sweepTimeline(ctxOf(score), score.tempo * 0.4)).toEqual([]);
  });

  function randomPiece(tempo: number, value: 4 | 16): Score {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const names = ['c', 'd', 'e', 'f', 'g', 'a', 'h', 'cis', 'es', 'fis', 'as', 'b'];
    const n = value === 4 ? 4 : 16;
    const bar = (oct: string) => Array.from({ length: n }, () => (rnd() < 0.15 ? `r${value}` : `${names[Math.floor(rnd() * names.length)]}${rnd() < 0.3 ? oct + "'" : oct}${value}`)).join(' ');
    const src = `tempo: ${tempo}\nR: ${Array.from({ length: 24 }, () => bar("'")).join(' | ')} |\nL: ${Array.from({ length: 24 }, () => bar('')).join(' | ')} |\n`;
    return parseScoreText(src, { id: 'random' });
  }

  it('a generated piece of random notes without any finger number', () => {
    const score = randomPiece(60, 4);
    expect(score.notes.every((n) => !n.finger)).toBe(true);
    expect(sweepTimeline(ctxOf(score), score.tempo)).toEqual([]);
  });

  it('music no hand could play (random sixteenths over two octaves): fast, but the hands never teleport', () => {
    const score = randomPiece(120, 16);
    const ctx = ctxOf(score);
    const tl = buildTimeline(ctx, score.tempo);
    let prev: number[][] | null = null;
    let worst = 0;
    for (let t = 0; t <= tl.duration; t += 1 / HZ) {
      const cur = channels(sampleTimeline(tl, ctx, t));
      if (prev) cur.forEach((v, i) => (worst = Math.max(worst, Math.hypot(v[0] - prev![i][0], v[1] - prev![i][1], v[2] - prev![i][2]))));
      prev = cur;
    }
    // an octave in a sixteenth at this tempo is 56 keys per second: the way is still travelled, never skipped
    expect(worst).toBeLessThan(1);
  });
});

describe('the rules, one by one', () => {
  it('a shift in a rest uses the rest: the hand is there before the key goes down and nothing is cut short', () => {
    // unit 1: c d e, rest, then the thumb goes from C to F
    const score = getScore('u1-weisse-tasten')!;
    const ctx = ctxOf(score);
    const tl = buildTimeline(ctx, score.tempo);
    const i = ctx.events.findIndex((e) => e.start === 4);
    const T = tl.onsets[i];
    const spb = 60 / score.tempo;
    const before = hand(sampleTimeline(tl, ctx, tl.onsets[i - 1] + 0.1), 'R');
    expect(before.anchor).toBe(0);
    // the e before the rest sounds its full length
    expect(hand(sampleTimeline(tl, ctx, tl.onsets[i - 1] + 0.9 * spb), 'R').active).toEqual([3]);
    const there = hand(sampleTimeline(tl, ctx, T - 0.04), 'R');
    expect(there.anchor).toBeCloseTo(3);
    expect(there.lift).toBeCloseTo(0, 5);
    const mid = hand(sampleTimeline(tl, ctx, T - RULES.arriveBefore - 0.3), 'R');
    expect(mid.anchor).toBeGreaterThan(0.2);
    expect(mid.anchor).toBeLessThan(2.8);
    expect(mid.lift).toBeGreaterThan(0.3);
    // the thumb presses f: down on the key, the key goes down
    const down = hand(sampleTimeline(tl, ctx, T + 0.15), 'R');
    expect(down.active).toEqual([1]);
    expect(down.tips[0].y).toBeCloseTo(TIP_Y - KEY_DIP);
    expect(down.tips[0].x).toBeCloseTo(3);
    expect(down.keysDown).toEqual([[65, 1]]);
    expect(down.tips[1].y).toBeCloseTo(TIP_Y + HOVER);
  });

  it('a jump arcs higher than a shift and lets go early to arrive in time', () => {
    // "Find every C": c¹ – c² – c¹ with finger 3, half notes without a rest
    const score = getScore('u1-c-finden')!;
    const ctx = ctxOf(score);
    const tl = buildTimeline(ctx, score.tempo);
    const T = tl.onsets[1];
    const spb = 60 / score.tempo;
    let top = 0;
    let lifted = 0;
    for (let t = tl.onsets[0]; t < T; t += 1 / HZ) {
      const s = hand(sampleTimeline(tl, ctx, t), 'R');
      top = Math.max(top, s.lift);
      if (s.lift > 0.01 && !lifted) lifted = t;
    }
    expect(top).toBeGreaterThan(1.5);
    expect(top).toBeGreaterThan(travel(3).arc * 2);
    // the half note would sound until the next onset: the finger leaves it when the jump starts
    expect(lifted).toBeLessThan(T - 0.5);
    expect(hand(sampleTimeline(tl, ctx, lifted + 0.15), 'R').active).toEqual([]);
    expect(hand(sampleTimeline(tl, ctx, tl.onsets[0] + 0.3 * spb), 'R').active).toEqual([3]);
    const landed = hand(sampleTimeline(tl, ctx, T + 0.1), 'R');
    expect(landed.tips[2].x).toBeCloseTo(7);
    expect(landed.active).toEqual([3]);
  });

  const scale = parseScoreText("tempo: 72\nR: c'4-1 d'-2 e'-3 f'-1 | g'-2 a'-3 h'-4 c''-5 | c''4-5 h'-4 a'-3 g'-2 | f'-1 e'-3 d'-2 c'-1 |", { id: 'scale' });

  it('thumb under: the hand barely moves while the finger holds, the thumb travels under it, then the hand glides', () => {
    const ctx = ctxOf(scale);
    const tl = buildTimeline(ctx, scale.tempo);
    expect(ctx.plan.events[3].hands.R!.move.kind).toBe('thumb-under');
    const T = tl.onsets[3];
    // just before the thumb plays f: finger 3 still holds e, the hand has hardly moved, the thumb is almost on f
    const s = hand(sampleTimeline(tl, ctx, T - 0.06), 'R');
    expect(s.active).toEqual([3]);
    expect(s.anchor).toBeLessThan(0.6);
    expect(s.tips[0].x).toBeGreaterThan(2.7);
    expect(s.tips[2].x).toBeCloseTo(2);
    expect(s.crossing).toBe('thumb-under');
    expect(s.ghost).toBeGreaterThan(0.8);
    // on its way the thumb goes under the palm (towards the player)
    const mid = hand(sampleTimeline(tl, ctx, (tl.onsets[2] + 0.25 * (T - tl.onsets[2]) + T) / 2), 'R');
    expect(mid.tips[0].z).toBeGreaterThan(gripOf('R', [60, 62, 64, 65, 67]).tips[0].z + 0.3);
    // once it has landed the hand glides after it
    const after = hand(sampleTimeline(tl, ctx, T + 0.03 + RULES.settleTime + 0.02), 'R');
    expect(after.anchor).toBeCloseTo(3);
    expect(after.ghost).toBeCloseTo(0, 2);
    expect(after.tips.map((p) => Math.round(p.x))).toEqual([3, 4, 5, 6, 7]);
  });

  it('finger over: the thumb holds its key while the finger crosses over it, then the thumb comes out', () => {
    const ctx = ctxOf(scale);
    const tl = buildTimeline(ctx, scale.tempo);
    const i = ctx.plan.events.findIndex((e) => e.hands.R!.move.kind === 'finger-over');
    expect(i).toBe(13);
    const T = tl.onsets[i];
    const s = hand(sampleTimeline(tl, ctx, T - 0.06), 'R');
    // the thumb still on f, finger 3 over e
    expect(s.active).toEqual([1]);
    expect(s.tips[0].x).toBeCloseTo(3);
    expect(s.tips[2].x).toBeCloseTo(2, 1);
    const cross = hand(sampleTimeline(tl, ctx, T - 0.3), 'R');
    expect(cross.tips[2].y).toBeGreaterThan(TIP_Y + HOVER + 0.3);
    const after = hand(sampleTimeline(tl, ctx, T + 0.03 + RULES.settleTime + 0.02), 'R');
    expect(after.tips.map((p) => Math.round(p.x))).toEqual([0, 1, 2, 3, 4]);
    expect(after.anchor).toBeCloseTo(0);
  });

  it('stretch: only the finger reaches, the hand stays', () => {
    // the broken C major triad: c e g c' with 1 2 3 5, the hand opens finger by finger
    const score = getScore('u11-arpeggio-c')!;
    const ctx = ctxOf(score, 'R');
    expect(ctx.plan.events.slice(1, 4).map((e) => e.hands.R!.move.kind)).toEqual(['stretch', 'stretch', 'stretch']);
    const tl = buildTimeline(ctx, score.tempo);
    const first = hand(sampleTimeline(tl, ctx, tl.onsets[0] + 0.05), 'R');
    const s = hand(sampleTimeline(tl, ctx, tl.onsets[3] + 0.1), 'R');
    expect(s.keys).toEqual([60, 64, 67, 69, 72]);
    // an octave under the hand: it opens around the thumb, which stays on c
    expect(Math.abs(s.anchor - first.anchor)).toBeLessThan(2);
    expect(s.tips[0].x).toBe(0);
    expect(s.tips[4].x).toBeCloseTo(7);
    let top = 0;
    for (let t = tl.onsets[0]; t < tl.onsets[3]; t += 1 / HZ) top = Math.max(top, hand(sampleTimeline(tl, ctx, t), 'R').lift);
    expect(top).toBe(0);
  });

  it('chords press several fingers; both hands move on their own tracks', () => {
    const score = parseScoreText("tempo: 80\nR: <c'-1 e' g'>2 r2 | c''2-1 r2 |\nL: c2-5 <c e g>2 | c1 |", { id: 'chords' });
    const ctx = ctxOf(score);
    const tl = buildTimeline(ctx, score.tempo);
    const a = sampleTimeline(tl, ctx, tl.onsets[0] + 0.2);
    expect(hand(a, 'R').active).toEqual([1, 3, 5]);
    expect(hand(a, 'R').keysDown.map((k) => k[0]).sort()).toEqual([60, 64, 67]);
    expect(hand(a, 'L').active).toEqual([5]);
    const b = sampleTimeline(tl, ctx, tl.onsets[1] + 0.2);
    expect(hand(b, 'L').active).toEqual([1, 3, 5]);
    expect(hand(b, 'R').active).toEqual([]);
    // the right hand jumps an octave while the left one stays
    const c = sampleTimeline(tl, ctx, tl.onsets[2] + 0.2);
    expect(hand(c, 'R').anchor).toBeCloseTo(7);
    expect(hand(c, 'L').anchor).toBeCloseTo(hand(a, 'L').anchor);
    expect(focusOf(c.hands).span).toBeGreaterThan(focusOf(a.hands).span);
    expect(focusOf([hand(c, 'R')]).side).toBe(1);
    expect(passageFocus(ctx).span).toBeGreaterThan(20);
  });

  it('a pressed black key: the fingertip is on the higher key, further in', () => {
    const score = parseScoreText("tonart: D\ntempo: 80\nR: d'4-1 e'-2 fis'-3 g'-4 |", { id: 'black' });
    const ctx = ctxOf(score);
    const tl = buildTimeline(ctx, score.tempo);
    const s = hand(sampleTimeline(tl, ctx, tl.onsets[2] + 0.2), 'R');
    expect(s.active).toEqual([3]);
    expect(s.tips[2].x).toBeCloseTo(keyX(66));
    expect(s.tips[2].y).toBeGreaterThan(BLACK_TOP);
    expect(s.tips[2].z).toBeLessThan(0.5);
    expect(s.reach).toBeLessThan(0);
  });
});

describe('live: learn mode and the demonstration', () => {
  it('learn mode follows the learner: tap, next grip, the move before a change of position; always continuous', () => {
    const score = getScore('u1-weisse-tasten')!;
    const ctx = ctxOf(score);
    const live = new LiveHands(ctx);
    expect(live.state()).toEqual([{ hand: 'R', keys: [60, 62, 64, 65, 67], cue: [1], crossing: null }]);
    // the learner plays a note every 0.35 s (faster than the moves take: they are interrupted and still continuous)
    let t = 0;
    let index = 0;
    live.learn(0, 0, true);
    const bad = sweep((now) => {
      while (now >= t + 0.35 && index < ctx.events.length) {
        t += 0.35;
        index++;
        live.learn(t, index, true);
      }
      return live.sample(now);
    }, 0, 0.35 * (ctx.events.length + 3));
    expect(bad).toEqual([]);

    const again = new LiveHands(ctx);
    again.learn(0, 0, true);
    again.learn(1, 1, true);
    // the thumb taps the c the learner played, finger 2 is next
    expect(again.sample(1.08).hands[0].active).toEqual([1]);
    expect(again.state()[0].cue).toEqual([2]);
    again.learn(2, 2, true);
    again.learn(3, 3, true);
    // before the f: the hand travels to the F position by itself (no key is needed for it)
    expect(again.state()[0]).toMatchObject({ keys: [65, 67, 69, 71, 72], cue: [1] });
    const mid = again.sample(3 + RULES.tapThenMove + 0.3).hands[0];
    expect(mid.lift).toBeGreaterThan(0.2);
    expect(mid.moving).toBe(true);
    const done = again.sample(5).hands[0];
    expect(done.anchor).toBeCloseTo(3);
    expect(done.moving).toBe(false);
    // the run ends: back to the start position
    again.learn(6, 0, false);
    expect(again.state()[0]).toMatchObject({ keys: [60, 62, 64, 65, 67], cue: [1] });
    expect(again.sample(8).hands[0].anchor).toBe(0);
  });

  /** the states a transport goes through, with the timing of lib/handsTransport.ts */
  function simulate(ctx: HandsContext, tempo: number, speed: number): { t: number; s: TransportState }[] {
    const steps = simSteps(ctx);
    const out: { t: number; s: TransportState }[] = [];
    const beat = 60 / ((tempo * speed) / 100);
    let t = 0;
    const push = (index: number, phase: SimPhase, sounding: number[]) => out.push({ t, s: { index, phase, playing: true, speed, total: steps.length, ended: false, sounding } });
    push(0, 'ready', []);
    t += 0.7;
    steps.forEach((step, i) => {
      const pitches = step.notes.map((n) => n.pitch);
      if (step.moves) {
        push(i, 'prepare', i > 0 ? steps[i - 1].notes.map((n) => n.pitch) : []);
        t += 0.75;
        push(i, 'glide', []);
        t += 0.65;
      }
      push(i, 'press', pitches);
      const next = steps[i + 1];
      const len = Math.max(...step.notes.map((n) => n.dur)) * beat;
      const gap = next ? (next.start - step.start) * beat : len;
      const wait = next?.moves ? Math.min(gap, len) : gap;
      if (len * 0.92 < wait) {
        t += len * 0.92;
        push(i, 'press', []);
        t += wait - len * 0.92;
      } else t += wait;
    });
    return out;
  }

  it('"Show me" follows the transport: prepare, glide, press – for every curriculum piece without a jump', () => {
    const failed: string[] = [];
    for (const score of [...registry.values()].map((c) => c.score).slice(0, 40).concat(parseScoreText(STRESS, { id: 'stress' }))) {
      const ctx = ctxOf(score);
      const states = simulate(ctx, score.tempo, 80);
      const live = new LiveHands(ctx);
      let k = 0;
      const bad = sweep((now) => {
        while (k < states.length && states[k].t <= now) live.sim(states[k].t, states[k++].s, 60 / (score.tempo * 0.8));
        return live.sample(now);
      }, 0, states[states.length - 1].t + 2);
      if (bad.length) failed.push(`${score.id}: ${bad.length} (${bad.slice(0, 3).join('; ')})`);
    }
    expect(failed).toEqual([]);
  });

  it('"Show me": the keys go down with the sound, the hand is in place before the press, pausing keeps it', () => {
    const score = getScore('u1-weisse-tasten')!;
    const ctx = ctxOf(score);
    const live = new LiveHands(ctx);
    const st = (index: number, phase: SimPhase, sounding: number[] = [], playing = true): TransportState => ({ index, phase, playing, speed: 60, total: ctx.events.length, ended: false, sounding });
    live.sim(0, st(0, 'ready'));
    live.sim(0.7, st(0, 'press', [60]));
    expect(live.sample(0.9).hands[0].active).toEqual([1]);
    expect(live.sample(0.9).hands[0].keysDown).toEqual([[60, 1]]);
    live.sim(1.5, st(0, 'press', []));
    expect(live.sample(1.7).hands[0].active).toEqual([]);
    live.sim(2, st(1, 'press', [62]));
    live.sim(3, st(2, 'press', [64]));
    // the shift to F: paused during "prepare" the hand stays on C
    live.sim(4, st(3, 'prepare', [64]));
    expect(live.state()[0].keys).toEqual([65, 67, 69, 71, 72]);
    live.sim(4.1, st(3, 'prepare', [64], false));
    expect(live.state()[0].keys).toEqual([60, 62, 64, 65, 67]);
    expect(live.sample(6).hands[0].anchor).toBe(0);
    // resumed: prepare again, glide, press
    live.sim(7, st(3, 'prepare', []));
    live.sim(7.75, st(3, 'glide', []));
    const arriving = live.sample(7 + 1.34).hands[0];
    expect(arriving.anchor).toBeCloseTo(3, 1);
    live.sim(8.4, st(3, 'press', [65]));
    const s = live.sample(8.6).hands[0];
    expect(s.anchor).toBeCloseTo(3);
    expect(s.active).toEqual([1]);
    expect(s.tips[0].x).toBeCloseTo(3);
    // a step back by hand: the hand returns (a seek may be quick, but it still travels)
    live.sim(9, st(2, 'press', [64], false));
    expect(live.state()[0].keys).toEqual([60, 62, 64, 65, 67]);
    expect(live.sample(9.5).hands[0].anchor).toBeCloseTo(0);
    // back to "ready": the start position
    live.sim(10, st(0, 'ready', [], false));
    expect(live.sample(12).hands[0].active).toEqual([]);
  });
});

describe('play-through at a tempo ("Listen")', () => {
  it('starts at the given clock time and beat, and stopped anywhere the hands go on to the start without a jump', () => {
    for (const id of ['u1-weisse-tasten', 'u11-c-dur-2-oktaven', 'u1-c-finden']) {
      const ctx = ctxOf(getScore(id)!);
      const spb = 0.8;
      for (const stopAt of [100.2, 100.71, 101.37, 102.05, 103.61, 104.9, 107.33]) {
        const tl = buildTimeline(ctx, 60 / spb, { lead: 100, originBeat: 0, tail: 0.4 });
        expect(tl.onsets[0]).toBeCloseTo(100 + ctx.events[0].start * spb);
        const live = new LiveHands(ctx);
        let resumed = false;
        const at = (t: number): HandsFrame => {
          if (t >= stopAt && !resumed) {
            resumed = true;
            live.resumeFrom(tl, t);
          }
          return resumed ? live.sample(t) : sampleTimeline(tl, ctx, t);
        };
        expect(sweep(at, 99, stopAt + 4), `${id} stopped at ${stopAt}`).toEqual([]);
        const end = live.sample(stopAt + 6);
        expect(end.moving).toBe(false);
        for (const h of end.hands) {
          expect(h.active).toEqual([]);
          expect(h.keys).toEqual(new LiveHands(ctx).state().find((x) => x.hand === h.hand)!.keys);
        }
      }
    }
  });
});
