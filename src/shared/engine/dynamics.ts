// Velocity feedback for pieces with dynamic marks (p / f).

import type { Score } from '../score.js';
import { velocityMeasurable } from '../midi.js';
import type { NoteResult } from './play.js';

const LOUDNESS: Record<string, number> = { pp: 0, p: 1, mp: 2, mf: 3, f: 4, ff: 5 };

export interface DynamicsReport {
  sections: { mark: string; start: number; meanVel: number | null; notes: number }[];
  /** mean velocity of quiet (p/pp/mp) and loud (mf/f/ff) sections */
  quiet: number | null;
  loud: number | null;
  /** quiet sections were clearly quieter than loud ones */
  contrast: boolean | null;
  /**
   * false when touch could not be judged: the instrument sends no velocity (profile), or every note of
   * this run arrived with the same value. `contrast` is null then – "nicht messbar" instead of "failed".
   */
  measurable: boolean;
}

export const MIN_CONTRAST = 12;

export function dynamicsReport(score: Score, results: Pick<NoteResult, 'idx' | 'vel'>[], opts: { velocity?: boolean } = {}): DynamicsReport | null {
  const marks = [...(score.dynamics ?? [])].sort((a, b) => a.start - b.start);
  if (!marks.length) return null;
  const sections = marks.map((m) => ({ mark: m.mark, start: m.start, vels: [] as number[] }));
  for (const r of results) {
    if (r.vel === undefined) continue;
    const start = score.notes[r.idx]?.start;
    if (start === undefined) continue;
    let sec = -1;
    for (let i = 0; i < sections.length; i++) if (sections[i].start <= start + 1e-6) sec = i;
    if (sec >= 0) sections[sec].vels.push(r.vel);
  }
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);
  const quietV = sections.filter((s) => (LOUDNESS[s.mark] ?? 3) <= 2).flatMap((s) => s.vels);
  const loudV = sections.filter((s) => (LOUDNESS[s.mark] ?? 3) >= 3).flatMap((s) => s.vels);
  const quiet = mean(quietV);
  const loud = mean(loudV);
  // `velocity` is the manual switch of the instrument profile; without it the played data decide
  const measurable = opts.velocity ?? velocityMeasurable(sections.flatMap((s) => s.vels));
  return {
    sections: sections.map((s) => ({ mark: s.mark, start: s.start, meanVel: mean(s.vels), notes: s.vels.length })),
    quiet,
    loud,
    contrast: measurable && quiet !== null && loud !== null ? loud - quiet >= MIN_CONTRAST : null,
    measurable,
  };
}
