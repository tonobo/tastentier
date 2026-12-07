// Musical review aid: prints, for every curriculum score, the lines per bar, vertical sonorities on the
// beats, chord symbols vs. sounding notes, ranges, leaps, fingering problems and same-key collisions
// of the two hands.   npx tsx tools/score-analysis.ts [id-prefix] [--flags]
import { CURRICULUM_SCORES } from '../src/shared/curriculum/scores.js';
import { measureLen, type Score, type ScoreNote } from '../src/shared/score.js';

const NAMES_SHARP = ['c', 'cis', 'd', 'dis', 'e', 'f', 'fis', 'g', 'gis', 'a', 'b', 'h'];
const NAMES_FLAT = ['c', 'des', 'd', 'es', 'e', 'f', 'ges', 'g', 'as', 'a', 'b', 'h'];
function name(n: Pick<ScoreNote, 'pitch' | 'acc'>, keySig = 0): string {
  const pc = ((n.pitch % 12) + 12) % 12;
  const base = n.acc === 1 ? (pc === 10 ? 'ais' : NAMES_SHARP[pc]) : n.acc === -1 ? NAMES_FLAT[pc] : keySig > 0 && pc !== 10 ? NAMES_SHARP[pc] : NAMES_FLAT[pc];
  const oct = Math.floor(n.pitch / 12) - 4; // c = 48 -> 0
  return base + (oct > 0 ? "'".repeat(oct) : ','.repeat(-oct));
}
const CHORDS: Record<string, number[]> = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], dim: [0, 3, 6] };
const ROOTS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, H: 11, B: 11, Bb: 10, Eb: 3, Ab: 8, 'F#': 6, 'C#': 1 };
function chordPcs(sym: string): number[] | null {
  const m = /^([A-H](?:b|#)?)(m7|m|7|dim)?$/.exec(sym);
  if (!m || !(m[1] in ROOTS)) return null;
  return CHORDS[m[2] ?? ''].map((i) => (ROOTS[m[1]] + i) % 12);
}
const DISS = new Set([1, 2, 6, 10, 11]);
const fmtDur = (d: number) => String(Math.round(d * 1000) / 1000);

function analyse(id: string, score: Score, flagsOnly: boolean): string[] {
  const out: string[] = [];
  const flags: string[] = [];
  const ml = measureLen(score);
  const pickup = score.pickup ?? 0;
  const barOf = (t: number) => (pickup ? (t < pickup - 1e-6 ? 0 : 1 + Math.floor((t - pickup + 1e-6) / ml)) : Math.floor((t + 1e-6) / ml));
  const barStart = (b: number) => (pickup ? (b === 0 ? 0 : pickup + (b - 1) * ml) : b * ml);
  const end = Math.max(...score.notes.map((n) => n.start + n.dur));
  const nBars = barOf(end - 1e-3) + 1;
  out.push(`### ${id} — ${score.title}  [${score.timeSig.join('/')}, key ${score.keySig}, tempo ${score.tempo}${pickup ? `, pickup ${pickup}` : ''}, ${nBars} bars]`);
  for (const hand of ['R', 'L'] as const) {
    const hn = score.notes.filter((n) => n.hand === hand).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    if (!hn.length) continue;
    const bars: string[][] = Array.from({ length: nBars }, () => []);
    const groups = new Map<number, ScoreNote[]>();
    for (const n of hn) groups.set(n.start, [...(groups.get(n.start) ?? []), n]);
    const starts = [...groups.keys()].sort((a, b) => a - b);
    let prevTop: ScoreNote | null = null;
    let prevFingered: ScoreNote | null = null;
    let cursorEnd = 0;
    for (const s of starts) {
      const g = groups.get(s)!;
      const b = barOf(s);
      if (s > cursorEnd + 1e-6 && barOf(cursorEnd) === b && cursorEnd > barStart(b) - 1e-6) bars[b].push(`r${fmtDur(s - cursorEnd)}`);
      else if (s > barStart(b) + 1e-6 && cursorEnd <= barStart(b) + 1e-6) bars[b].push(`r${fmtDur(s - barStart(b))}`);
      const txt = g.map((n) => name(n, score.keySig) + (n.finger ? `-${n.finger}` : '')).join(' ');
      bars[b].push((g.length > 1 ? `<${txt}>` : txt) + `:${fmtDur(g[0].dur)}${g[0].tie ? '~' : ''}`);
      cursorEnd = Math.max(cursorEnd, s + g[0].dur);
      // chord fingering order and span
      if (g.length > 1) {
        const span = g[g.length - 1].pitch - g[0].pitch;
        if (span > 12) flags.push(`${hand} bar ${b + 1}: chord span ${span} semitones`);
        const f = g.map((n) => n.finger).filter(Boolean) as number[];
        if (f.length === g.length) {
          const okOrder = f.every((x, i) => i === 0 || (hand === 'R' ? x > f[i - 1] : x < f[i - 1]));
          if (!okOrder) flags.push(`${hand} bar ${b + 1}: chord fingering order ${f.join('-')}`);
        }
      }
      const top = hand === 'R' ? g[g.length - 1] : g[0];
      if (prevTop && Math.abs(top.pitch - prevTop.pitch) > 12) flags.push(`${hand} bar ${b + 1}: leap ${top.pitch - prevTop.pitch} (${name(prevTop)}→${name(top)})`);
      // consecutive single fingered notes
      if (g.length === 1 && g[0].finger) {
        const n = g[0];
        if (prevFingered && prevFingered.start + prevFingered.dur >= n.start - 1e-6) {
          const dp = (n.pitch - prevFingered.pitch) * (hand === 'R' ? 1 : -1); // positive = towards finger 5
          const df = n.finger! - prevFingered.finger!;
          const involvesThumb = n.finger === 1 || prevFingered.finger === 1;
          if (dp !== 0 && df === 0) flags.push(`${hand} bar ${b + 1}: same finger ${n.finger} on ${name(prevFingered)}→${name(n)}`);
          else if (dp === 0 && df !== 0) { /* finger change on a repeated key: fine */ }
          else if (dp * df < 0 && !involvesThumb) flags.push(`${hand} bar ${b + 1}: crossing without thumb ${name(prevFingered)}-${prevFingered.finger}→${name(n)}-${n.finger}`);
          else if (dp * df < 0 && involvesThumb && Math.abs(dp) > 4) flags.push(`${hand} bar ${b + 1}: thumb crossing over ${Math.abs(dp)} semitones ${name(prevFingered)}-${prevFingered.finger}→${name(n)}-${n.finger}`);
          else if (dp * df > 0) {
            const maxSpan = Math.abs(df) === 1 ? (involvesThumb ? 5 : 3) : Math.abs(df) === 2 ? (involvesThumb ? 7 : 5) : Math.abs(df) === 3 ? (involvesThumb ? 9 : 7) : 12;
            if (Math.abs(dp) > maxSpan) flags.push(`${hand} bar ${b + 1}: stretch ${Math.abs(dp)} semitones between fingers ${prevFingered.finger}→${n.finger} (${name(prevFingered)}→${name(n)})`);
          }
        }
        prevFingered = n;
      } else if (g.length > 1) prevFingered = null;
      prevTop = top;
    }
    const lo = hn.reduce((a, n) => (n.pitch < a.pitch ? n : a));
    const hi = hn.reduce((a, n) => (n.pitch > a.pitch ? n : a));
    out.push(`${hand} [${name(lo)}..${name(hi)}] fingered ${hn.filter((n) => n.finger).length}/${hn.length}: ` + bars.map((b, i) => `${i + 1}) ${b.join(' ')}`).join(' | '));
    // bar sums
    for (let b = 0; b < nBars; b++) {
      const expected = pickup && b === 0 ? pickup : b === nBars - 1 ? null : ml;
      const sum = [...groups.entries()].filter(([s]) => barOf(s) === b).reduce((a, [, g]) => a + g[0].dur, 0);
      if (expected !== null && sum > expected + 1e-6) flags.push(`${hand} bar ${b + 1}: notes sum ${sum} > ${expected}`);
    }
  }
  // accidentals vs key signature
  const sigPcs = score.keySig > 0 ? [6, 1, 8, 3, 10, 5, 0].slice(0, score.keySig) : [10, 3, 8, 1, 6, 11, 4].slice(0, -score.keySig);
  const black = new Set(score.notes.map((n) => n.pitch % 12).filter((pc) => [1, 3, 6, 8, 10].includes(pc)));
  const extra = [...black].filter((pc) => !sigPcs.includes(pc));
  const unused = sigPcs.filter((pc) => !score.notes.some((n) => n.pitch % 12 === pc));
  const naturalised = sigPcs.filter((pc) => score.notes.some((n) => n.pitch % 12 === (pc + (score.keySig > 0 ? 11 : 1)) % 12));
  if (extra.length || unused.length || naturalised.length) out.push(`  accidentals: outside key sig ${extra.map((p) => NAMES_SHARP[p]).join(',') || '-'}; sig notes unused ${unused.map((p) => NAMES_SHARP[p]).join(',') || '-'}; naturalised ${naturalised.map((p) => NAMES_SHARP[p]).join(',') || '-'}`);
  // verticals on beats
  const R = score.notes.filter((n) => n.hand === 'R');
  const L = score.notes.filter((n) => n.hand === 'L');
  const sounding = (ns: ScoreNote[], t: number) => ns.filter((n) => n.start <= t + 1e-6 && n.start + n.dur > t + 1e-6);
  if (R.length && L.length) {
    const beat = 4 / score.timeSig[1] * (score.timeSig[1] === 8 && score.timeSig[0] % 3 === 0 ? 3 : 1);
    const vert: string[] = [];
    for (let b = 0; b < nBars; b++) {
      const items: string[] = [];
      const len = b === 0 && pickup ? pickup : ml;
      for (let t = barStart(b), k = 0; t < barStart(b) + len - 1e-6 && t < end - 1e-6; t += beat, k++) {
        const r = sounding(R, t), l = sounding(L, t);
        if (!r.length || !l.length) { items.push('·'); continue; }
        const bass = l.reduce((a, n) => (n.pitch < a.pitch ? n : a));
        const iv = [...new Set(r.flatMap((x) => l.map((y) => x.pitch - y.pitch)))];
        items.push(iv.map((i) => `${i}`).join('/'));
        const beatsPerBar = Math.round(ml / beat);
        const strong = k === 0 || (beatsPerBar === 4 && k === 2);
        for (const x of r) for (const y of l) {
          const d = x.pitch - y.pitch;
          const newAttack = Math.abs(x.start - t) < 1e-6 || Math.abs(y.start - t) < 1e-6;
          if (d === 0) flags.push(`bar ${b + 1} beat ${k + 1}: both hands on ${name(x)}`);
          else if (d < 0) flags.push(`bar ${b + 1} beat ${k + 1}: hands crossed (R ${name(x)} below L ${name(y)})`);
          else if (strong && newAttack && DISS.has(((d % 12) + 12) % 12)) flags.push(`bar ${b + 1} beat ${k + 1}: strong-beat dissonance ${name(x)} over ${name(y)} (${d} st)`);
          else if (strong && newAttack && d % 12 === 5 && y === bass) flags.push(`bar ${b + 1} beat ${k + 1}: fourth over the bass ${name(x)}/${name(y)}`);
        }
      }
      vert.push(`${b + 1}) ${items.join(' ')}`);
    }
    out.push(`  verticals (R−L semitones per beat): ${vert.join(' | ')}`);
    // any-time collisions: a key needed by one hand while the other holds it
    for (const x of R) for (const y of L) if (x.pitch === y.pitch && x.start < y.start + y.dur - 1e-6 && y.start < x.start + x.dur - 1e-6) flags.push(`bar ${barOf(Math.max(x.start, y.start)) + 1}: key ${name(x)} needed by both hands at once`);
    // parallel fifths/octaves between melody top and bass on successive attacks
    const times = [...new Set(score.notes.map((n) => n.start))].sort((a, b) => a - b);
    let prev: { t: number; top: number; bass: number } | null = null;
    for (const t of times) {
      const r = sounding(R, t), l = sounding(L, t);
      if (!r.length || !l.length) { prev = null; continue; }
      const top = Math.max(...r.map((n) => n.pitch)), bass = Math.min(...l.map((n) => n.pitch));
      if (prev && top !== prev.top && bass !== prev.bass) {
        const a = (prev.top - prev.bass) % 12, c = (top - bass) % 12;
        if (a === c && (a === 7 || a === 0) && Math.sign(top - prev.top) === Math.sign(bass - prev.bass)) flags.push(`bar ${barOf(t) + 1}: parallel ${a === 7 ? 'fifths' : 'octaves'} into t=${fmtDur(t)}`);
      }
      prev = { t, top, bass };
    }
  }
  // chord symbols
  if (score.chords?.length) {
    const cs = score.chords;
    const items: string[] = [];
    cs.forEach((c, i) => {
      const pcs = chordPcs(c.symbol);
      const until = cs[i + 1]?.start ?? end;
      const b = barOf(c.start) + 1;
      if (!pcs) { flags.push(`bar ${b}: unknown chord symbol ${c.symbol}`); return; }
      const acc = score.notes.filter((n) => n.hand === 'L' && n.start >= c.start - 1e-6 && n.start < until - 1e-6);
      const foreign = [...new Set(acc.filter((n) => !pcs.includes(n.pitch % 12)).map((n) => name(n)))];
      if (foreign.length) flags.push(`bar ${b}: L notes ${foreign.join(',')} not in ${c.symbol}`);
      const mel = score.notes.filter((n) => n.hand === 'R' && n.start >= c.start - 1e-6 && n.start < until - 1e-6);
      const first = mel.find((n) => Math.abs(n.start - c.start) < 1e-6);
      const nonChord = mel.filter((n) => !pcs.includes(n.pitch % 12));
      const share = mel.length ? nonChord.reduce((a, n) => a + n.dur, 0) / mel.reduce((a, n) => a + n.dur, 0) : 0;
      if (first && !pcs.includes(first.pitch % 12)) flags.push(`bar ${b}: melody ${name(first)} on the change to ${c.symbol} is not a chord tone`);
      if (share > 0.5) flags.push(`bar ${b}: ${Math.round(share * 100)} % of the melody under ${c.symbol} are non-chord tones`);
      items.push(`${b}:${c.symbol}`);
    });
    out.push(`  chords: ${items.join(' ')}`);
  }
  const mel = (R.length ? R : L).slice().sort((a, b) => a.start - b.start);
  out.push(`  first ${name(mel[0])}, last ${name(mel[mel.length - 1])}, total ${fmtDur(end)} beats`);
  const uniq = [...new Set(flags)];
  for (const f of uniq) out.push(`  !! ${f}`);
  return flagsOnly ? (uniq.length ? [out[0], ...uniq.map((f) => `  !! ${f}`)] : []) : out;
}

const args = process.argv.slice(2);
const flagsOnly = args.includes('--flags');
const prefix = args.find((a) => !a.startsWith('--')) ?? '';
let n = 0;
for (const [id, cs] of CURRICULUM_SCORES) {
  if (!id.startsWith(prefix)) continue;
  n++;
  const lines = analyse(id, cs.score, flagsOnly);
  if (lines.length) console.log(lines.join('\n') + '\n');
}
console.log(`${n} scores`);
