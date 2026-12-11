// What the hands look like at a point of a passage, as plain data for the keyboard (HandView) – for learn mode, the
// start position and the simulation. Pure: the practice page (pages/practiceHands.tsx) renders it, tests check it.

import { isHintedMove, planEventAt, startPosition, type FingerMap, type HandFrame, type HandPlan } from '../../shared/engine/handPositions';
import type { Translate } from '../../shared/i18n/core';
import type { KeyboardFigure, KeyMark } from '../../shared/lessonBlocks';
import { isBlackKey, type NoteNaming } from '../../shared/music';
import type { Finger, Hand, HandSel, ScoreEvent } from '../../shared/score';
import type { HandView } from '../components/Hands';
import type { handsMsg } from '../components/Hands.i18n';
import { moveText, nowText } from './handText';
import type { SimStep, TransportState } from './handsTransport';

export interface HandsContext {
  plan: HandPlan;
  /** the events of the selection (buildEvents(score, sel)) */
  events: ScoreEvent[];
  /** hands shown: the selected ones that play in the score */
  hands: Hand[];
  /** onset of the selection (start position is taken from here) */
  fromBeat: number;
}

export function handsContext(plan: HandPlan, events: ScoreEvent[], handSel: HandSel, fromBeat: number): HandsContext {
  return { plan, events, hands: plan.hands.filter((h) => handSel === 'both' || handSel === h), fromBeat };
}

export const fingersOf = (f: HandFrame | undefined): Finger[] => (f?.playing ? f.plays.map((p) => p.finger) : []);

export function frameAt(ctx: HandsContext, i: number, hand: Hand): HandFrame | undefined {
  const ev = ctx.events[i];
  return ev ? planEventAt(ctx.plan, ev.start)?.hands[hand] : undefined;
}

/** The hands before the first grip: in their start position, the first fingers marked. */
export function startViews(ctx: HandsContext): HandView[] {
  return ctx.hands.flatMap((h) => {
    const start = startPosition(ctx.plan, h, ctx.fromBeat);
    if (!start) return [];
    const first = frameAt(ctx, 0, h);
    return [{ hand: h, keys: start.pose, active: fingersOf(first), resting: !first?.playing, move: 'start' }];
  });
}

/**
 * The hands at grip `i` of the selection. `stage`: 'before' = still in the old position with ghost and arrow,
 * 'moved' = in the new position (after the glide), `pressed` = pitches sounding (simulation).
 */
export function viewsAt(ctx: HandsContext, i: number, stage: 'before' | 'moved', pressed: number[] = []): HandView[] {
  if (i <= 0 && stage === 'before') return startViews(ctx);
  if (i >= ctx.events.length) {
    return ctx.hands.flatMap((h) => {
      const f = frameAt(ctx, ctx.events.length - 1, h);
      return f ? [{ hand: h, keys: f.after, resting: true }] : [];
    });
  }
  return ctx.hands.flatMap((h) => {
    const f = frameAt(ctx, i, h);
    if (!f) return [];
    const next = frameAt(ctx, i + 1, h);
    // the start of a hand that has rested so far is no move: it was already lying there
    const hinted = i > 0 && f.playing && isHintedMove(f.move.kind);
    const before = hinted && stage === 'before';
    const keys: FingerMap = before ? f.before : f.pose;
    const crossing = !before && (f.move.kind === 'thumb-under' || f.move.kind === 'finger-over') ? { kind: f.move.kind, finger: f.move.finger } : null;
    const sounding = new Set(pressed);
    return [{
      hand: h,
      keys,
      active: fingersOf(f),
      next: next?.playing && !isHintedMove(next.move.kind) ? fingersOf(next) : [],
      pressed: f.plays.filter((p) => sounding.has(p.pitch)).map((p) => p.finger),
      ghost: hinted && before ? f.pose : null,
      arrow: hinted && before ? { from: f.move.from, to: f.move.to } : null,
      crossing,
      resting: !f.playing,
      move: hinted ? f.move.kind : 'none',
    }];
  });
}

/** The sentence(s) for grip `i`: the move if a hand has to move, otherwise which finger plays. */
export function lineAt(ctx: HandsContext, i: number, t: Translate<(typeof handsMsg)['de']>, naming: NoteNaming, keySig: number): { text: string; move: string } {
  const frames = ctx.hands.map((h) => ({ h, f: frameAt(ctx, i, h) })).filter((x) => x.f?.playing);
  const moves = i > 0 ? frames.filter((x) => isHintedMove(x.f!.move.kind)) : [];
  if (moves.length) {
    return { text: moves.map((x) => moveText(t, x.f!.move, naming, keySig)).filter(Boolean).join(' · '), move: moves[0].f!.move.kind };
  }
  return { text: frames.map((x) => nowText(t, x.h, x.f!, naming, keySig)).join(' · '), move: 'none' };
}

export function simSteps(ctx: HandsContext): SimStep[] {
  return ctx.events.map((ev, i) => {
    const pe = planEventAt(ctx.plan, ev.start);
    return {
      planIndex: pe?.index ?? -1,
      start: ev.start,
      notes: ev.notes.filter((n) => ctx.hands.includes(n.hand)).map((n) => ({ pitch: n.pitch, dur: n.dur, vel: n.hand === 'L' ? 62 : 76 })),
      moves: i > 0 && ctx.hands.some((h) => {
        const f = frameAt(ctx, i, h);
        return !!f?.playing && isHintedMove(f.move.kind);
      }),
    };
  });
}

/** The hands for a transport state. */
export function simViews(ctx: HandsContext, s: TransportState): HandView[] {
  if (s.phase === 'ready') return startViews(ctx);
  return viewsAt(ctx, s.index, s.phase === 'prepare' ? 'before' : 'moved', s.phase === 'press' ? s.sounding : []);
}

/** A lesson figure of the start position: the keys under the fingers of both hands, numbered. */
export function startFigure(ctx: HandsContext): KeyboardFigure | null {
  const keys: KeyMark[] = [];
  for (const h of ctx.hands) {
    const f = startPosition(ctx.plan, h, ctx.fromBeat);
    if (!f) continue;
    f.pose.forEach((pitch, i) => keys.push({ pitch, label: String(i + 1), group: h === 'R' ? 1 : 2, hand: h }));
  }
  if (!keys.length) return null;
  const white = (p: number, d: number) => {
    let q = p;
    while (isBlackKey(q)) q += d;
    return q;
  };
  const lo = Math.min(...keys.map((k) => k.pitch));
  const hi = Math.max(...keys.map((k) => k.pitch));
  return { from: white(lo - 2, -1), to: white(hi + 2, 1), keys, names: 'oktave' };
}

