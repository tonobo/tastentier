import { describe, expect, it } from 'vitest';
import { layoutScore, splitDuration } from '../../src/shared/layout';
import { parseScoreText } from '../../src/shared/parser';
import { CURRICULUM_SCORES } from '../../src/shared/curriculum';

const sum = (xs: { dur: number }[]) => xs.reduce((s, x) => s + x.dur, 0);

describe('splitDuration', () => {
  it('keeps simple values whole', () => {
    expect(splitDuration(0, 4).map((p) => p.vexDur + '.'.repeat(p.dots))).toEqual(['w']);
    expect(splitDuration(0, 3).map((p) => p.vexDur + '.'.repeat(p.dots))).toEqual(['h.']);
    expect(splitDuration(0, 1.5).map((p) => p.vexDur + '.'.repeat(p.dots))).toEqual(['q.']);
  });
  it('splits odd lengths into tied pieces', () => {
    expect(splitDuration(0, 2.5).map((p) => p.dur)).toEqual([2, 0.5]);
    expect(splitDuration(0, 5).map((p) => p.dur)).toEqual([4, 1]);
  });
  it('does not cross a beat when starting off the beat', () => {
    expect(splitDuration(0.5, 1).map((p) => p.dur)).toEqual([0.5, 0.5]);
    expect(splitDuration(1.5, 0.5).map((p) => p.dur)).toEqual([0.5]);
  });
  it('treats compound meters with dotted beats', () => {
    expect(splitDuration(1.5, 1.5, 0, 1.5).map((p) => p.vexDur + '.'.repeat(p.dots))).toEqual(['q.']);
  });
});

describe('layoutScore', () => {
  it('fills gaps with rests and gives every measure its full length', () => {
    const s = parseScoreText("R: r4 c'4 r2 | c'1  L: c1 | r2 c2");
    const m = layoutScore(s);
    expect(m).toHaveLength(2);
    expect(m[0].hands.R!.map((t) => [t.rest, t.dur])).toEqual([[true, 1], [false, 1], [true, 2]]);
    expect(m[1].hands.L!.map((t) => [t.rest, t.dur])).toEqual([[true, 2], [false, 2]]);
  });
  it('splits notes at bar lines with ties', () => {
    const s = parseScoreText("R: c'2 c'2~ | c'2 d'2");
    const m = layoutScore(s);
    expect(m[0].hands.R![1]).toMatchObject({ tieNext: true, tied: false, dur: 2 });
    expect(m[1].hands.R![0]).toMatchObject({ tied: true, tieNext: false, dur: 2, pitches: [60] });
  });
  it('groups chords and keeps note indices', () => {
    const s = parseScoreText('L: <c e g>1');
    const t = layoutScore(s)[0].hands.L![0];
    expect(t.pitches).toEqual([48, 52, 55]);
    expect(t.noteIdx).toEqual([0, 1, 2]);
  });
  it('handles pickup measures', () => {
    const s = parseScoreText("auftakt: 1\nR: g'4 | c''1 | c''2. |");
    const m = layoutScore(s);
    // the final bar after a pickup is shorter by the pickup (it is not padded with rests)
    expect(m.map((x) => x.len)).toEqual([1, 4, 3]);
    expect(sum(m[2].hands.R!)).toBe(3);
    expect(m[2].hands.R!.some((t) => t.rest)).toBe(false);
    // … unless the music really fills the whole bar
    const full = layoutScore(parseScoreText("auftakt: 1\nR: g'4 | c''1 | c''1 |"));
    expect(full.map((x) => x.len)).toEqual([1, 4, 4]);
  });
  it('produces complete measures for every curriculum score', () => {
    for (const [id, c] of CURRICULUM_SCORES) {
      for (const m of layoutScore(c.score)) {
        for (const hand of ['R', 'L'] as const) {
          const ticks = m.hands[hand];
          if (!ticks) continue;
          expect(Math.abs(sum(ticks) - m.len), `${id} m${m.index} ${hand}`).toBeLessThan(1e-6);
          for (const t of ticks) expect(t.start, id).toBeGreaterThanOrEqual(m.start - 1e-6);
        }
      }
    }
  });
});
