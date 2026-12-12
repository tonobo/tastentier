// Echo ("Vor- und Nachspielen"): chunks and their slots on the beat grid, which keys belong to the learner's turn
// and how they are shifted onto the chunk's timeline, the scoring of a turn, and the order of the turns.

import { describe, expect, it } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import {
  ECHO_DECIDE_LEAD_MS, ECHO_MAX_REPEATS, echoChunks, echoClicks, echoFinal, echoPair, echoRight, echoScoreView, echoWhole, EchoProgress, scoreEchoTurn, turnEvents,
} from '../../src/shared/engine/echo';
import { windowsFor } from '../../src/shared/engine/play';
import type { RawEvent } from '../../src/shared/midi';
import { actionsToRaw, performNotes } from '../../src/shared/perform';
import { measureCount, measureStart, selectNotes, type Score, type ScoreNote } from '../../src/shared/score';

/** 4/4, one quarter per beat, `bars` bars, right hand only (C D E F …). */
function scale(bars: number, opts: Partial<Score> = {}): Score {
  const notes: ScoreNote[] = [];
  const steps = [60, 62, 64, 65, 67, 69, 71, 72];
  const start = opts.pickup ?? 0;
  if (start) notes.push({ pitch: 55, start: 0, dur: start, hand: 'R' });
  for (let i = 0; i < bars * 4; i++) notes.push({ pitch: steps[i % steps.length], start: start + i, dur: 1, hand: 'R' });
  return { id: 'test-scale', title: 'Scale', timeSig: [4, 4], keySig: 0, tempo: 60, clefs: { R: 'treble', L: 'bass' }, notes, ...opts };
}

/** A perfect performance of measures from..to, on the timeline of the measure `from` (ms). */
function perfect(score: Score, from: number, to: number, beatMs: number, shiftMs = 0, opts: { skip?: number; wrongAt?: number } = {}): RawEvent[] {
  const notes = selectNotes(score, { hands: 'both', fromMeasure: from, toMeasure: to });
  const raw = actionsToRaw(performNotes(notes, { beatMs, originBeat: measureStart(score, from), skip: opts.skip !== undefined ? (_n, i) => i === opts.skip : undefined }));
  if (opts.wrongAt !== undefined) raw.push([opts.wrongAt, 1, 99, 70], [opts.wrongAt + 100, 0, 99, 0]);
  return raw.map((e) => [e[0] + shiftMs, e[1], e[2], e[3]] as RawEvent).sort((a, b) => a[0] - b[0]);
}

describe('echo chunks', () => {
  it('cuts the selection into chunks of 1 or 2 bars, each turn a whole number of bars', () => {
    const s = scale(5);
    const one = echoChunks(s, { hands: 'both', from: 0, to: 4 }, 1);
    expect(one.map((c) => [c.from, c.to])).toEqual([[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]]);
    expect(one.every((c) => c.slotBeats === 4 && c.offset === 0 && c.length === 4)).toBe(true);
    const two = echoChunks(s, { hands: 'both', from: 1, to: 4 }, 2);
    expect(two.map((c) => [c.from, c.to, c.origin, c.slotBeats])).toEqual([[1, 2, 4, 8], [3, 4, 12, 8]]);
    // an odd number of bars: the last chunk is one bar long
    expect(echoChunks(s, { hands: 'both', from: 0, to: 4 }, 2).map((c) => [c.from, c.to, c.slotBeats])).toEqual([[0, 1, 8], [2, 3, 8], [4, 4, 4]]);
  });

  it('puts a pickup together with the bar it leads into, at the end of its turn', () => {
    const s = scale(3, { pickup: 1 });
    expect(measureCount(s)).toBe(4);
    const chunks = echoChunks(s, { hands: 'both', from: 0, to: 3 }, 1);
    expect(chunks[0]).toMatchObject({ from: 0, to: 1, origin: 0, length: 5, slotBeats: 8, offset: 3 });
    expect(chunks.slice(1).map((c) => [c.from, c.to, c.offset])).toEqual([[2, 2, 0], [3, 3, 0]]);
    // the whole selection with the pickup: the music ends with the turn
    expect(echoWhole(s, 0, 3)).toMatchObject({ length: 13, slotBeats: 16, offset: 3 });
  });

  it('leaves out chunks with nothing to play for the chosen hand', () => {
    const s = scale(2);
    s.notes.push({ pitch: 48, start: 4, dur: 4, hand: 'L' });
    expect(echoChunks(s, { hands: 'L', from: 0, to: 1 }, 1).map((c) => [c.from, c.index])).toEqual([[1, 0]]);
  });
});

describe('echo slots on the beat grid', () => {
  it('alternates the app and the learner, the learner in the very next bars', () => {
    const s = scale(4);
    const [c0, c1] = echoChunks(s, { hands: 'both', from: 0, to: 3 }, 2);
    const p0 = echoPair(c0, 4); // after one bar of count-in
    expect([p0.app.start, p0.app.content, p0.user.start, p0.user.content, p0.end]).toEqual([4, 4, 12, 12, 20]);
    const p1 = echoPair(c1, p0.end);
    expect([p1.app.start, p1.user.start, p1.end]).toEqual([20, 28, 36]);
    const f = echoFinal(echoWhole(s, 0, 3), p1.end, 4);
    expect([f.cue.start, f.cue.end, f.user.start, f.user.content, f.end]).toEqual([36, 40, 40, 40, 56]);
  });

  it('clicks every beat without a gap, with the accent on every downbeat', () => {
    const clicks = echoClicks(0, 12, 4, 1);
    expect(clicks.map((c) => c.beat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(clicks.filter((c) => c.accent).map((c) => c.beat)).toEqual([0, 4, 8]);
    // continuing from a later slot keeps the bar grid
    expect(echoClicks(12, 16, 4, 1).filter((c) => c.accent).map((c) => c.beat)).toEqual([12]);
    // 6/8: beats are eighths, a bar has 3 quarters
    expect(echoClicks(0, 3, 3, 0.5).map((c) => c.accent)).toEqual([true, false, false, false, false, false]);
  });
});

describe('the learner\'s turn', () => {
  const s = scale(2);
  const beatMs = 500;

  it('takes the keys of the turn and shifts them onto the chunk timeline', () => {
    const [c0] = echoChunks(s, { hands: 'both', from: 0, to: 1 }, 1);
    const pair = echoPair(c0, 4);
    // the learner plays bar 1 perfectly in their turn (run beats 8–12), and along with the app before (ignored)
    const along = perfect(s, 0, 0, beatMs, pair.app.content * beatMs);
    const own = perfect(s, 0, 0, beatMs, pair.user.content * beatMs);
    const events = turnEvents([...along, ...own], pair.user, beatMs);
    expect(events.filter((e) => e[1] === 1).map((e) => e[0])).toEqual([0, 500, 1000, 1500]);
    const r = scoreEchoTurn(s, { hands: 'both', from: 0, to: 0, bpm: 120 }, events);
    expect(r.right).toBe(true);
    expect(r.play.wrongNotes).toBe(0);
    expect(r.play.counts.perfekt).toBe(4);
  });

  it('counts an early first note, but nothing before the match window or after the decision', () => {
    const [c0] = echoChunks(s, { hands: 'both', from: 0, to: 0 }, 1);
    const pair = echoPair(c0, 4);
    const t0 = pair.user.content * beatMs;
    const w = windowsFor(beatMs);
    const raw: RawEvent[] = [
      [t0 - w.match - 50, 1, 70, 60], // during the app's turn: not the learner's
      [t0 - 60, 1, 60, 70], // early first note: counts
      [pair.user.end * beatMs - ECHO_DECIDE_LEAD_MS + 5, 1, 72, 70], // after the decision
    ];
    expect(turnEvents(raw, pair.user, beatMs).map((e) => [e[0], e[2]])).toEqual([[-60, 60]]);
  });

  it('judges with the play-mode windows: a late note, a missing note or a wrong key make the turn wrong', () => {
    const ok = perfect(s, 1, 1, beatMs);
    expect(scoreEchoTurn(s, { hands: 'both', from: 1, to: 1, bpm: 120 }, ok).right).toBe(true);
    const missing = perfect(s, 1, 1, beatMs, 0, { skip: 2 });
    expect(scoreEchoTurn(s, { hands: 'both', from: 1, to: 1, bpm: 120 }, missing).right).toBe(false);
    const wrong = perfect(s, 1, 1, beatMs, 0, { wrongAt: 700 });
    expect(scoreEchoTurn(s, { hands: 'both', from: 1, to: 1, bpm: 120 }, wrong).right).toBe(false);
    // the whole turn a little late but inside "ok" is still right; far off is not
    expect(scoreEchoTurn(s, { hands: 'both', from: 1, to: 1, bpm: 120 }, perfect(s, 1, 1, beatMs, 120)).right).toBe(true);
    expect(scoreEchoTurn(s, { hands: 'both', from: 1, to: 1, bpm: 120 }, perfect(s, 1, 1, beatMs, 300)).right).toBe(false);
    expect(echoRight({ totalNotes: 0, counts: { perfekt: 0, gut: 0, ok: 0, verpasst: 0 }, wrongNotes: 0 })).toBe(false);
  });

  it('treats a fermata as an ordinary note: the metronome does not wait', () => {
    const f = scale(1);
    f.notes[3] = { ...f.notes[3], fermata: true };
    f.fermataCounts = true;
    const view = echoScoreView(f);
    expect(view.notes.some((n) => n.fermata)).toBe(false);
    expect(view.fermataCounts).toBe(false);
    expect(f.notes[3].fermata).toBe(true); // the piece itself is untouched
    expect(scoreEchoTurn(f, { hands: 'both', from: 0, to: 0, bpm: 120 }, perfect(f, 0, 0, beatMs)).right).toBe(true);
  });

  it('scores a real curriculum piece played back in its turn', () => {
    const lamm = getScore('u2-lamm')!;
    const bpm = lamm.tempo * 0.6;
    const bm = 60_000 / bpm;
    const chunks = echoChunks(lamm, { hands: 'both', from: 0, to: measureCount(lamm) - 1 }, 2);
    expect(chunks.length).toBeGreaterThan(1);
    const pair = echoPair(chunks[1], 20);
    const raw = perfect(lamm, chunks[1].from, chunks[1].to, bm, pair.user.content * bm);
    const r = scoreEchoTurn(lamm, { hands: 'both', from: chunks[1].from, to: chunks[1].to, bpm }, turnEvents(raw, pair.user, bm));
    expect(r.right).toBe(true);
    expect(r.play.totalNotes).toBe(selectNotes(lamm, { fromMeasure: chunks[1].from, toMeasure: chunks[1].to }).length);
  });
});

describe('the order of the turns', () => {
  const chunks = [{ index: 0, from: 0, to: 1 }, { index: 1, from: 2, to: 3 }, { index: 2, from: 4, to: 4 }];

  it('goes on after a right chunk and ends with the final pass', () => {
    const p = new EchoProgress(chunks);
    expect(p.current).toEqual({ kind: 'chunk', index: 0, attempt: 1 });
    expect(p.record(true)).toEqual({ verdict: 'right', step: { kind: 'chunk', index: 1, attempt: 1 } });
    expect(p.record(true).step).toEqual({ kind: 'chunk', index: 2, attempt: 1 });
    expect(p.record(true).step).toEqual({ kind: 'final' });
    expect(p.record(false)).toEqual({ verdict: 'wrong', step: { kind: 'done' } });
    expect(p.finalRight).toBe(false);
    expect(p.summary().map((c) => [c.tries, c.right])).toEqual([[1, true], [1, true], [1, true]]);
  });

  it('repeats a wrong chunk, at most ECHO_MAX_REPEATS times, then goes on and marks it', () => {
    const p = new EchoProgress(chunks);
    p.record(true);
    for (let i = 1; i <= ECHO_MAX_REPEATS; i++) expect(p.record(false)).toEqual({ verdict: 'repeat', step: { kind: 'chunk', index: 1, attempt: i + 1 } });
    expect(p.record(false)).toEqual({ verdict: 'giveUp', step: { kind: 'chunk', index: 2, attempt: 1 } });
    expect(p.summary()[1]).toEqual({ index: 1, from: 2, to: 3, tries: ECHO_MAX_REPEATS + 1, right: false });
  });

  it('a chunk right at the second try counts its tries', () => {
    const p = new EchoProgress(chunks, 1);
    expect(p.record(false).verdict).toBe('repeat');
    expect(p.record(true)).toEqual({ verdict: 'right', step: { kind: 'chunk', index: 1, attempt: 1 } });
    expect(p.summary()[0]).toMatchObject({ tries: 2, right: true });
    // with one repeat allowed, the second wrong try already moves on
    expect(p.record(false).verdict).toBe('repeat');
    expect(p.record(false).verdict).toBe('giveUp');
  });

  it('a selection of one chunk has no final pass', () => {
    const p = new EchoProgress([chunks[0]]);
    expect(p.record(true)).toEqual({ verdict: 'right', step: { kind: 'done' } });
    expect(new EchoProgress([]).current).toEqual({ kind: 'done' });
  });
});
