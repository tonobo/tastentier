// Integration of repeats (notation package) with the practice data (engine package): a score with
// repeat signs is played as the expanded sequence, but everything the learner or the teacher reads
// names the measure numbers printed in the music.

import { describe, expect, it } from 'vitest';
import { noteRowsFromLearn, noteRowsFromPlay } from '../../src/server/attemptStats';
import { scoreAttempt } from '../../src/shared/engine/attempt';
import { replayWait } from '../../src/shared/engine/wait';
import type { RawEvent } from '../../src/shared/midi';
import { parseScoreText } from '../../src/shared/parser';
import { actionsToRaw, performNotes } from '../../src/shared/perform';
import { measureLabel, measurePass, measureRangeLabel, playedMeasuresOf, writtenMeasureIndex, writtenMeasureNumber } from '../../src/shared/repeats';
import { buildEvents, measureCount, measureStart, selectNotes } from '../../src/shared/score';

// written: | 1 :| with first and second ending → played 1 2 1 3 4
const rep = parseScoreText("tempo: 60\nR: |: c'4 d' e' f' | [1 g'2 e'2 :| [2 g'2 c'2 | c'1 |");
const plain = parseScoreText("tempo: 60\nR: c'4 d' e' f' | g'2 e'2 | c'1 |");

describe('written measure numbers of played measures', () => {
  it('maps played measures to the printed numbers and marks later passes', () => {
    expect(rep.repeats!.order).toEqual([0, 1, 0, 2, 3]);
    expect(measureCount(rep)).toBe(5);
    expect([0, 1, 2, 3, 4].map((m) => writtenMeasureNumber(rep, m))).toEqual([1, 2, 1, 3, 4]);
    expect([0, 1, 2, 3, 4].map((m) => writtenMeasureIndex(rep, m))).toEqual([0, 1, 0, 2, 3]);
    expect([0, 1, 2, 3, 4].map((m) => measurePass(rep, m))).toEqual([1, 1, 2, 1, 1]);
    expect([0, 1, 2, 3, 4].map((m) => measureLabel(rep, m))).toEqual(['1', '2', '1 (Wdh.)', '3', '4']);
    expect(playedMeasuresOf(rep, 0)).toEqual([0, 2]);
    expect(playedMeasuresOf(rep, 2)).toEqual([3]);
    expect(measureRangeLabel(rep, 2, 2)).toBe('Takt 1 (Wdh.)');
    expect(measureRangeLabel(rep, 2, 3)).toBe('Takt 1 (Wdh.)–3');
    expect(measureRangeLabel(rep, 3, 4)).toBe('Takt 3–4');
  });

  it('counts a third pass and is the identity without repeats', () => {
    const twice = parseScoreText("R: |: c'1 :| |: d'1 :| e'1 |");
    expect(twice.repeats!.order).toEqual([0, 0, 1, 1, 2]);
    expect([0, 1, 2, 3, 4].map((m) => measureLabel(twice, m))).toEqual(['1', '1 (Wdh.)', '2', '2 (Wdh.)', '3']);
    const thrice = { ...twice, repeats: { ...twice.repeats!, order: [0, 0, 0, 1, 2] } };
    expect(measureLabel(thrice, 2)).toBe('1 (3. Mal)');
    expect([0, 1, 2].map((m) => measureLabel(plain, m))).toEqual(['1', '2', '3']);
    expect([0, 1, 2].map((m) => measurePass(plain, m))).toEqual([1, 1, 1]);
    expect(playedMeasuresOf(plain, 1)).toEqual([1]);
    expect(measureRangeLabel(plain, 0, 1)).toBe('Takt 1–2');
    // out of range: clamped like writtenMeasureNumber
    expect(measureLabel(rep, 99)).toBe('4');
  });
});

describe('per-note data of a score with repeats', () => {
  const beatMs = 1000;
  const perform = (opts: Parameters<typeof performNotes>[1] extends infer O ? Partial<O> : never = {}): RawEvent[] =>
    actionsToRaw(performNotes(selectNotes(rep), { ...opts, beatMs, originBeat: 0 }));
  const sel = { hands: 'both' as const, fromMeasure: 0, toMeasure: measureCount(rep) - 1, bpm: 60 };

  it('play mode: measures carry the written number, rows keep both', () => {
    // a wrong key in the repeat of measure 1 (played measure 2), a missing note in the second ending (played 3)
    const raw = perform({ replacePitch: (n) => (n.measure === 2 && n.start === measureStart(rep, 2) + 1 ? 63 : undefined), skip: (n) => n.measure === 3 && n.pitch === 60 });
    const r = scoreAttempt(rep, sel, raw);
    expect(r.measures.map((m) => [m.measure, m.written])).toEqual([[0, 0], [1, 1], [2, 0], [3, 2], [4, 3]]);
    expect(r.measures.filter((m) => m.missed + m.wrong > 0).map((m) => measureLabel(rep, m.measure))).toEqual(['1 (Wdh.)', '3']);
    expect(r.extras.filter((x) => !x.ghost).map((x) => `Takt ${measureLabel(rep, x.measure)}`)).toEqual(['Takt 1 (Wdh.)']);

    const rows = noteRowsFromPlay(r, (m) => writtenMeasureIndex(rep, m));
    expect(rows.filter((x) => x.kind === 'expected').map((x) => [x.measure, x.writtenMeasure])).toEqual([
      [0, 0], [0, 0], [0, 0], [0, 0], [1, 1], [1, 1], [2, 0], [2, 0], [2, 0], [2, 0], [3, 2], [3, 2], [4, 3],
    ]);
    expect(rows.filter((x) => x.kind === 'extra').map((x) => [x.measure, x.writtenMeasure, x.pitch])).toEqual([[2, 0, 63]]);
    // the position inside the measure is the same in both passes
    expect(rows.filter((x) => x.kind === 'expected' && x.writtenMeasure === 0).map((x) => x.beat)).toEqual([1, 2, 3, 4, 1, 2, 3, 4]);
    // without a score the rows fall back to the played measure
    expect(noteRowsFromPlay(r).every((x) => x.writtenMeasure === x.measure)).toBe(true);
  });

  it('a loop over the repeat only: played measures 2–3 are written measures 1 and 3', () => {
    const loop = { ...sel, fromMeasure: 2, toMeasure: 3 };
    const raw = actionsToRaw(performNotes(selectNotes(rep, loop), { beatMs, originBeat: measureStart(rep, 2) }));
    const r = scoreAttempt(rep, loop, raw);
    expect(r.clean).toBe(true);
    expect(r.measures.map((m) => [m.measure, m.written])).toEqual([[2, 0], [3, 2]]);
  });

  it('learn mode: wrong keys in the second pass are filed under the written measure', () => {
    const events = buildEvents(rep);
    const raw: RawEvent[] = [];
    let t = 0;
    events.forEach((ev, i) => {
      t += 500;
      if (i === 6) raw.push([t - 200, 1, 70, 60], [t - 150, 0, 70, 0]); // first note of the repeat
      for (const n of ev.notes) raw.push([t, 1, n.pitch, 70], [t + 80, 0, n.pitch, 0]);
    });
    const learn = replayWait(events, raw);
    expect(learn.finished).toBe(true);
    expect(learn.wrongByMeasure).toEqual({ 2: 1 });
    expect(Object.keys(learn.wrongByMeasure).map((m) => `Takt ${measureLabel(rep, Number(m))}`)).toEqual(['Takt 1 (Wdh.)']);
    const rows = noteRowsFromLearn(events, learn, [], (m) => measureStart(rep, m), (m) => writtenMeasureIndex(rep, m));
    expect(rows.find((x) => x.wrongPresses > 0)).toMatchObject({ measure: 2, writtenMeasure: 0, beat: 1, judgment: 'trouble', playedPitches: [70] });
    expect(rows.map((x) => x.writtenMeasure)).toEqual([0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 2, 2, 3]);
  });
});
