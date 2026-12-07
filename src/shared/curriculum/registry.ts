// Registry of all curriculum scores. The score files (scores-*.ts) fill it with `S` (text format of
// ../parser.ts) and `V` (a transposed variant of a registered score, see ../transpose.ts).

import { parseScoreText, type ScoreDefaults } from '../parser.js';
import { transposeScore } from '../transpose.js';
import type { CurriculumScore, ScoreKind, Strand } from './types.js';

export const OWN = 'Eigene Übung (Tastentier), CC0';
export const OWN_PIECE = 'Eigenes Stück (Tastentier), CC0';
export const TRAD = 'Volkslied, gemeinfrei';

export const registry = new Map<string, CurriculumScore>();

export interface ScoreMeta extends Omit<ScoreDefaults, 'id' | 'title'> {
  /** the topic is note duration (rests, staccato, legato, ties): held durations count towards "clean" */
  durationCounts?: boolean;
  /** the topic is the fermata: a fermata held too short makes the run not clean */
  fermataCounts?: boolean;
}

export function S(id: string, title: string, strand: Strand, kind: ScoreKind, meta: ScoreMeta, text: string): void {
  if (registry.has(id)) throw new Error(`duplicate score id ${id}`);
  const { durationCounts, fermataCounts, ...defaults } = meta;
  const score = parseScoreText(text, { license: kind === 'stueck' || kind === 'lesestueck' ? OWN_PIECE : OWN, ...defaults, id, title });
  if (durationCounts) score.durationCounts = true;
  if (fermataCounts) score.fermataCounts = true;
  registry.set(id, { score, kind, strand, source: text.trim() });
}

/**
 * The same piece in another position: `from` moved by `semitones`. The key signature follows from the
 * interval; `keySig` overrides what is printed at the clef (e.g. none for a G-position piece that
 * never touches F sharp, before key signatures are introduced).
 */
export function V(id: string, title: string, from: string, semitones: number, opts: { keySig?: number; tempo?: number; kind?: ScoreKind; strand?: Strand } = {}): void {
  if (registry.has(id)) throw new Error(`duplicate score id ${id}`);
  const base = registry.get(from);
  if (!base) throw new Error(`variant ${id}: unknown score ${from}`);
  const moved = transposeScore(base.score, semitones);
  const score = { ...moved, id, title, tempo: opts.tempo ?? base.score.tempo, keySig: opts.keySig ?? moved.keySig };
  registry.set(id, { score, kind: opts.kind ?? base.kind, strand: opts.strand ?? base.strand, source: base.source, variantOf: { id: from, semitones } });
}
