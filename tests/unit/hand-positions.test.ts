// Hand positions derived from the fingering (shared/engine/handPositions.ts): every fingered curriculum piece gives
// possible positions, every change of position is a named movement, and the unit-1 cases the learner asked about
// (the thumb from C to F in a rest, the octave jumps of "Find every C") come out as such.

import { describe, expect, it } from 'vitest';
import '../../src/shared/curriculum';
import { getScore } from '../../src/shared/curriculum';
import { registry } from '../../src/shared/curriculum/registry';
import { deriveHandPlan, isHintedMove, landmarkOf, planEventAt, pitchOfStep, startPosition, stepOf, type HandFrame, type HandPlan } from '../../src/shared/engine/handPositions';
import { parseScoreText } from '../../src/shared/parser';
import type { Hand, Score } from '../../src/shared/score';

const fingered = [...registry.values()].map((c) => c.score).filter((s) => s.notes.some((n) => n.finger));

function frames(plan: HandPlan, hand: Hand): { start: number; f: HandFrame }[] {
  return plan.events.filter((e) => e.hands[hand]?.playing).map((e) => ({ start: e.start, f: e.hands[hand]! }));
}

const at = (plan: HandPlan, start: number, hand: Hand) => planEventAt(plan, start)!.hands[hand]!;

describe('steps and landmarks', () => {
  it('counts white keys by letter and follows the key signature', () => {
    expect(stepOf(60)).toBe(35);
    expect(stepOf(72) - stepOf(60)).toBe(7);
    expect(stepOf(66, 0, 1)).toBe(stepOf(65)); // fis sits on the f step
    expect(pitchOfStep(stepOf(65), 2)).toBe(66); // D major: the f step is fis
    expect(pitchOfStep(stepOf(71), -1)).toBe(70); // F major: b
  });

  it('names the black-key group next to a key', () => {
    expect(landmarkOf(60)).toEqual({ landmark: 'twins', side: 'left' });
    expect(landmarkOf(62)).toEqual({ landmark: 'twins', side: 'between' });
    expect(landmarkOf(64)).toEqual({ landmark: 'twins', side: 'right' });
    expect(landmarkOf(65)).toEqual({ landmark: 'triplets', side: 'left' });
    expect(landmarkOf(71)).toEqual({ landmark: 'triplets', side: 'right' });
    expect(landmarkOf(66)).toEqual({ landmark: 'triplets', side: 'on' });
  });
});

describe.each(fingered.map((s) => [s.id, s] as const))('every fingered piece: %s', (_id, score: Score) => {
  const plan = deriveHandPlan(score);

  it('has a frame for every event and hand, starting with "start"', () => {
    for (const e of plan.events) for (const h of plan.hands) expect(e.hands[h], `${e.index} ${h}`).toBeDefined();
    for (const h of plan.hands) expect(frames(plan, h)[0].f.move.kind).toBe('start');
  });

  it('gives possible positions: fingers in order, a playable span, the played keys under the playing fingers', () => {
    for (const h of plan.hands) {
      const d = h === 'R' ? 1 : -1;
      for (const { start, f } of frames(plan, h)) {
        const where = `${h} beat ${start}`;
        for (let i = 0; i < 4; i++) expect(d * (f.after[i + 1] - f.after[i]), `${where}: finger ${i + 1}/${i + 2}`).toBeGreaterThan(0);
        const steps = f.afterSteps;
        for (const p of f.plays) expect(steps[p.finger - 1], `${where}: step of finger ${p.finger}`).toBe(stepOf(p.pitch, score.keySig, score.notes[p.noteIdx].acc));
        expect(Math.abs(steps[4] - steps[0]), `${where}: span`).toBeLessThanOrEqual(9);
        expect(new Set(f.plays.map((p) => p.finger)).size, `${where}: one finger per note`).toBe(f.plays.length);
        for (const p of f.plays) expect(f.pose[p.finger - 1], `${where}: finger ${p.finger}`).toBe(p.pitch);
        for (const p of f.plays) expect(f.after[p.finger - 1], `${where}: finger ${p.finger} stays`).toBe(p.pitch);
      }
    }
  });

  it('keeps every printed finger number', () => {
    for (const h of plan.hands) {
      for (const { f } of frames(plan, h)) {
        for (const p of f.plays) {
          const n = score.notes[p.noteIdx];
          if (n.finger) {
            expect(p.finger).toBe(n.finger);
            expect(p.source).toBe('score');
          }
        }
      }
    }
  });

  it('names every change of position: a finger that has to go to another key is never "none"', () => {
    for (const h of plan.hands) {
      for (const { start, f } of frames(plan, h).slice(1)) {
        const moved = f.plays.some((p) => f.beforeSteps[p.finger - 1] !== stepOf(p.pitch, score.keySig, score.notes[p.noteIdx].acc));
        if (moved) expect(f.move.kind, `${h} beat ${start}`).not.toBe('none');
        if (f.move.kind === 'none') expect(f.afterSteps, `${h} beat ${start}`).toEqual(f.beforeSteps);
      }
    }
  });

  it('describes each move consistently', () => {
    for (const h of plan.hands) {
      for (const { f } of frames(plan, h)) {
        const m = f.move;
        expect(m.to).toBe(f.plays.find((p) => p.finger === m.finger)!.pitch);
        expect(m.thumbFrom).toBe(f.before[0]);
        expect(m.thumbTo).toBe(f.after[0]);
        if (m.kind === 'thumb-under') expect(m.finger).toBe(1);
        if (m.kind === 'thumb-under' || m.kind === 'finger-over') expect(m.pivot).toBeDefined();
        if (m.kind === 'jump') expect(Math.abs(m.handShift)).toBeGreaterThanOrEqual(5);
        if (m.kind === 'shift') expect(Math.abs(m.handShift)).toBeLessThan(5);
        if (!m.inRest) expect(m.restBeats).toBe(0);
      }
    }
  });
});

describe('the unit-1 cases', () => {
  it('C D E – F G A H: the thumb moves from C to F in the rest, and back to C in the second rest', () => {
    const plan = deriveHandPlan(getScore('u1-weisse-tasten')!);
    const r = frames(plan, 'R');
    // c d e in the C position
    expect(r.slice(0, 3).map((x) => x.f.move.kind)).toEqual(['start', 'none', 'none']);
    expect(r[0].f.after).toEqual([60, 62, 64, 65, 67]);
    const toF = at(plan, 4, 'R');
    expect(toF.move).toMatchObject({ kind: 'shift', finger: 1, from: 60, to: 65, thumbFrom: 60, thumbTo: 65, inRest: true, restBeats: 1, direction: 'up', handShift: 3, landmark: 'triplets', landmarkSide: 'left' });
    expect(toF.after).toEqual([65, 67, 69, 71, 72]);
    // g a h c'' in the F position: no more moves until the rest of bar 5
    expect(r.filter((x) => x.start > 4 && x.start < 18).every((x) => x.f.move.kind === 'none')).toBe(true);
    expect(at(plan, 18, 'R').move).toMatchObject({ kind: 'shift', finger: 3, to: 64, thumbFrom: 65, thumbTo: 60, inRest: true, direction: 'down' });
    // only these two moves in the whole piece
    expect(r.filter((x) => isHintedMove(x.f.move.kind)).map((x) => x.start)).toEqual([4, 18]);
  });

  it('Find every C: finger 3 jumps an octave up and back (right), then down and up (left), looking for the twins', () => {
    const plan = deriveHandPlan(getScore('u1-c-finden')!);
    const r = frames(plan, 'R');
    expect(r.map((x) => x.f.plays[0].finger)).toEqual([3, 3, 3]);
    expect(r[0].f.after).toEqual([57, 59, 60, 62, 64]); // middle finger on c¹: thumb on a, little finger on e¹
    expect(r[1].f.move).toMatchObject({ kind: 'jump', finger: 3, from: 60, to: 72, octaves: 1, whiteKeys: 7, direction: 'up', landmark: 'twins', landmarkSide: 'left', inRest: false });
    expect(r[2].f.move).toMatchObject({ kind: 'jump', from: 72, to: 60, octaves: 1, direction: 'down' });
    const l = frames(plan, 'L');
    expect(l.map((x) => x.f.move.kind)).toEqual(['start', 'jump', 'jump']);
    expect(l[0].f.after).toEqual([52, 50, 48, 47, 45]); // left hand: thumb on e, middle finger on c
    expect(l[1].f.move).toMatchObject({ from: 48, to: 36, octaves: 1, direction: 'down', landmark: 'twins' });
    expect(l[2].f.move).toMatchObject({ from: 36, to: 48, octaves: 1, direction: 'up' });
    // the left hand already lies in its start position while the right hand plays
    expect(plan.events[0].hands.L).toMatchObject({ playing: false, pose: [52, 50, 48, 47, 45] });
    expect(startPosition(plan, 'L')!.plays[0]).toMatchObject({ pitch: 48, finger: 3 });
  });

  it('Twins and triplets: fingers 2-3-4 on the black keys stay put, rests included', () => {
    const plan = deriveHandPlan(getScore('u1-schwarze-tasten')!);
    for (const h of ['R', 'L'] as const) expect(frames(plan, h).slice(1).every((x) => x.f.move.kind === 'none')).toBe(true);
    expect(frames(plan, 'R')[0].f.after.slice(1, 4)).toEqual([66, 68, 70]);
  });
});

describe('long pieces', () => {
  // an imported piece has thousands of notes and no finger numbers: one pass, not a scan per note
  const base = getScore('u16-greensleeves')!;
  const span = Math.ceil(Math.max(...base.notes.map((n) => n.start + n.dur)) / 4) * 4 + 12;
  const long: Score = { ...base, id: 'long', notes: Array.from({ length: 30 }, (_, r) => base.notes.map((n) => ({ ...n, finger: undefined, start: n.start + r * span }))).flat() };

  it('finds every event by its onset, and nothing in between', () => {
    const plan = deriveHandPlan(long);
    expect(plan.events.length).toBeGreaterThan(3000);
    for (const e of plan.events) expect(planEventAt(plan, e.start)).toBe(e);
    expect(planEventAt(plan, plan.events[0].start - 1)).toBeUndefined();
    expect(planEventAt(plan, (plan.events[0].start + plan.events[1].start) / 2)).toBeUndefined();
    expect(planEventAt(plan, plan.events.at(-1)!.start + 1)).toBeUndefined();
  });

  it('sees the rest between the repeats: the hand moves in it, as in the piece itself', () => {
    const plan = deriveHandPlan(long);
    const one = deriveHandPlan({ ...base, notes: base.notes.map((n) => ({ ...n, finger: undefined })) });
    // the first repeat is the piece itself
    for (const h of one.hands) {
      const a = frames(one, h);
      const b = frames(plan, h).slice(0, a.length);
      expect(b.map((x) => [x.f.move.kind, x.f.move.inRest, x.f.move.restBeats])).toEqual(a.map((x) => [x.f.move.kind, x.f.move.inRest, x.f.move.restBeats]));
      // and the second one starts after a silence of at least the gap between the repeats
      const next = frames(plan, h)[a.length];
      if (next.f.move.kind !== 'none') expect(next.f.move.inRest).toBe(true);
    }
  });
});

describe('crossings, stretches and inferred fingers', () => {
  it('scales: the thumb passes under 3 and 4 going up, 3 and 4 cross over the thumb coming down', () => {
    const plan = deriveHandPlan(getScore('u11-c-dur-2-oktaven')!);
    const moves = frames(plan, 'R').filter((x) => isHintedMove(x.f.move.kind)).map((x) => [x.f.move.kind, x.f.move.finger, x.f.move.pivot, x.f.move.to]);
    expect(moves).toEqual([
      ['thumb-under', 1, 3, 65], ['thumb-under', 1, 4, 72], ['thumb-under', 1, 3, 77],
      ['finger-over', 3, 1, 76], ['finger-over', 4, 1, 71], ['finger-over', 3, 1, 64],
    ]);
    // while passing, the thumb is tucked under: its key lies between the other fingers' keys
    const under = at(plan, 1.5, 'R');
    expect(under.pose[0]).toBe(65);
    expect(under.pose[2]).toBe(64);
    expect(under.after).toEqual([65, 67, 69, 71, 72]);
    const left = deriveHandPlan(getScore('u11-g-dur-links')!);
    expect(frames(left, 'L').filter((x) => isHintedMove(x.f.move.kind)).map((x) => x.f.move.kind)).toEqual(['finger-over', 'thumb-under']);
  });

  it('broken chords stretch the hand; a semitone squeeze contracts it', () => {
    const arp = deriveHandPlan(getScore('u11-arpeggio-c')!);
    const kinds = frames(arp, 'R').slice(0, 4).map((x) => x.f.move.kind);
    expect(kinds).toEqual(['start', 'stretch', 'stretch', 'stretch']);
    expect(frames(arp, 'R')[3].f.after).toEqual([60, 64, 67, 69, 72]);
    const sq = deriveHandPlan(getScore('u5-aufloesung')!);
    expect(at(sq, 2, 'R').move.kind).toBe('contract');
    expect(at(sq, 2, 'R').after.slice(0, 2)).toEqual([65, 66]);
  });

  it('notes without a number: the finger on that key (position) or a suggested new position', () => {
    const inPos = deriveHandPlan(parseScoreText("R: c'4-1 d' e' f' | g'1 |"));
    expect(frames(inPos, 'R').map((x) => [x.f.plays[0].finger, x.f.plays[0].source])).toEqual([[1, 'score'], [2, 'position'], [3, 'position'], [4, 'position'], [5, 'position']]);
    const out = deriveHandPlan(parseScoreText("R: c'4-1 d' e'2 | a'4 h' c''2 |"));
    const a = frames(out, 'R')[3].f;
    expect(a.plays[0].source).toBe('suggested');
    // the new position holds a h c'' together: one shift instead of three
    expect(frames(out, 'R').slice(3).map((x) => x.f.move.kind)).toEqual(['shift', 'none', 'none']);
    // nothing printed at all: still a sensible start
    const none = deriveHandPlan(parseScoreText("R: e'4 f' g' a' |"));
    expect(frames(none, 'R')[0].f.move.kind).toBe('start');
    expect(frames(none, 'R').slice(1).every((x) => x.f.move.kind === 'none')).toBe(true);
  });

  it('chords: every note gets its own finger', () => {
    const plan = deriveHandPlan(getScore('u6-c-f-g7')!);
    for (const { f } of frames(plan, 'L')) expect(f.plays.map((p) => p.finger).sort()).toEqual([...new Set(f.plays.map((p) => p.finger))].sort());
  });
});
