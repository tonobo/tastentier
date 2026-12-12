// Piano navigation, hint mode (F): which piano key or key pair labels which button. Pure, no DOM.
//
// The labels are the white keys of the two octaves around middle C, where the hands already rest: c¹ … h¹ first
// (MIDI 60–71), then c² … h² (72–83). Up to 14 targets get one key each. With more targets the highest keys become
// prefixes for two-key labels (prefix, then any of the 14 keys), Vimium style: a single label is never the start of a
// two-key label, so every label is complete the moment its last key is played. One page holds 14 × 14 targets;
// beyond that the black keys page (Cis back, Dis on).

/** C4 D4 E4 F4 G4 A4 H4 C5 D5 E5 F5 G5 A5 H5 */
export const HINT_KEYS: readonly number[] = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83];
export const HINT_PAGE_SIZE = HINT_KEYS.length * HINT_KEYS.length;

/** One label: the keys to play, in order (one or two). */
export type HintLabel = readonly number[];

/** Labels for `count` targets on one page (count ≤ HINT_PAGE_SIZE), in target order. */
export function hintLabels(count: number): HintLabel[] {
  const n = Math.max(0, Math.min(count, HINT_PAGE_SIZE));
  const k = HINT_KEYS.length;
  if (n <= k) return HINT_KEYS.slice(0, n).map((p) => [p]);
  // p prefixes leave k - p singles: (k - p) + p·k ≥ n
  const prefixes = Math.ceil((n - k) / (k - 1));
  const singles = k - prefixes;
  const out: HintLabel[] = HINT_KEYS.slice(0, singles).map((p) => [p]);
  for (const first of HINT_KEYS.slice(singles)) {
    for (const second of HINT_KEYS) {
      if (out.length >= n) return out;
      out.push([first, second]);
    }
  }
  return out;
}

export function hintPages(count: number): number {
  return Math.max(1, Math.ceil(count / HINT_PAGE_SIZE));
}

/** How many targets are on page `page` (0-based). */
export function hintPageCount(count: number, page: number): number {
  return Math.max(0, Math.min(HINT_PAGE_SIZE, count - page * HINT_PAGE_SIZE));
}

export type HintStep =
  | { kind: 'pick'; index: number }
  | { kind: 'prefix'; pitch: number }
  | { kind: 'miss' };

/**
 * One key in hint mode. `prefix` is the first key of a two-key label already played (or null). Returns the target
 * index on this page, a new prefix, or a miss (a key that labels nothing here).
 */
export function hintStep(labels: readonly HintLabel[], prefix: number | null, pitch: number): HintStep {
  if (prefix !== null) {
    const i = labels.findIndex((l) => l.length === 2 && l[0] === prefix && l[1] === pitch);
    return i >= 0 ? { kind: 'pick', index: i } : { kind: 'miss' };
  }
  const single = labels.findIndex((l) => l.length === 1 && l[0] === pitch);
  if (single >= 0) return { kind: 'pick', index: single };
  if (labels.some((l) => l.length === 2 && l[0] === pitch)) return { kind: 'prefix', pitch };
  return { kind: 'miss' };
}

/** Does the key label something on this page (alone or as the first key of a pair)? */
export function isHintKey(labels: readonly HintLabel[], pitch: number): boolean {
  return labels.some((l) => l[0] === pitch);
}

export interface Box {
  top: number;
  left: number;
}

/** Reading order: top to bottom in rows (elements whose tops are within `rowPx` share a row), left to right in a row. */
export function readingOrder<T extends Box>(items: readonly T[], rowPx = 12): T[] {
  const byTop = [...items].sort((a, b) => a.top - b.top || a.left - b.left);
  const rows: T[][] = [];
  for (const it of byTop) {
    const row = rows.at(-1);
    if (row && Math.abs(it.top - row[0].top) <= rowPx) row.push(it);
    else rows.push([it]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.left - b.left));
}
