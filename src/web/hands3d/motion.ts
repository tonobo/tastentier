// Motion of the 3D hands: from the hand plan (shared/engine/handPositions.ts) to "where is every fingertip at time t".
// Pure and framework-free (no three.js, no DOM): the renderer (scene.ts) only draws what `sample` returns, tests sweep it.
//
// There is no authored animation. A piece's notes give the hand plan (finger → key for every event and the kind of
// movement into it), and the rules below turn that into motion:
//
//   grip          a finger map becomes a hand pose: the hand's anchor is fitted to the keys under the fingers, a
//                 finger on a black key lies further in and higher and takes the hand further into the keys
//   shift         the whole hand travels; the time grows with the distance, a small arc lifts it off the keys
//   jump          (5 white keys or more) the same with a higher arc that grows with the distance; long jumps take
//                 longer, so the hand never teleports
//   let go early  a hand that has to travel releases its keys when the move starts, to arrive in time
//   rests         a move inside a rest takes its time and cuts nothing short
//   thumb under   while the pivot finger holds its key the thumb travels under the palm and the hand barely moves;
//                 once the thumb has landed the hand glides after it (settle)
//   finger over   the mirror case: the thumb holds, the finger arcs over it, then the thumb comes out from under
//   stretch,      only the fingers that change their key reach (a small hop), the hand stays where it is as long
//   contract      as every finger can reach its key
//   press         a playing finger blends from wherever it hovers down onto its key and back (never snaps); chords
//                 press several fingers, both hands have their own track
//
// Units are those of the scene: x in white keys (0 = middle C, black keys in between), y up from the white key tops,
// z towards the player (0 = middle of the white keys), time in seconds.
//
// Two ways to drive it, both through `HandTrack`:
//   buildTimeline   the whole passage at a tempo, known in advance (play-through, the continuity tests)
//   LiveHands       events arrive as they happen (learn mode: the learner's progress; "Show me": the transport);
//                   every new movement starts from the pose the hand has at that moment, so it stays continuous

import { startPosition, type FingerMap, type HandFrame } from '../../shared/engine/handPositions';
import type { Finger, Hand } from '../../shared/score';
import { fingersOf, frameAt, type HandsContext } from '../lib/handViews';
import type { TransportState } from '../lib/handsTransport';

// ------------------------------------------------------------------ keyboard geometry

/** white-key index inside the octave of a pitch class (a black key: the white key left of it) */
const WHITE_OF_PC = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
/** how far right of its left white neighbour a black key sits */
const BLACK_OFFSET: Record<number, number> = { 1: 0.45, 3: 0.56, 6: 0.43, 8: 0.5, 10: 0.58 };

const pc = (pitch: number) => ((pitch % 12) + 12) % 12;
export const isBlack = (pitch: number): boolean => BLACK_OFFSET[pc(pitch)] !== undefined;
/** x of the middle of a key (white keys are 1 apart, middle C = 0) */
export function keyX(pitch: number): number {
  return (Math.floor(pitch / 12) - 5) * 7 + WHITE_OF_PC[pc(pitch)] + (BLACK_OFFSET[pc(pitch)] ?? 0);
}

export interface Vec3 { x: number; y: number; z: number }

/** fingertip centre on a white key top, and how far resting fingers hover above their keys */
export const TIP_Y = 0.36;
export const HOVER = 0.3;
/** black key tops lie this much above the white ones */
export const BLACK_TOP = 0.5;
/** how far a key goes down */
export const KEY_DIP = 0.24;
const BLACK_DIP = 0.2;
/** natural place of the fingertips in the hand: x in white keys from the thumb, z on the key */
const REST_X = [0, 1, 2, 3, 4];
const REST_Z = [2.55, 1.6, 1.25, 1.45, 2.3];
/** how far a finger may be away from its natural place before the hand has to follow (white keys) */
const REACH = 1.3;

// ------------------------------------------------------------------ rules: timing

export const RULES = {
  /** s: a shift takes this long, plus `perKey` for every white key, at most `max` */
  shiftBase: 0.42, shiftPerKey: 0.075, shiftMax: 1.0,
  /** a jump is never faster than this many white keys per second on average (long jumps take longer) */
  jumpKeysPerSecond: 16,
  /** lift of the arc: shift and jump (grows with the distance) */
  shiftArc: 0.45, shiftArcPerKey: 0.08, jumpArc: 0.9, jumpArcPerKey: 0.12, arcMax: 3.2,
  /** from this distance on a move is a jump */
  jumpFrom: 5,
  /** the hand is there this long before the key goes down */
  arriveBefore: 0.05,
  /** a move in a rest that is long enough takes this much longer */
  restEase: 1.25,
  /** thumb under / finger over: share of the way the hand goes while the pivot holds, lift, and the glide after */
  pivotShare: 0.15, pivotLift: 0.18, pivotTime: 0.5, pivotMax: 0.9, settleTime: 0.55,
  /** the thumb's detour under the palm (z) and the crossing finger's arc over the thumb (y) */
  thumbTuck: 0.45, crossArc: 0.75,
  /** stretch / contract / a finger sliding onto a black key: time and hop of the fingers that change their key */
  reachTime: 0.26, reachHop: 0.16,
  /** press: down, up, how early the finger rises before a known onset and how high */
  pressDown: 0.07, pressUp: 0.08, riseTime: 0.22, rise: 0.3,
  /** a key is held for this share of its written length */
  held: 0.97, minHold: 0.06,
  /** learn mode: the finger taps the key the learner just played, then the hand goes on */
  tapTime: 0.16, tapThenMove: 0.12,
} as const;

/** How long a move of the whole hand over `dist` white keys takes and how high it arcs. */
export function travel(dist: number): { dur: number; arc: number } {
  const d = Math.abs(dist);
  const base = Math.min(RULES.shiftMax, RULES.shiftBase + RULES.shiftPerKey * d);
  if (d >= RULES.jumpFrom) return { dur: Math.max(base, d / RULES.jumpKeysPerSecond), arc: Math.min(RULES.arcMax, RULES.jumpArc + RULES.jumpArcPerKey * d) };
  return { dur: base, arc: d < 0.05 ? 0 : RULES.shiftArc + RULES.shiftArcPerKey * d };
}

const clamp01 = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u);
const ease = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** a brisk way: speed up quickly, travel evenly, slow down (the top speed is lower than with `ease`) */
function brisk(u: number): number {
  const r = 0.15;
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < r) return (u * u) / (2 * r * (1 - r));
  if (u > 1 - r) return 1 - ((1 - u) * (1 - u)) / (2 * r * (1 - r));
  return (u - r / 2) / (1 - r);
}

// ------------------------------------------------------------------ grips

export type Crossing = 'thumb-under' | 'finger-over' | null;

/** A hand position as geometry: where the hand is and where every fingertip hovers. */
export interface Grip {
  keys: FingerMap;
  /** x of the thumb's natural place (the hand's origin) */
  anchor: number;
  /** z of the hand: negative = further into the keys (black keys) */
  reach: number;
  /** hovering fingertips, thumb first */
  tips: Vec3[];
  crossing: Crossing;
}

interface GripOptions {
  /** the hand's anchor so far; with `hold` it is kept as long as every finger reaches its key */
  prevAnchor?: number;
  hold?: boolean;
  crossing?: Crossing;
  /** thumb under: the anchor of the position after it; the hand goes `pivotShare` of the way while the pivot holds */
  towards?: number;
}

export function gripOf(hand: Hand, keys: FingerMap, o: GripOptions = {}): Grip {
  const side = hand === 'R' ? 1 : -1;
  const crossing = o.crossing ?? null;
  // the anchor every finger would like (its key at its natural place); a crossing thumb does not count
  const wish = keys.map((k, i) => keyX(k) - side * REST_X[i]);
  const counted = crossing ? wish.slice(1) : wish;
  const lo = Math.min(...counted);
  const hi = Math.max(...counted);
  let anchor = (lo + hi) / 2;
  if (o.hold && o.prevAnchor !== undefined && hi - REACH <= lo + REACH) anchor = Math.min(lo + REACH, Math.max(hi - REACH, o.prevAnchor));
  if (crossing === 'thumb-under' && o.towards !== undefined) anchor = lerp(anchor, o.towards, RULES.pivotShare);
  // black keys: the hand goes in, further for the short fingers (thumb, little finger)
  const black = keys.map(isBlack);
  const reach = black[0] || black[4] ? -1.7 : black.some(Boolean) ? -0.9 : 0;
  const tips = keys.map((k, i) => {
    if (black[i]) return { x: keyX(k), y: BLACK_TOP + TIP_Y + HOVER, z: Math.min(REST_Z[i] + reach - 0.3, 0.45) };
    return { x: keyX(k), y: TIP_Y + HOVER, z: Math.max(REST_Z[i] + reach, reach <= -1.5 ? 0.5 : 1.2) };
  });
  return { keys: [...keys] as FingerMap, anchor, reach, tips, crossing };
}

const sameGrip = (a: Grip, keys: FingerMap, crossing: Crossing) => a.crossing === crossing && a.keys.every((k, i) => k === keys[i]);

// ------------------------------------------------------------------ track: the motion of one hand

/** the rest pose of a hand at one moment (fingers hovering, presses not applied; tips without the lift) */
interface Pose {
  anchor: number;
  reach: number;
  lift: number;
  tips: Vec3[];
  ghost: number;
}

interface Segment {
  t0: number;
  t1: number;
  from: Pose;
  to: Grip;
  arc: number;
  /** per finger: a detour that is zero at both ends of the segment */
  bumps: (Vec3 | null)[];
  ghostTo: number;
  /** less time than the rules would take: travel evenly instead of easing in and out for long */
  brisk: boolean;
}

interface Press {
  finger: Finger;
  pitch: number;
  on: number;
  off: number;
  /** the onset was known in advance: the finger rises a little before it and starts down just before the onset */
  rise: boolean;
  /** a planned press that was called off at this time while the finger was already rising */
  dropped?: number;
}

export interface MoveSpec {
  grip: Grip;
  dur: number;
  arc: number;
  bumps: (Vec3 | null)[];
  /** x-ray of the thumb under the palm at the end of the move (0..1) */
  ghost: number;
  /** the whole hand travels (the keys are let go), not only fingers */
  travels: boolean;
  brisk?: boolean;
}

export interface HandSample {
  hand: Hand;
  anchor: number;
  reach: number;
  lift: number;
  /** fingertip centres in the scene, thumb first */
  tips: Vec3[];
  /** how far each finger is down on its key, 0..1 */
  press: number[];
  /** the fingers that hold a key down right now */
  active: Finger[];
  /** the keys this hand holds down: pitch → 0..1 */
  keysDown: [number, number][];
  /** the grip the hand is in or on its way to at this moment */
  keys: FingerMap;
  crossing: Crossing;
  /** 0..1: how visible the x-ray of the thumb under the palm is */
  ghost: number;
  moving: boolean;
}

export class HandTrack {
  readonly hand: Hand;
  private base: Pose;
  private baseGrip: Grip;
  private segs: Segment[] = [];
  private presses: Press[] = [];
  private longest = 0;
  private busy = -Infinity;
  /** the grip the last scheduled move ends in */
  target: Grip;

  constructor(hand: Hand, grip: Grip) {
    this.hand = hand;
    this.target = grip;
    this.baseGrip = grip;
    this.base = poseOf(grip);
  }

  /** put the hand somewhere without a way (a seek): forgets every move and press */
  place(grip: Grip): void {
    this.segs = [];
    this.presses = [];
    this.busy = -Infinity;
    this.target = grip;
    this.baseGrip = grip;
    this.base = poseOf(grip);
  }

  private segAt(t: number): Segment | null {
    const s = this.segs;
    let lo = 0;
    let hi = s.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (s[mid].t0 <= t) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return found < 0 ? null : s[found];
  }

  private poseAt(t: number): Pose {
    const seg = this.segAt(t);
    if (!seg) return this.base;
    const u = clamp01((t - seg.t0) / (seg.t1 - seg.t0));
    const e = seg.brisk ? brisk(u) : ease(u);
    const a = seg.from;
    const b = seg.to;
    const bump = Math.sin(Math.PI * e);
    return {
      anchor: lerp(a.anchor, b.anchor, e),
      reach: lerp(a.reach, b.reach, e),
      // what is left of an interrupted arc fades out while the new one rises
      lift: a.lift * (1 - e) + seg.arc * Math.sin(Math.PI * u),
      tips: a.tips.map((p, i) => {
        const q = b.tips[i];
        const d = seg.bumps[i];
        return { x: lerp(p.x, q.x, e) + (d ? d.x * bump : 0), y: lerp(p.y, q.y, e) + (d ? d.y * bump : 0), z: lerp(p.z, q.z, e) + (d ? d.z * bump : 0) };
      }),
      ghost: lerp(a.ghost, seg.ghostTo, e),
    };
  }

  /** end of the last move */
  lastEnd(): number {
    return this.segs.length ? this.segs[this.segs.length - 1].t1 : -Infinity;
  }

  /** start of the last move (later moves must not start before it) */
  lastStart(): number {
    return this.segs.length ? this.segs[this.segs.length - 1].t0 : -Infinity;
  }

  /** Move to a grip between t0 and t1, from wherever the hand is at t0. */
  moveTo(t0: number, t1: number, spec: MoveSpec): void {
    const start = Math.max(t0, this.lastStart() + 1e-3);
    const end = Math.max(t1, start + 0.04);
    this.segs.push({ t0: start, t1: end, from: this.poseAt(start), to: spec.grip, arc: spec.arc, bumps: spec.bumps, ghostTo: spec.ghost, brisk: !!spec.brisk });
    this.target = spec.grip;
    this.busy = Math.max(this.busy, end);
  }

  /** Drop the moves that have not begun at `t` (a paused demonstration). */
  cancelAfter(t: number): void {
    while (this.segs.length && this.segs[this.segs.length - 1].t0 > t) this.segs.pop();
    this.target = this.segs.length ? this.segs[this.segs.length - 1].to : this.baseGrip;
  }

  /** Stop a planned passage at `t`: no move and no key that has not begun, the held keys are let go. */
  cut(t: number): void {
    this.cancelAfter(t);
    // a finger already rising for a key that will not come sinks back
    this.presses = this.presses.filter((p) => p.on < t || (p.rise && p.on - t < RULES.riseTime));
    for (const p of this.presses) if (p.on >= t) p.dropped = t;
    this.busy = Math.max(t, ...this.segs.map((g) => g.t1));
    this.release(t);
    for (const p of this.presses) if (Number.isFinite(p.off)) this.busy = Math.max(this.busy, p.dropped !== undefined ? p.dropped + 0.12 : p.off + RULES.pressUp);
  }

  /** the first time nothing moves any more (moves done, keys released) */
  busyUntil(): number {
    return this.busy;
  }

  press(finger: Finger, pitch: number, on: number, off = Infinity, rise = false): void {
    this.presses.push({ finger, pitch, on, off: Math.max(off, on + 0.03), rise });
    if (Number.isFinite(off)) this.longest = Math.max(this.longest, off - on);
    this.busy = Math.max(this.busy, Number.isFinite(off) ? Math.max(off, on + 0.03) + RULES.pressUp : on + RULES.pressDown);
  }

  /** the pitches held without an end (live presses) */
  heldPitches(): number[] {
    return this.presses.filter((p) => p.off === Infinity).map((p) => p.pitch);
  }

  /** Let go of a key (or of all keys) at `t`; presses that end earlier keep their end. */
  release(t: number, pitch?: number): void {
    for (const p of this.presses) {
      if (pitch !== undefined && p.pitch !== pitch) continue;
      if (p.on < t && p.off > t) {
        p.off = Math.max(t, p.on + 0.03);
        this.longest = Math.max(this.longest, p.off - p.on);
        this.busy = Math.max(this.busy, p.off + RULES.pressUp);
      }
    }
  }

  /** Forget what is over (live use: the lists stay short). */
  prune(t: number): void {
    if (this.presses.length > 24) this.presses = this.presses.filter((p) => p.off + 1 > t);
    if (this.segs.length > 24) {
      const keep = this.segs.findIndex((s) => s.t1 + 1 > t);
      if (keep > 0) {
        this.base = this.poseAt(this.segs[keep].t0);
        this.baseGrip = this.segs[keep - 1].to;
        this.segs = this.segs.slice(keep);
      }
    }
  }

  sample(t: number): HandSample {
    const pose = this.poseAt(t);
    const grip = this.segAt(t)?.to ?? this.baseGrip;
    const tips = pose.tips.map((p) => ({ x: p.x, y: p.y + pose.lift, z: p.z }));
    const press = [0, 0, 0, 0, 0];
    const active: Finger[] = [];
    const keysDown: [number, number][] = [];
    const ps = this.presses;
    // presses are in the order of their onsets: only those that can matter at t
    let hi = ps.length;
    if (hi > 32) {
      let a = 0;
      let b = ps.length;
      while (a < b) {
        const mid = (a + b) >> 1;
        if (ps[mid].on <= t + RULES.riseTime) a = mid + 1;
        else b = mid;
      }
      hi = a;
    }
    for (let i = hi - 1; i >= 0; i--) {
      const p = ps[i];
      if (ps.length > 32 && p.on < t - this.longest - 1) break;
      const tip = tips[p.finger - 1];
      if (p.dropped !== undefined) {
        const was = p.on - p.dropped;
        tip.y += RULES.rise * Math.sin(Math.PI * (1 - was / RULES.riseTime)) * clamp01((0.25 - pose.lift) / 0.1) * (1 - ease(clamp01((t - p.dropped) / 0.12)));
        continue;
      }
      const pre = p.on - t;
      // approach: the finger rises a little before a known onset (faded out while the hand itself is lifted)
      if (p.rise && pre > 0 && pre < RULES.riseTime) tip.y += RULES.rise * Math.sin(Math.PI * (1 - pre / RULES.riseTime)) * clamp01((0.25 - pose.lift) / 0.1);
      const lead = p.rise ? 0.02 : 0;
      if (t >= p.on - lead && t < p.off + RULES.pressUp) {
        // blend from wherever the finger hovers (also on a lifting hand) to the key, so press and release never snap
        const k = ease(Math.min(clamp01((t - p.on + lead) / RULES.pressDown), clamp01((p.off + RULES.pressUp - t) / RULES.pressUp)));
        const black = isBlack(p.pitch);
        // sideways the finger is held on its key only while it presses: once let go it travels with the hand
        // (what is left of its offset at that moment fades out), so a hand that leaves in a hurry drags no finger
        tip.x += ((t > p.off ? pose.tips[p.finger - 1].x - this.poseAt(p.off).tips[p.finger - 1].x : 0) + keyX(p.pitch) - pose.tips[p.finger - 1].x) * k;
        tip.y = lerp(tip.y, (black ? BLACK_TOP + TIP_Y - BLACK_DIP : TIP_Y - KEY_DIP), k);
        press[p.finger - 1] = Math.max(press[p.finger - 1], k);
        if (t >= p.on) {
          keysDown.push([p.pitch, Math.min(clamp01((t - p.on) / 0.06), clamp01((p.off + RULES.pressUp - t) / RULES.pressUp))]);
          if (t < p.off && !active.includes(p.finger)) active.push(p.finger);
        }
      }
    }
    active.sort();
    return {
      hand: this.hand, anchor: pose.anchor, reach: pose.reach, lift: pose.lift, tips, press, active, keysDown,
      keys: grip.keys, crossing: grip.crossing, ghost: pose.ghost, moving: t < this.busy,
    };
  }
}

function poseOf(g: Grip): Pose {
  return { anchor: g.anchor, reach: g.reach, lift: 0, tips: g.tips.map((p) => ({ ...p })), ghost: g.crossing ? 1 : 0 };
}

// ------------------------------------------------------------------ rules: from a frame of the plan to a move

/**
 * The move that takes a hand from the grip it is in (or on its way to) into `keys`, by the rules. null: it is
 * already there. `kind` is the plan's movement; a hand that leaves a crossing pose settles (glides after the thumb).
 */
export function moveInto(track: HandTrack, keys: FingerMap, kind: HandFrame['move']['kind'], after?: FingerMap, before?: FingerMap): MoveSpec | null {
  const hand = track.hand;
  const cur = track.target;
  const crossing: Crossing = kind === 'thumb-under' || kind === 'finger-over' ? kind : null;
  if (sameGrip(cur, keys, crossing)) return null;
  const none: (Vec3 | null)[] = [null, null, null, null, null];
  const changed = keys.map((k, i) => k !== cur.keys[i]);
  if (crossing) {
    const towards = after ? gripOf(hand, after).anchor : undefined;
    const grip = gripOf(hand, keys, { prevAnchor: cur.anchor, hold: crossing === 'thumb-under', crossing, towards });
    const bumps = changed.map((c, i) => {
      if (!c) return null;
      // the thumb passes under the palm; the crossing finger arcs over the thumb; fingers that make room hop
      if (crossing === 'thumb-under') return i === 0 ? { x: 0, y: 0, z: RULES.thumbTuck } : { x: 0, y: RULES.reachHop, z: 0 };
      return { x: 0, y: RULES.crossArc, z: 0 };
    });
    if (crossing === 'finger-over') bumps[0] = null;
    return { grip, dur: RULES.pivotTime, arc: RULES.pivotLift, bumps, ghost: 1, travels: false };
  }
  if (cur.crossing) {
    // the thumb has landed (or the finger has crossed): the hand glides into the new position
    const grip = gripOf(hand, keys);
    const bumps = [...none];
    if (cur.crossing === 'finger-over' && changed[0]) bumps[0] = { x: 0, y: 0, z: RULES.thumbTuck };
    return { grip, dur: RULES.settleTime, arc: 0, bumps, ghost: 0, travels: false };
  }
  // fingers reach from the position before; a hand that is somewhere else (a seek) has to travel
  const hold = (kind === 'none' || kind === 'stretch' || kind === 'contract') && (!before || before.every((k, i) => k === cur.keys[i]));
  const grip = gripOf(hand, keys, { prevAnchor: cur.anchor, hold });
  const dist = Math.abs(grip.anchor - cur.anchor);
  if (hold) {
    // only fingers reach; the hand stays, or follows without leaving the keys when a finger cannot reach otherwise
    const bumps = changed.map((c) => (c ? { x: 0, y: RULES.reachHop, z: 0 } : null));
    return { grip, dur: dist < 0.75 ? RULES.reachTime : travel(dist).dur, arc: 0, bumps, ghost: 0, travels: false };
  }
  const { dur, arc } = travel(dist);
  return { grip, dur, arc, bumps: none, ghost: 0, travels: true };
}

const frameMove = (track: HandTrack, f: HandFrame): MoveSpec | null => moveInto(track, f.pose, f.playing ? f.move.kind : 'none', f.after, f.before);

/** After a crossing: the hand glides into the position behind it, from `begin` on and done by `latest`. */
function settleAfter(track: HandTrack, f: HandFrame, begin: number, latest: number): void {
  const settle = moveInto(track, f.after, 'none');
  if (!settle) return;
  const dur = Math.max(0.12, Math.min(settle.dur, latest - begin));
  track.moveTo(begin, begin + dur, dur < settle.dur ? { ...settle, brisk: true } : settle);
}

/** The grip a hand lies in before the passage begins. */
function startGrip(ctx: HandsContext, hand: Hand): Grip | null {
  const f = startPosition(ctx.plan, hand, ctx.fromBeat);
  if (!f) return null;
  const kind = f.move.kind;
  return gripOf(hand, f.pose, { crossing: kind === 'thumb-under' || kind === 'finger-over' ? kind : null });
}

// ------------------------------------------------------------------ the whole passage at a tempo

export interface Timeline {
  tracks: Partial<Record<Hand, HandTrack>>;
  hands: Hand[];
  /** seconds: onset of every event of the passage, and the end of the last sound plus a tail */
  onsets: number[];
  duration: number;
}

export interface TimelineOptions {
  /** s: when the beat `originBeat` is (default 0.8: a moment to look at the start position) */
  lead?: number;
  /** s: how long the timeline goes on after the last sound */
  tail?: number;
  /** the beat that lies at `lead` (default: the first onset of the passage) */
  originBeat?: number;
}

/** The passage played through at `tempo` (quarter notes per minute). */
export function buildTimeline(ctx: HandsContext, tempo: number, opts: TimelineOptions = {}): Timeline {
  const lead = opts.lead ?? 0.8;
  const tail = opts.tail ?? 1.2;
  const spb = 60 / Math.max(1, tempo);
  const origin = opts.originBeat ?? ctx.events[0]?.start ?? 0;
  const at = (beat: number) => lead + (beat - origin) * spb;
  const onsets = ctx.events.map((e) => at(e.start));
  const tracks: Partial<Record<Hand, HandTrack>> = {};
  let end = lead;
  for (const hand of ctx.hands) {
    const start = startGrip(ctx, hand);
    if (!start) continue;
    const track = new HandTrack(hand, start);
    tracks[hand] = track;
    let prevOn = -Infinity;
    const playing = ctx.events.map((_e, i) => i).filter((i) => frameAt(ctx, i, hand)?.playing);
    playing.forEach((i, k) => {
      const f = frameAt(ctx, i, hand)!;
      const T = onsets[i];
      const nextOn = k + 1 < playing.length ? onsets[playing[k + 1]] : Infinity;
      const spec = frameMove(track, f);
      if (spec) {
        const crossing = spec.grip.crossing !== null;
        const gap = Number.isFinite(prevOn) ? T - prevOn : Infinity;
        let dur = spec.dur;
        // a rest that is long enough: no hurry
        if (spec.travels && f.move.inRest && f.move.restBeats * spb > dur * 1.5) dur *= RULES.restEase;
        // fast music leaves less time than the move would like: the key before is held only a moment, the hand
        // arrives just in time and travels briskly with a flatter arc
        const tight = spec.travels && gap - RULES.arriveBefore - RULES.minHold < dur;
        const stop = T - (tight ? 0.02 : spec.travels ? RULES.arriveBefore : crossing ? 0.02 : 0.03);
        const earliest = Number.isFinite(prevOn) ? prevOn + Math.min(RULES.minHold, 0.12 * gap) : T - 2;
        // a crossing begins a quarter into the note before it, earlier in fast music (the pivot holds its key meanwhile)
        let begin = crossing && Number.isFinite(prevOn) ? Math.max(Math.min(prevOn + 0.25 * gap, stop - RULES.pivotTime), stop - RULES.pivotMax) : stop - dur;
        if (begin < earliest) begin = earliest;
        const end = Math.max(stop, begin + 0.04);
        if (crossing && end - begin < dur) spec.bumps = spec.bumps.map((b) => b && { x: b.x, y: b.y * ((end - begin) / dur), z: b.z });
        // let go early to be there in time (a crossing or a reaching finger plays legato: nothing is released)
        if (spec.travels) track.release(begin);
        track.moveTo(begin, end, end - begin < dur ? { ...spec, arc: spec.arc * ((end - begin) / dur), brisk: spec.travels } : spec);
      }
      for (const p of f.plays) {
        const off = T + Math.max(0.05, p.dur * spb * RULES.held);
        track.press(p.finger, p.pitch, T, off, true);
        end = Math.max(end, off);
      }
      // the thumb has landed (the finger has crossed): the hand glides after it and is there before its next note
      if (spec?.grip.crossing) settleAfter(track, f, T + 0.03, nextOn - 0.04);
      prevOn = T;
    });
  }
  return { tracks, hands: ctx.hands.filter((h) => tracks[h]), onsets, duration: end + tail };
}

// ------------------------------------------------------------------ live: learn mode and the demonstration

export interface HandsFrame {
  hands: (HandSample & { cue: Finger[] })[];
  /** something is still moving at this moment */
  moving: boolean;
}

/** How long before the keys go down a demonstrated move ends when the transport prepares and glides (s). */
const SIM_LEAD = 1.35;

export class LiveHands {
  private tracks: Partial<Record<Hand, HandTrack>> = {};
  /** per hand: the fingers that play next (shown on the badges) */
  private cue: Partial<Record<Hand, Finger[]>> = {};
  /** per hand: the event whose move has been issued */
  private movedFor: Partial<Record<Hand, number>> = {};
  private lastIndex = -1;
  private lastRunning = false;
  private lastPlaying = false;
  /** the demonstration was paused before the hand left for this grip */
  private held = false;
  readonly hands: Hand[];

  constructor(private ctx: HandsContext) {
    for (const h of ctx.hands) {
      const g = startGrip(ctx, h);
      if (g) this.tracks[h] = new HandTrack(h, g);
    }
    this.hands = ctx.hands.filter((h) => this.tracks[h]);
    this.cueFirst();
  }

  private cueFirst(): void {
    for (const h of this.hands) this.cue[h] = fingersOf(frameAt(this.ctx, 0, h));
  }

  /** every hand back to where the passage begins (with a way from wherever it is; `snap`: without) */
  toStart(now: number, snap = false): void {
    for (const h of this.hands) {
      const track = this.tracks[h]!;
      const g = startGrip(this.ctx, h)!;
      track.cancelAfter(now);
      track.release(now);
      if (snap) track.place(g);
      else {
        const spec = moveInto(track, g.keys, 'shift');
        if (spec) track.moveTo(now, now + spec.dur, { ...spec, grip: g, ghost: g.crossing ? 1 : 0 });
      }
      this.movedFor[h] = -1;
    }
    this.cueFirst();
    this.lastIndex = -1;
  }

  /** Learn mode: the learner is at event `index` of the passage (the app waits for it). */
  learn(now: number, index: number, running: boolean): void {
    if (!running) {
      if (this.lastRunning || this.lastIndex !== -1) this.toStart(now);
      this.lastRunning = false;
      return;
    }
    const advanced = this.lastRunning && index === this.lastIndex + 1;
    if (this.lastRunning && index === this.lastIndex) return;
    for (const h of this.hands) {
      const track = this.tracks[h]!;
      track.cancelAfter(now);
      let begin = now;
      if (advanced) {
        // the key the learner just played: the finger taps it, then the hand goes on
        const done = frameAt(this.ctx, index - 1, h);
        if (done?.playing && track.lastEnd() <= now && done.plays.every((p) => track.target.keys[p.finger - 1] === p.pitch)) {
          for (const p of done.plays) track.press(p.finger, p.pitch, now, now + RULES.tapTime);
          begin = now + RULES.tapThenMove;
        }
      }
      const f = frameAt(this.ctx, index, h);
      this.cue[h] = fingersOf(f);
      if (!f) continue;
      const spec = frameMove(track, f);
      if (spec) track.moveTo(begin, begin + spec.dur, spec);
      track.prune(now);
    }
    this.lastIndex = index;
    this.lastRunning = true;
  }

  /**
   * "Show me": follow the transport (ready → prepare → glide → press for every grip). `beatSeconds`: how long a
   * beat lasts at the transport's speed (a hand that glides after a crossing is there before its next note).
   */
  sim(now: number, s: TransportState, beatSeconds = Infinity): void {
    if (s.phase === 'ready') {
      if (this.lastIndex !== -1) this.toStart(now);
      return;
    }
    const i = s.index;
    const paused = this.lastPlaying && !s.playing && i === this.lastIndex;
    if (paused && s.phase === 'prepare') this.held = true;
    else if (s.playing || i !== this.lastIndex || s.phase !== 'prepare') this.held = false;
    this.lastPlaying = s.playing;
    for (const h of this.hands) {
      const track = this.tracks[h]!;
      const f = frameAt(this.ctx, i, h);
      if (!f) continue;
      // keys that stopped sounding are let go
      for (const p of track.heldPitches()) if (!s.sounding.includes(p)) track.release(now, p);
      if (paused && s.phase === 'prepare' && this.movedFor[h] === i) {
        // paused before the hand left: it stays, the move comes again with the grip
        const before = track.lastStart();
        track.cancelAfter(now);
        if (track.lastStart() !== before) this.movedFor[h] = -1;
      }
      if (f.playing) this.cue[h] = fingersOf(f);
      else if (s.phase === 'press') this.cue[h] = [];
      if (this.movedFor[h] !== i && !(this.held && s.phase === 'prepare')) {
        this.movedFor[h] = i;
        const spec = frameMove(track, f);
        if (spec) {
          // a long way starts during "prepare" so that it is never rushed; everything lands just before the press
          const begin = s.phase === 'prepare' ? now + Math.max(0.2, SIM_LEAD - spec.dur) : now;
          const dur = s.phase === 'prepare' ? Math.min(spec.dur, SIM_LEAD - 0.2) : s.phase === 'glide' ? Math.min(spec.dur, 0.6) : Math.min(spec.dur, 0.3);
          if (spec.travels) track.release(begin);
          track.moveTo(begin, begin + dur, dur < spec.dur ? { ...spec, arc: spec.arc * (dur / spec.dur), brisk: true } : spec);
        }
      }
      if (s.phase === 'press' && f.playing) {
        const held = track.heldPitches();
        let pressed = false;
        for (const p of f.plays) {
          if (!s.sounding.includes(p.pitch) || held.includes(p.pitch)) continue;
          track.press(p.finger, p.pitch, now);
          pressed = true;
        }
        // the thumb has landed (the finger has crossed): the hand glides after it
        if (pressed && track.target.crossing) {
          let next = Infinity;
          for (let k = i + 1; k < this.ctx.events.length && next === Infinity; k++) {
            if (frameAt(this.ctx, k, h)?.playing) next = (this.ctx.events[k].start - this.ctx.events[i].start) * beatSeconds;
          }
          settleAfter(track, f, now + 0.05, now + next - 0.06);
        }
      }
      track.prune(now);
    }
    this.lastIndex = i;
  }

  /** After a play-through (or in the middle of it): the hands go on from where they are, back to the start. */
  resumeFrom(tl: Timeline, now: number): void {
    for (const h of this.hands) {
      const track = tl.tracks[h];
      if (!track) continue;
      track.cut(now);
      this.tracks[h] = track;
    }
    this.toStart(now);
  }

  /** the grip each hand is in or on its way to, and the fingers that play next (for tests and the debug hook) */
  state(): { hand: Hand; keys: FingerMap; cue: Finger[]; crossing: Crossing }[] {
    return this.hands.map((h) => ({ hand: h, keys: this.tracks[h]!.target.keys, cue: this.cue[h] ?? [], crossing: this.tracks[h]!.target.crossing }));
  }

  sample(now: number): HandsFrame {
    const hands = this.hands.map((h) => ({ ...this.tracks[h]!.sample(now), cue: this.cue[h] ?? [] }));
    return { hands, moving: hands.some((x) => x.moving) };
  }
}

/** A timeline sampled like the live hands (play-through): the fingers that play next are those of the next onset. */
export function sampleTimeline(tl: Timeline, ctx: HandsContext, t: number): HandsFrame {
  let next = tl.onsets.findIndex((o) => o > t - 0.02);
  if (next < 0) next = tl.onsets.length;
  const hands = tl.hands.map((h) => {
    let cue: Finger[] = [];
    for (let i = next; i < tl.onsets.length && i < next + 8; i++) {
      const f = frameAt(ctx, i, h);
      if (f?.playing) {
        cue = fingersOf(f);
        break;
      }
    }
    return { ...tl.tracks[h]!.sample(t), cue };
  });
  return { hands, moving: t < tl.duration };
}

// ------------------------------------------------------------------ camera

export interface Focus {
  /** x the camera looks at */
  x: number;
  /** white keys that have to fit into the picture */
  span: number;
  /** -1 … 1: which hand the view favours (it turns to that hand's thumb side); 0 with both hands */
  side: number;
}

/** What the camera should show: the hand, or both hands with everything between them. */
export function focusOf(hands: { hand: Hand; anchor: number }[]): Focus {
  if (!hands.length) return { x: 0, span: 12, side: 0 };
  const centres = hands.map((h) => h.anchor + (h.hand === 'R' ? 2 : -2));
  const lo = Math.min(...centres);
  const hi = Math.max(...centres);
  if (hands.length === 1) return { x: centres[0], span: 12, side: hands[0].hand === 'R' ? 1 : -1 };
  return { x: (lo + hi) / 2, span: hi - lo + 12, side: 0 };
}

/** The keys a passage touches (lowest and highest x of all its grips): the still picture for reduced motion. */
export function passageFocus(ctx: HandsContext): Focus {
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of ctx.hands) {
    const start = startPosition(ctx.plan, h, ctx.fromBeat);
    const maps: FingerMap[] = start ? [start.pose] : [];
    ctx.events.forEach((_e, i) => {
      const f = frameAt(ctx, i, h);
      if (f) maps.push(f.pose);
    });
    for (const m of maps) for (const k of m) {
      lo = Math.min(lo, keyX(k));
      hi = Math.max(hi, keyX(k));
    }
  }
  if (!Number.isFinite(lo)) return { x: 0, span: 12, side: 0 };
  return { x: (lo + hi) / 2, span: hi - lo + 8, side: ctx.hands.length === 1 ? (ctx.hands[0] === 'R' ? 1 : -1) : 0 };
}
