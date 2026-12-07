/**
 * Keyboard range that comfortably contains the given pitches. With `instrument` (the learner's key range)
 * the padding does not reach beyond the real keys – a small keyboard is shown as it is – but pitches a
 * piece needs are always included.
 */
export function keyboardRange(pitches: number[], pad = 2, instrument?: { low: number; high: number }): { from: number; to: number } {
  const lowest = pitches.length ? Math.min(...pitches) : 60;
  const highest = pitches.length ? Math.max(...pitches) : 60;
  let from = pitches.length ? Math.min(lowest, 60) - pad : 48;
  let to = pitches.length ? Math.max(highest, 60) + pad : 84;
  while (to - from < 30) {
    from -= 3;
    to += 3;
  }
  from = Math.max(21, from);
  to = Math.min(107, to);
  if (instrument && instrument.high - instrument.low >= 11) {
    from = Math.min(lowest, Math.max(from, instrument.low));
    to = Math.max(highest, Math.min(to, instrument.high));
  }
  return { from, to };
}
