// Hand positions: from a score's notes and finger numbers to "which finger rests on which key" for every event,
// and how each hand gets there (stays, shifts, jumps, thumb under, finger over, stretches, contracts).
//
// Pure and deterministic; the practice page draws hands from it and the simulation animates it. A second renderer
// (e.g. a 3D hand) can be driven by the same `HandPlan` – every frame carries the full finger→key map before and
// after the event, the pose while it sounds, the playing fingers with their keys, timing and the movement.
//
// Model
// - A hand position maps the five fingers to keys. Distances are counted in diatonic steps (white keys, by letter),
//   so f and fis are "the same place" (a finger slides onto the black key without the hand moving).
// - The natural five-finger position puts finger i one white key next to finger i-1 (right hand upwards, left hand
//   downwards – the left thumb is on the highest key). Keys follow the key signature (D position: fis under 3).
// - Printed finger numbers are binding. A note without a number is played by the finger that already lies on its
//   key (`source: 'position'`, the usual convention: a number only where the position changes). If no finger lies
//   there, a new position is chosen that covers as many of the following unnumbered notes as possible with the
//   smallest move (`source: 'suggested'`).
// - Movement into an event, per hand, in this order of precedence:
//     thumb-under  the thumb plays next, moving towards the little-finger side, right after another finger (≤ 3 white keys)
//     finger-over  a finger crosses the thumb towards the thumb side, right after the thumb (≤ 3 white keys)
//     stretch      no rest, ≤ 2 white keys: the finger reaches further out while the previous finger stays on its key
//     contract     no rest, ≤ 2 white keys: the finger moves closer to its neighbour, the others stay
//     shift        the whole hand moves to a new five-finger position by 1–4 white keys
//     jump         the whole hand moves by 5 or more white keys (octave jumps: `octaves`)
//   `start` marks the first note of a hand (place the hand), `none` no movement.

import { spell } from '../music.js';
import { buildEvents, EPS, measureOf, type Finger, type Hand, type Score } from '../score.js';

/** Key (MIDI pitch) under each finger: index 0 = thumb (1) … index 4 = little finger (5). */
export type FingerMap = [number, number, number, number, number];

export type MoveKind = 'none' | 'start' | 'shift' | 'jump' | 'thumb-under' | 'finger-over' | 'stretch' | 'contract';

/** The black-key group next to a key: the two black keys ("twins", around C D E) or the three ("triplets", F G A H). */
export type Landmark = 'twins' | 'triplets';
/** Where the key lies at its group: left of it (C, F), between (D, G, A), right of it (E, H), or it is a black key. */
export type LandmarkSide = 'left' | 'between' | 'right' | 'on';

/** score: printed finger number; position: the finger that lies on that key; suggested: inferred new position */
export type FingerSource = 'score' | 'position' | 'suggested';

export interface FingerPlay {
  /** index into score.notes */
  noteIdx: number;
  pitch: number;
  finger: Finger;
  source: FingerSource;
  /** written start and length in beats (quarter notes) */
  start: number;
  dur: number;
}

export interface HandMove {
  kind: MoveKind;
  /** the finger that leads the move: it plays the new note (for chords: the lowest moving finger) */
  finger: Finger;
  /** key the leading finger rested on before, and the key it plays */
  from: number;
  to: number;
  /** where the thumb rested before and rests after (the hand's anchor) */
  thumbFrom: number;
  thumbTo: number;
  /** thumb-under: the finger the thumb passes under; finger-over: the thumb (1) the finger crosses */
  pivot?: Finger;
  /** signed white keys the leading finger travels (positive = up/right) */
  whiteKeys: number;
  /** signed white keys the whole hand (thumb) travels */
  handShift: number;
  direction: 'up' | 'down' | 'none';
  /** the hand is silent before the target note: the move happens in the rest */
  inRest: boolean;
  /** length of that silence in beats (0 without rest) */
  restBeats: number;
  /** a jump to the same note name whole octaves away */
  octaves?: number;
  /** orientation for jumps and shifts: the black-key group at the target key */
  landmark?: Landmark;
  landmarkSide?: LandmarkSide;
}

export interface HandFrame {
  hand: Hand;
  /** the hand plays a note at this event (false: it rests and keeps its position) */
  playing: boolean;
  /** finger→key map when the event begins (the position after the previous event of this hand) */
  before: FingerMap;
  /** finger→key map while the notes of this event sound; differs from `after` only while the thumb passes under or a finger crosses over */
  pose: FingerMap;
  /** finger→key map the hand settles in (the basis for the next event) */
  after: FingerMap;
  /** diatonic steps (white-key positions, see `stepOf`) of `before` and `after`: a finger on fis has the step of f */
  beforeSteps: number[];
  afterSteps: number[];
  /** the notes this hand plays here (sorted by pitch) */
  plays: FingerPlay[];
  /** the movement into this event (`none` when the hand does not move or does not play) */
  move: HandMove;
}

export interface PlanEvent {
  /** index in `HandPlan.events` (= index of buildEvents(score) of the whole piece) */
  index: number;
  /** onset in beats and the longest written length of its notes */
  start: number;
  dur: number;
  /** played measure (0-based) */
  measure: number;
  /** one frame for every hand of the score, also for a resting hand */
  hands: Partial<Record<Hand, HandFrame>>;
}

export interface HandPlan {
  scoreId: string;
  hands: Hand[];
  events: PlanEvent[];
}

// ------------------------------------------------------------------ steps and keys

const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const SHARP_LETTERS = [3, 0, 4, 1, 5, 2, 6];
const FLAT_LETTERS = [6, 2, 5, 1, 4, 0, 3];

/** Diatonic step of a pitch: 7 per octave, by letter (c = 0 … b/h = 6). */
export function stepOf(pitch: number, keySig = 0, acc?: -1 | 1): number {
  const s = spell(pitch, keySig, acc);
  return (s.octave + 1) * 7 + s.letter;
}

/** The key of a diatonic step in the key signature (D major: the f step is fis). */
export function pitchOfStep(step: number, keySig = 0): number {
  const letter = ((step % 7) + 7) % 7;
  const octave = Math.floor(step / 7);
  let pitch = octave * 12 + LETTER_PC[letter];
  if (keySig > 0 && SHARP_LETTERS.slice(0, keySig).includes(letter)) pitch += 1;
  if (keySig < 0 && FLAT_LETTERS.slice(0, -keySig).includes(letter)) pitch -= 1;
  return pitch;
}

/** The black-key group a key belongs to and where it lies there. */
export function landmarkOf(pitch: number): { landmark: Landmark; side: LandmarkSide } {
  const pc = ((pitch % 12) + 12) % 12;
  const landmark: Landmark = pc <= 4 ? 'twins' : 'triplets';
  const side: LandmarkSide = [1, 3, 6, 8, 10].includes(pc) ? 'on' : pc === 0 || pc === 5 ? 'left' : pc === 4 || pc === 11 ? 'right' : 'between';
  return { landmark, side };
}

/** +1: finger numbers rise with the pitch (right hand), -1: they fall (left hand) */
const dirOf = (hand: Hand) => (hand === 'R' ? 1 : -1);

interface Pos {
  steps: number[];
  pitches: number[];
}

const clonePos = (p: Pos): Pos => ({ steps: [...p.steps], pitches: [...p.pitches] });
const toMap = (p: Pos): FingerMap => [...p.pitches] as FingerMap;

function naturalPos(hand: Hand, finger: Finger, step: number, pitch: number, keySig: number): Pos {
  const d = dirOf(hand);
  const steps: number[] = [];
  const pitches: number[] = [];
  for (let i = 1; i <= 5; i++) {
    const st = step + d * (i - finger);
    steps.push(st);
    pitches.push(i === finger ? pitch : pitchOfStep(st, keySig));
  }
  return { steps, pitches };
}

/** fingers strictly in order along the keys (two fingers on one letter only as a chromatic pair, e.g. f and fis) */
function inOrder(hand: Hand, p: Pos): boolean {
  const d = dirOf(hand);
  for (let i = 0; i < 4; i++) {
    const ds = d * (p.steps[i + 1] - p.steps[i]);
    if (ds < 0) return false;
    if (ds === 0 && d * (p.pitches[i + 1] - p.pitches[i]) <= 0) return false;
  }
  return true;
}

const span = (p: Pos) => Math.abs(p.steps[4] - p.steps[0]);

/** Fill the fingers that do not play from the nearest playing finger, in natural spacing. */
function posFromPlays(hand: Hand, plays: { finger: Finger; step: number; pitch: number }[], keySig: number): Pos {
  const d = dirOf(hand);
  const steps: number[] = [];
  const pitches: number[] = [];
  for (let i = 1; i <= 5; i++) {
    const own = plays.find((p) => p.finger === i);
    if (own) {
      steps.push(own.step);
      pitches.push(own.pitch);
      continue;
    }
    const near = [...plays].sort((a, b) => Math.abs(a.finger - i) - Math.abs(b.finger - i) || a.finger - b.finger)[0];
    const st = near.step + d * (i - near.finger);
    steps.push(st);
    pitches.push(pitchOfStep(st, keySig));
  }
  const p = { steps, pitches };
  // interpolated fingers that collide with a playing finger are pushed outwards
  for (let i = 1; i < 5; i++) {
    if (d * (p.steps[i] - p.steps[i - 1]) <= 0 && !plays.some((x) => x.finger === i + 1)) {
      p.steps[i] = p.steps[i - 1] + d;
      p.pitches[i] = pitchOfStep(p.steps[i], keySig);
    }
  }
  for (let i = 3; i >= 0; i--) {
    if (d * (p.steps[i + 1] - p.steps[i]) <= 0 && !plays.some((x) => x.finger === i + 1)) {
      p.steps[i] = p.steps[i + 1] - d;
      p.pitches[i] = pitchOfStep(p.steps[i], keySig);
    }
  }
  return p;
}

/** Push fingers that sit on the thumb's key past it (outwards), for the crossing poses. */
function clearThumb(hand: Hand, p: Pos, keep: number, keySig: number): Pos {
  const d = dirOf(hand);
  const q = clonePos(p);
  for (let i = 1; i < 5; i++) {
    if (i === keep) continue;
    if (q.steps[i] === q.steps[0]) {
      // this finger and everything beyond it move one key further out
      for (let j = i; j < 5; j++) {
        if (j === keep) continue;
        if (d * (q.steps[j] - q.steps[0]) <= 0 || j === i || d * (q.steps[j] - q.steps[j - 1]) <= 0) {
          q.steps[j] = (j === i ? q.steps[0] : q.steps[j - 1]) + d;
          q.pitches[j] = pitchOfStep(q.steps[j], keySig);
        }
      }
    }
  }
  return q;
}

// ------------------------------------------------------------------ derivation

interface HandNote {
  noteIdx: number;
  pitch: number;
  step: number;
  start: number;
  dur: number;
  finger?: Finger;
}

const LOOKAHEAD = 8;

/** Derive the hand positions of a whole score (all measures, both hands). */
export function deriveHandPlan(score: Score): HandPlan {
  const events = buildEvents(score);
  const keySig = score.keySig;
  const hands = (['R', 'L'] as Hand[]).filter((h) => score.notes.some((n) => n.hand === h));
  const plan: PlanEvent[] = events.map((ev, index) => ({
    index, start: ev.start, dur: Math.max(...ev.notes.map((n) => n.dur)), measure: measureOf(score, ev.start), hands: {},
  }));

  for (const hand of hands) {
    const d = dirOf(hand);
    // the onsets of this hand, as lists of notes per event
    const groups: { ev: number; notes: HandNote[] }[] = [];
    events.forEach((ev, i) => {
      const notes = ev.notes
        .filter((n) => n.hand === hand)
        .map((n) => ({ noteIdx: n.idx, pitch: n.pitch, step: stepOf(n.pitch, keySig, n.acc), start: n.start, dur: n.dur, finger: n.finger }))
        .sort((a, b) => a.pitch - b.pitch);
      if (notes.length) groups.push({ ev: i, notes });
    });
    if (!groups.length) continue;
    const handNotes = score.notes.filter((n) => n.hand === hand).sort((a, b) => a.start - b.start);
    // end of the sound of this hand before `beat` (ties included). The groups come in the order of their onsets, so
    // one pass over the notes is enough (a scan per group made long imported pieces slow to open).
    let heard = 0;
    let heardEnd = -Infinity;
    const soundEnd = (beat: number) => {
      for (; heard < handNotes.length && handNotes[heard].start < beat - EPS; heard++) heardEnd = Math.max(heardEnd, handNotes[heard].start + handNotes[heard].dur);
      return heardEnd;
    };

    let pos: Pos | null = null;
    /** distinct positions of this hand so far */
    const shapes: Pos[] = [];
    let last: { finger: Finger; step: number; pitch: number } | null = null;
    const frames = new Map<number, HandFrame>();

    groups.forEach((g, gi) => {
      // upcoming unnumbered notes (for choosing a new position)
      const ahead: number[] = [];
      for (let k = gi + 1; k < groups.length && ahead.length < LOOKAHEAD; k++) {
        if (groups[k].notes.some((n) => n.finger)) break;
        ahead.push(...groups[k].notes.map((n) => n.step));
      }
      const fits = (p: Pos, step: number) => p.steps.includes(step);
      const choose = (candidates: Pos[]): Pos => {
        let best = candidates[0];
        let bestScore = -Infinity;
        for (const c of candidates) {
          if (!inOrder(hand, c)) continue;
          const covered = ahead.filter((s) => fits(c, s)).length;
          const shift = pos ? Math.abs(c.steps[0] - pos.steps[0]) : 0;
          const sc = covered * 10 - shift;
          if (sc > bestScore) {
            bestScore = sc;
            best = c;
          }
        }
        return best;
      };

      // 1. fingers for every note of this group
      const plays: (FingerPlay & { step: number })[] = [];
      const numbered = g.notes.filter((n) => n.finger);
      let base: Pos | null = pos;
      if (numbered.length && base) {
        // numbered notes decide; the others are read from the position the numbered ones lead to
        const tmp = clonePos(base);
        for (const n of numbered) {
          tmp.steps[n.finger! - 1] = n.step;
          tmp.pitches[n.finger! - 1] = n.pitch;
        }
        base = inOrder(hand, tmp) ? tmp : posFromPlays(hand, numbered.map((n) => ({ finger: n.finger!, step: n.step, pitch: n.pitch })), keySig);
      } else if (numbered.length) {
        base = posFromPlays(hand, numbered.map((n) => ({ finger: n.finger!, step: n.step, pitch: n.pitch })), keySig);
      }
      const unnumbered = g.notes.filter((n) => !n.finger);
      let suggested = false;
      if (unnumbered.length && (!base || unnumbered.some((n) => !fits(base!, n.step)))) {
        // a new position that holds all notes of the group (and as many of the next ones as possible)
        const anchor = g.notes[0];
        const candidates: Pos[] = [];
        for (let f = 1 as Finger; f <= 5; f = (f + 1) as Finger) {
          const c = naturalPos(hand, f, anchor.step, anchor.pitch, keySig);
          for (const n of numbered) {
            c.steps[n.finger! - 1] = n.step;
            c.pitches[n.finger! - 1] = n.pitch;
          }
          if (g.notes.every((n) => fits(c, n.step))) candidates.push(c);
        }
        // grips this hand already had (printed earlier) come first: the learner knows them
        const known = shapes.filter((c) => g.notes.every((n) => fits(c, n.step)) && numbered.every((n) => c.steps[n.finger! - 1] === n.step));
        if (known.length) base = choose(known);
        else if (candidates.length) base = choose(candidates);
        else {
          // too wide for five neighbouring keys: outer fingers on the outer notes, the rest spread
          const lo = d > 0 ? g.notes[0] : g.notes[g.notes.length - 1];
          const hi = d > 0 ? g.notes[g.notes.length - 1] : g.notes[0];
          const pl = [{ finger: 1 as Finger, step: lo.step, pitch: lo.pitch }, { finger: 5 as Finger, step: hi.step, pitch: hi.pitch }];
          base = posFromPlays(hand, pl, keySig);
          for (const n of g.notes) if (!fits(base, n.step)) base.steps[2] = n.step;
        }
        suggested = !known.length;
      }
      const used = new Set<number>();
      for (const n of g.notes) {
        let finger = n.finger;
        let source: FingerSource = 'score';
        if (!finger) {
          // the finger on that letter; for a chromatic pair the one with the same pitch
          const idx = base!.steps.map((s, i) => ({ s, i })).filter((x) => x.s === n.step && !used.has(x.i))
            .sort((a, b) => Math.abs(base!.pitches[a.i] - n.pitch) - Math.abs(base!.pitches[b.i] - n.pitch))[0]?.i ?? 0;
          finger = (idx + 1) as Finger;
          source = suggested ? 'suggested' : 'position';
        }
        used.add(finger - 1);
        plays.push({ noteIdx: n.noteIdx, pitch: n.pitch, finger, source, start: n.start, dur: n.dur, step: n.step });
      }

      // 2. the movement
      const restEnd = soundEnd(g.notes[0].start);
      const inRest = pos !== null && restEnd < g.notes[0].start - EPS;
      const restBeats = inRest ? g.notes[0].start - restEnd : 0;
      const lead = [...plays].sort((a, b) => a.finger - b.finger)[0];
      let kind: MoveKind;
      let after: Pos;
      let pose: Pos;
      let pivot: Finger | undefined;
      const before = pos;
      if (!before) {
        kind = 'start';
        after = posFromPlays(hand, plays, keySig);
        if (plays.some((p) => p.source !== 'score') && base) after = clonePos(base);
        for (const p of plays) {
          after.steps[p.finger - 1] = p.step;
          after.pitches[p.finger - 1] = p.pitch;
        }
        pose = after;
      } else {
        const moving = plays.filter((p) => before.steps[p.finger - 1] !== p.step);
        const slid = clonePos(before);
        for (const p of plays) {
          slid.steps[p.finger - 1] = p.step;
          slid.pitches[p.finger - 1] = p.pitch;
        }
        if (!moving.length && inOrder(hand, slid)) {
          kind = 'none';
          after = slid;
          pose = after;
        } else if (moving.length === 0) {
          kind = 'contract';
          after = slid;
          pose = after;
        } else {
          const p = plays.length === 1 ? plays[0] : null;
          const rel = p && last ? (p.step - last.step) * d : 0;
          const off = p ? (p.step - before.steps[p.finger - 1]) * d : 0;
          const natural = p ? naturalPos(hand, p.finger, p.step, p.pitch, keySig) : posFromPlays(hand, plays, keySig);
          let decided: MoveKind | null = null;
          if (p && last && !inRest && p.finger === 1 && last.finger !== 1 && rel > 0 && rel <= 3) {
            decided = 'thumb-under';
            pivot = last.finger;
            after = natural;
            // the moment of passing: the other fingers still where they were, the thumb tucked under them
            const q = clonePos(before);
            q.steps[0] = p.step;
            q.pitches[0] = p.pitch;
            pose = clearThumb(hand, q, -1, keySig);
          } else if (p && last && !inRest && last.finger === 1 && p.finger !== 1 && rel < 0 && rel >= -3) {
            decided = 'finger-over';
            pivot = 1;
            after = natural;
            const q = clonePos(natural);
            q.steps[0] = before.steps[0];
            q.pitches[0] = before.pitches[0];
            pose = clearThumb(hand, q, p.finger - 1, keySig);
          } else {
            after = natural;
            pose = natural;
          }
          if (!decided && p && !inRest && Math.abs(off) <= 2 && last) {
            // A: only this finger moves
            const single = clonePos(before);
            single.steps[p.finger - 1] = p.step;
            single.pitches[p.finger - 1] = p.pitch;
            const anchorKept = last.finger === p.finger || single.steps[last.finger - 1] === last.step;
            if (inOrder(hand, single) && anchorKept && last.finger !== p.finger) {
              decided = span(single) > span(before) ? 'stretch' : span(single) < span(before) ? 'contract' : null;
              if (decided) after = pose = single;
            }
            if (!decided) {
              // B: the fingers beyond it move along, the previous finger stays
              const group = clonePos(before);
              for (let i = 0; i < 5; i++) {
                const beyond = off > 0 ? i >= p.finger - 1 : i <= p.finger - 1;
                if (!beyond) continue;
                group.steps[i] += off * d;
                group.pitches[i] = i === p.finger - 1 ? p.pitch : pitchOfStep(group.steps[i], keySig);
              }
              if (inOrder(hand, group) && last.finger !== p.finger && group.steps[last.finger - 1] === last.step && span(group) > span(before)) {
                decided = 'stretch';
                after = pose = group;
              }
            }
          }
          if (!decided && !p) {
            // chords: keep the thumb if the grip can be reached from it
            const chord = posFromPlays(hand, plays, keySig);
            after = pose = chord;
            const shift = chord.steps[0] - before.steps[0];
            // a finger that keeps its key holds the hand: the grip only opens or closes around it
            const held = plays.some((x) => before.steps[x.finger - 1] === x.step);
            if (shift === 0 || (held && Math.abs(shift) <= 2)) {
              decided = span(chord) > span(before) ? 'stretch' : span(chord) < span(before) ? 'contract' : shift === 0 ? 'stretch' : null;
            }
          }
          if (!decided) decided = Math.abs(after!.steps[0] - before.steps[0]) >= 5 ? 'jump' : 'shift';
          kind = decided;
        }
      }

      const leadFrom = before ? before.pitches[lead.finger - 1] : lead.pitch;
      const leadFromStep = before ? before.steps[lead.finger - 1] : lead.step;
      const move: HandMove = {
        kind, finger: lead.finger, from: leadFrom, to: lead.pitch,
        thumbFrom: before ? before.pitches[0] : after!.pitches[0], thumbTo: after!.pitches[0],
        whiteKeys: lead.step - leadFromStep, handShift: before ? after!.steps[0] - before.steps[0] : 0,
        direction: lead.pitch > leadFrom ? 'up' : lead.pitch < leadFrom ? 'down' : 'none',
        inRest, restBeats,
      };
      if (pivot) move.pivot = pivot;
      if (kind === 'jump' || kind === 'shift' || kind === 'start') {
        const lm = landmarkOf(lead.pitch);
        move.landmark = lm.landmark;
        move.landmarkSide = lm.side;
      }
      if (kind === 'jump' && lead.pitch !== leadFrom && (lead.pitch - leadFrom) % 12 === 0) move.octaves = Math.abs(lead.pitch - leadFrom) / 12;
      if (kind === 'none' || kind === 'contract' || kind === 'stretch' || kind === 'thumb-under' || kind === 'finger-over') {
        delete move.landmark;
      }

      if (kind !== 'none') {
        // a new position: fingers that will play a black key of their letter soon lie on it already (fis, not f)
        const soon: { step: number; pitch: number }[] = [];
        for (let k = gi + 1; k < groups.length && soon.length < LOOKAHEAD; k++) soon.push(...groups[k].notes);
        const playing = new Set(plays.map((x) => x.finger - 1));
        const tuned = clonePos(after!);
        for (let i = 0; i < 5; i++) {
          if (playing.has(i)) continue;
          const n = soon.find((x) => x.step === tuned.steps[i]);
          if (n) tuned.pitches[i] = n.pitch;
        }
        if (inOrder(hand, tuned)) {
          if (pose! === after!) pose = tuned;
          after = tuned;
        }
        move.thumbTo = after!.pitches[0];
      }
      frames.set(g.ev, {
        hand, playing: true, before: toMap(before ?? after!), pose: toMap(pose!), after: toMap(after!),
        beforeSteps: [...(before ?? after!).steps], afterSteps: [...after!.steps],
        plays: plays.map(({ step: _s, ...rest }) => rest), move,
      });
      pos = after!;
      if (!shapes.some((x) => x.pitches.every((v, i) => v === pos!.pitches[i]))) shapes.push(clonePos(pos));
      const top = [...plays].sort((a, b) => (d > 0 ? b.pitch - a.pitch : a.pitch - b.pitch))[0];
      last = plays.length === 1 ? plays[0] : { finger: top.finger, step: top.step, pitch: top.pitch };
    });

    // resting frames: the hand stays where it is (before its first note: already in its start position)
    let current: FingerMap = frames.get(groups[0].ev)!.after;
    let currentSteps: number[] = frames.get(groups[0].ev)!.afterSteps;
    plan.forEach((ev, i) => {
      const f = frames.get(i);
      if (f) {
        ev.hands[hand] = f;
        current = f.after;
        currentSteps = f.afterSteps;
        return;
      }
      ev.hands[hand] = {
        hand, playing: false, before: current, pose: current, after: current, beforeSteps: currentSteps, afterSteps: currentSteps, plays: [],
        move: { kind: 'none', finger: 1, from: current[0], to: current[0], thumbFrom: current[0], thumbTo: current[0], whiteKeys: 0, handShift: 0, direction: 'none', inRest: false, restBeats: 0 },
      };
    });
  }
  return { scoreId: score.id, hands, events: plan };
}

// ------------------------------------------------------------------ queries

/** The plan event with this onset (beats), or undefined. */
export function planEventAt(plan: HandPlan, start: number): PlanEvent | undefined {
  // the events are in the order of their onsets: binary search (this is asked for every grip of a passage)
  let lo = 0;
  let hi = plan.events.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const e = plan.events[mid];
    if (Math.abs(e.start - start) < EPS) return e;
    if (e.start < start) lo = mid + 1;
    else hi = mid - 1;
  }
  return undefined;
}

/** The next event (after `index`) at which `hand` plays, or undefined. */
export function nextPlayed(plan: HandPlan, index: number, hand: Hand): PlanEvent | undefined {
  for (let i = index + 1; i < plan.events.length; i++) if (plan.events[i].hands[hand]?.playing) return plan.events[i];
  return undefined;
}

/** Where a hand should be placed before a passage that starts at `fromBeat`: the position of its first note from there on. */
export function startPosition(plan: HandPlan, hand: Hand, fromBeat = 0): HandFrame | undefined {
  const first = plan.events.find((e) => e.start >= fromBeat - EPS && e.hands[hand]?.playing);
  return first?.hands[hand];
}

/** Movements that need a hint: everything except none (and start, which the start card explains). */
export function isHintedMove(kind: MoveKind): boolean {
  return kind !== 'none' && kind !== 'start';
}
