import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Accidental, Annotation, AnnotationVerticalJustify, Articulation, Barline, Beam, Curve, Dot, Formatter, Fraction, Modifier, Renderer, Stave,
  StaveConnector, StaveNote, StaveTie, Voice, VoiceMode, VoltaType,
} from 'vexflow/bravura';
import { layoutScore, type MeasureLayout, type Tick } from '../../shared/layout';
import { accIn, chordSymbolName, noteName, pitchClassName, spell, vexKey, type NoteNaming } from '../../shared/music';
import { UNTITLED } from '../../shared/parser';
import { writtenForm } from '../../shared/repeats';
import { beatUnit, handsOf, measureLen, type Clef, type Hand, type Score } from '../../shared/score';
import { useT } from '../i18n';
import { scrollRoot, visibleBottom } from '../lib/scrollRoot';
import { scoreMsg } from './ScoreView.i18n';

export type NoteMark = 'perfekt' | 'gut' | 'ok' | 'verpasst' | 'frueh' | 'spaet' | 'done' | 'trouble';

/** A played note that is not in the score (wrong note), drawn as a red ×-head at its beat. */
export interface ExtraMark {
  pitch: number;
  /** beat in the played score */
  beat: number;
  /** drawn faintly: a key that was not scored (echo: struck while the app played) */
  faint?: boolean;
}

const MARK_RANK: Record<NoteMark, number> = { done: 1, perfekt: 1, gut: 2, ok: 3, trouble: 4, frueh: 5, spaet: 5, verpasst: 6 };

export interface ScoreViewHandle {
  /** Move the cursor to a beat (null hides it). Cheap: no re-render. */
  setCursor: (beat: number | null) => void;
}

interface Props {
  score: Score;
  naming?: NoteNaming;
  showNoteNames?: boolean;
  showFingering?: boolean;
  /** which hands to draw prominently; the other one is dimmed */
  hands?: 'both' | Hand;
  /** measures outside this inclusive range are dimmed */
  range?: { from: number; to: number };
  marks?: Record<number, NoteMark>;
  /** initial cursor position */
  cursorBeat?: number | null;
  compact?: boolean;
  /** maximum width in px (e.g. for single-note cards) */
  maxWidth?: number;
  /** hide the time signature (single-note cards) */
  hideTime?: boolean;
  /**
   * Magnify so that one system fills about this many px of height (phone landscape); overrides
   * --score-scale. Never below 1, at most maxScale.
   */
  fitHeight?: number;
  maxScale?: number;
  /** wrong notes of the last run, drawn as red ×-heads (no re-engraving) */
  extras?: ExtraMark[];
  /** counting aid under the system: 1 2 3 4, with + where a note falls between the beats */
  showCounts?: boolean;
  /**
   * Note names under the notes: 'class' = C, D, Fis; 'octave' = c¹, d¹ (Helmholtz); 'auto' (default)
   * uses octave names when the piece is about one pitch class in several octaves („Alle C finden“).
   */
  nameStyle?: 'auto' | 'class' | 'octave';
  /** shrink a single short system to its content instead of leaving empty space (lesson figures) */
  fitContent?: boolean;
}

const KEY_SPEC: Record<number, string> = {
  [-7]: 'Cb', [-6]: 'Gb', [-5]: 'Db', [-4]: 'Ab', [-3]: 'Eb', [-2]: 'Bb', [-1]: 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#',
};

interface CursorPoint {
  beat: number;
  x: number;
}
interface LineInfo {
  top: number;
  bottom: number;
  /** the whole system incl. chord symbols and fingering (for scrolling) */
  sysTop: number;
  sysBottom: number;
  startBeat: number;
  endBeat: number;
  points: CursorPoint[];
  /** y of the top line of each staff (for drawing wrong notes) */
  staves: { hand: Hand; clef: Clef; topY: number }[];
}

/** x position of a beat on a system, interpolated between the engraved notes */
function xAtBeat(pts: CursorPoint[], beat: number): number {
  let x = pts.length ? pts[0].x : 0;
  for (let i = 0; i < pts.length; i++) {
    if (beat >= pts[i].beat - 1e-6) {
      const next = pts[i + 1];
      x = next && next.beat > pts[i].beat ? pts[i].x + ((beat - pts[i].beat) / (next.beat - pts[i].beat)) * (next.x - pts[i].x) : pts[i].x;
    }
  }
  return x;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(parent: Element, tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  parent.appendChild(el);
  return el;
}

/** diatonic step number of the top staff line: f² in the treble clef, a in the bass clef */
const TOP_LINE_STEP: Record<Clef, number> = { treble: 5 * 7 + 3, bass: 3 * 7 + 5 };

let fontsReady: Promise<unknown> | null = null;
function ensureFonts(): Promise<unknown> {
  if (!fontsReady) {
    fontsReady = Promise.race([
      Promise.all([document.fonts.load('30px Bravura'), document.fonts.load('12px Academico')]).then(() => document.fonts.ready),
      new Promise((r) => setTimeout(r, 2500)),
    ]).catch(() => undefined);
  }
  return fontsReady;
}

function measureWidth(m: MeasureLayout, countUnit = 0): number {
  const base = plainMeasureWidth(m);
  // with counts under the staff every beat needs room for its number
  return countUnit > 0 ? Math.max(base, 20 + Math.round(m.len / countUnit) * 15) : base;
}

function plainMeasureWidth(m: MeasureLayout): number {
  let w = 0;
  for (const hand of ['R', 'L'] as const) {
    const ticks = m.hands[hand];
    if (!ticks) continue;
    let hw = 18;
    for (const t of ticks) hw += t.dur >= 2 ? 44 : t.dur >= 1 ? 36 : t.dur >= 0.5 ? 30 : 25;
    w = Math.max(w, hw);
  }
  return Math.max(70, w);
}

/** Optional magnification from CSS (`--score-scale` on .score-view, e.g. 1.3 on tablets). */
function readScale(el: HTMLElement): number {
  const v = parseFloat(getComputedStyle(el).getPropertyValue('--score-scale'));
  return v >= 0.5 && v <= 4 ? v : 1;
}

export const ScoreView = forwardRef<ScoreViewHandle, Props>(function ScoreView(
  {
    score, naming = 'de', showNoteNames = false, showFingering = true, hands = 'both', range, marks, cursorBeat = null, compact = false, maxWidth, hideTime = false,
    fitHeight, maxScale = 1.8, extras, showCounts = false, nameStyle = 'auto', fitContent = false,
  },
  ref,
) {
  // repeats: the score holds the played sequence, the engraving shows the written form
  const wf = useMemo(() => writtenForm(score), [score]);
  const wfRef = useRef(wf);
  wfRef.current = wf;
  const tAria = useT(scoreMsg);
  const ariaLabel = tAria('scoreAria', { title: score.title === UNTITLED ? tAria('untitled') : score.title });
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const linesRef = useRef<LineInfo[]>([]);
  const noteEls = useRef(new Map<number, SVGElement[]>());
  const cursorBeatRef = useRef<number | null>(cursorBeat);
  const lastLine = useRef(-1);
  const [width, setWidth] = useState(0);
  const [ready, setReady] = useState(false);
  const [renderTick, setRenderTick] = useState(0);
  const [theme, setTheme] = useState(0);
  const [scale, setScale] = useState(1);
  const scaleRef = useRef(1);

  useEffect(() => {
    let alive = true;
    void ensureFonts().then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = Math.floor(el.clientWidth);
      setWidth((prev) => (Math.abs(prev - w) > 4 ? w : prev));
      setScale(readScale(el));
    });
    ro.observe(el);
    setWidth(Math.floor(el.clientWidth));
    setScale(readScale(el));
    // media queries or a focus mode may change the scale without changing the width
    const onResize = () => setScale(readScale(el));
    window.addEventListener('resize', onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const fn = () => setTheme((t) => t + 1);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  const placeCursor = (playedBeat: number | null) => {
    cursorBeatRef.current = playedBeat;
    const el = cursorRef.current;
    if (!el) return;
    const lines = linesRef.current;
    if (playedBeat === null || !lines.length) {
      el.style.display = 'none';
      return;
    }
    const beat = wfRef.current.toWritten(playedBeat);
    let li = lines.findIndex((l) => beat < l.endBeat - 1e-6);
    if (li < 0) li = lines.length - 1;
    const line = lines[li];
    const k = scaleRef.current;
    const x = xAtBeat(line.points, beat);
    el.style.display = 'block';
    el.style.transform = `translate(${Math.round(x * k * 10) / 10 - 9 * k}px, ${line.top * k}px)`;
    el.style.height = `${(line.bottom - line.top) * k}px`;
    el.style.width = `${18 * k}px`;
    if (li !== lastLine.current) {
      lastLine.current = li;
      // keep the current system visible on long pieces; measured in the next frame because starting
      // a run may hide the app chrome and shift the layout
      const wrap = wrapRef.current;
      if (wrap && lines.length > 1) requestAnimationFrame(() => {
        if (lastLine.current !== li || !wrap.isConnected) return;
        const rect = wrap.getBoundingClientRect();
        const top = rect.top + line.sysTop * k;
        const bottom = rect.top + line.sysBottom * k;
        const css = getComputedStyle(wrap);
        // room taken by sticky bars above the music: scroll-margin-top on .score-view (default 110 px);
        // --score-follow-min-top / --score-follow-bottom (px) tune when to scroll
        const head = parseFloat(css.scrollMarginTop) || 110;
        const num = (name: string, fallback: number) => {
          const n = parseFloat(css.getPropertyValue(name));
          return Number.isFinite(n) ? n : fallback;
        };
        const root = scrollRoot();
        if (top < num('--score-follow-min-top', head - 40) || bottom > visibleBottom(root) - num('--score-follow-bottom', 150)) {
          root.scrollTo({ top: root.scrollTop + top - head, behavior: 'smooth' });
        }
      });
    }
  };

  useImperativeHandle(ref, () => ({ setCursor: placeCursor }));

  // ------------------------------------------------------------ engraving
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !ready || width < 120) return;

    const css = getComputedStyle(host);
    const fg = css.getPropertyValue('--score-ink').trim() || '#1d1f24';
    const dim = css.getPropertyValue('--score-dim').trim() || '#9aa0a8';
    const helper = css.getPropertyValue('--score-helper').trim() || '#3d7f7a';
    const textFont = 'Inter, Adwaita Sans, Noto Sans, Liberation Sans, Arial, sans-serif';

    const ws = wf.score;
    const rep = wf.repeats;
    const measures = layoutScore(ws);
    const scoreHands = handsOf(ws);
    const two = scoreHands.length === 2;
    const keySpec = KEY_SPEC[ws.keySig] ?? 'C';
    const lineExtra = 58 + Math.abs(ws.keySig) * 11;
    const timeExtra = hideTime ? 0 : 30;
    const compound = ws.timeSig[1] === 8 && ws.timeSig[0] % 3 === 0;
    const beamGroups = ws.timeSig[1] === 8 ? [new Fraction(compound ? 3 : ws.timeSig[0], 8)] : undefined;
    const pcs = new Set(ws.notes.map((n) => ((n.pitch % 12) + 12) % 12));
    const octaveNames = nameStyle === 'octave' || (nameStyle === 'auto' && pcs.size === 1 && new Set(ws.notes.map((n) => n.pitch)).size > 1);
    const nameOf = (p: number, acc?: -1 | 1) => (octaveNames ? noteName(p, naming, ws.keySig, acc) : pitchClassName(p, naming, ws.keySig, acc));

    // measures inside the practised range (the range is given in played measures)
    let inRange = (_m: number) => true;
    if (range) {
      const set = new Set<number>();
      for (let pm = range.from; pm <= range.to; pm++) set.add(wf.writtenMeasure(pm));
      inRange = (m) => set.has(m);
    }

    // vertical metrics
    const pitches = (hand: Hand) => ws.notes.filter((n) => n.hand === hand).map((n) => n.pitch);
    const overflow = (hand: Hand) => {
      const ps = pitches(hand);
      if (!ps.length) return { up: 0, down: 0 };
      const clef = ws.clefs[hand];
      const hi = clef === 'treble' ? 79 : 59;
      const lo = clef === 'treble' ? 62 : 41;
      return { up: Math.max(0, Math.max(...ps) - hi) * 3.2, down: Math.max(0, lo - Math.min(...ps)) * 3.2 };
    };
    const oR = overflow('R');
    const oL = overflow('L');
    const hasChords = !!ws.chords?.length;
    const hasVolta = !!rep?.voltas.length;
    const hasDyn = !!ws.dynamics?.length || !!ws.hairpins?.length;
    const hasLyrics = !!ws.lyrics?.length;
    const hasPedal = !!ws.pedals?.length;
    const topHand: Hand = scoreHands.includes('R') ? 'R' : 'L';
    const bottomHand: Hand = two ? 'L' : topHand;
    const topO = topHand === 'R' ? oR : oL;
    const bottomDown = two ? oL.down : topO.down;
    const staveH = 40; // 5 lines, 10 px spacing
    const headRows = (hasChords ? 30 : 0) + (hasVolta ? 26 : 0);
    const noteRoomTop = (compact ? 6 : 18) + (showFingering ? 12 : 0) + topO.up;
    const nameRoom = showNoteNames ? 14 : 0;
    const fingerRoomBottom = two && showFingering && ws.notes.some((n) => n.hand === 'L' && n.finger) ? 12 : 0;
    const gap = two ? 62 + oR.down + oL.up + nameRoom + (hasDyn ? 10 : 0) + (hasLyrics ? 16 : 0) : 0;
    // rows under the lowest staff: dynamics (single staff), text, counts, pedal
    const rowsBelow = (!two && hasDyn ? 18 : 0) + (!two && hasLyrics ? 16 : 0) + (showCounts ? 16 : 0) + (hasPedal ? 18 : 0);

    const draw = (extraTop: number, extraBottom: number): { top: number; bottom: number } => {
      host.innerHTML = '';
      noteEls.current = new Map();
      linesRef.current = [];
      lastLine.current = -1;

      const padTop = headRows + noteRoomTop + extraTop;
      const belowBase = 22 + bottomDown + nameRoom + fingerRoomBottom + extraBottom; // from the bottom line to the first row
      const padBottom = Math.max((compact ? 18 : 30) + bottomDown + nameRoom + extraBottom, belowBase + rowsBelow + (rowsBelow ? 6 : 0));
      const sysH = padTop + staveH + (two ? gap + staveH : 0) + padBottom;

      // magnification: fit one system into fitHeight, else --score-scale
      const zoom = fitHeight ? Math.max(1, Math.min(maxScale, fitHeight / sysH)) : scale;
      const total = Math.min(width / zoom, maxWidth ?? width);
      scaleRef.current = zoom;
      const left = two ? 18 : 6;
      const avail = total - left - 6;

      // greedy line breaking; narrow screens space the notes a little tighter so that two bars fit
      const tight = total < 480 ? (fitContent ? 0.68 : 0.84) : 1;
      const natural = measures.map((m) => measureWidth(m, showCounts ? beatUnit(ws) : 0) * tight + (rep?.starts.includes(m.index) ? 14 : 0) + (rep?.ends.includes(m.index) ? 10 : 0));
      const lines: number[][] = [];
      let cur: number[] = [];
      let used = 0;
      measures.forEach((_m, i) => {
        const extra = cur.length === 0 ? lineExtra + (lines.length === 0 ? timeExtra : 0) : 0;
        if (cur.length > 0 && used + natural[i] > avail) {
          lines.push(cur);
          cur = [];
          used = 0;
          used += lineExtra + natural[i];
          cur.push(i);
          return;
        }
        used += extra + natural[i];
        cur.push(i);
      });
      if (cur.length) lines.push(cur);
      const height = lines.length * sysH + 4;

      const renderer = new Renderer(host, Renderer.Backends.SVG);
      renderer.resize(total * zoom, height * zoom);
      const ctx = renderer.getContext();
      if (zoom !== 1) ctx.scale(zoom, zoom);
      ctx.setFillStyle(fg);
      ctx.setStrokeStyle(fg);
      const svg = host.querySelector('svg');
      if (svg) {
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', ariaLabel);
      }

      const lastOpen: Partial<Record<Hand, { note: StaveNote; line: number }>> = {};
      const lineInfos: LineInfo[] = [];
      const lineY: { topLine: number; topBottom: number; bottomLine: number }[] = [];
      const labels: { x: number; y: number; text: string; cls: string; anchor?: string }[] = [];
      const noteAt = new Map<string, { note: StaveNote; line: number }>();
      const struck: Record<Hand, { beat: number; note: StaveNote }[]> = { R: [], L: [] };
      const slurKey = (hand: Hand, beat: number) => `${hand}:${Math.round(beat * 1000)}`;
      let needTop = 0;
      let needBottom = 0;
      let usedWidth = 0;

      lines.forEach((idxs, li) => {
        const yTop = li * sysH;
        const extras = lineExtra + (li === 0 ? timeExtra : 0);
        const nat = idxs.reduce((s, i) => s + natural[i], 0);
        let stretch = (avail - extras) / nat;
        if (li === lines.length - 1 && lines.length > 1 && stretch > 1.35) stretch = 1.35;
        if (lines.length === 1 && stretch > 1.6) stretch = 1.6;
        if (lines.length === 1 && fitContent && stretch > 1.25) stretch = 1.25;
        let x = left;
        const staffTop = yTop + padTop;
        const info: LineInfo = {
          top: staffTop - 10, bottom: staffTop + staveH + (two ? gap + staveH : 0) + 10, sysTop: yTop, sysBottom: yTop + sysH, startBeat: measures[idxs[0]].start, endBeat: 0, points: [],
          staves: scoreHands.map((hand, hi) => ({ hand, clef: ws.clefs[hand], topY: staffTop + (hi === 1 ? staveH + gap : 0) })),
        };
        const bottomLine = staffTop + staveH + (two ? gap + staveH : 0);
        lineY.push({ topLine: staffTop, topBottom: staffTop + staveH, bottomLine });

        idxs.forEach((mi, k) => {
          const m = measures[mi];
          const w = natural[mi] * stretch + (k === 0 ? extras : 0);
          const repBegin = !!rep?.starts.includes(mi);
          const repEnd = !!rep?.ends.includes(mi);
          const last = mi === measures.length - 1;
          const staves: Partial<Record<Hand, Stave>> = {};
          scoreHands.forEach((hand, hi) => {
            const y = staffTop - 40 + (hi === 1 ? staveH + gap : 0);
            const st = new Stave(x, y, w);
            if (k === 0) {
              st.addClef(ws.clefs[hand]);
              if (ws.keySig !== 0) st.addKeySignature(keySpec);
              if (li === 0 && !hideTime) st.addTimeSignature(`${ws.timeSig[0]}/${ws.timeSig[1]}`);
            }
            if (repBegin) st.setBegBarType(Barline.type.REPEAT_BEGIN);
            if (repEnd) st.setEndBarType(Barline.type.REPEAT_END);
            else if (last && !hideTime) st.setEndBarType(Barline.type.END);
            if (hi === 0) {
              const v = rep?.voltas.find((vv) => mi >= vv.from && mi <= vv.to);
              if (v) {
                // later endings stay open on the right, as in print
                const type = v.from === v.to ? (v.n === 1 ? VoltaType.BEGIN_END : VoltaType.BEGIN) : mi === v.from ? VoltaType.BEGIN : mi === v.to ? VoltaType.END : VoltaType.MID;
                st.setVoltaType(type, `${v.n}.`, yTop + (hasChords ? 30 : 0) + 5 - st.getYForTopText(st.getNumLines()));
              }
            }
            st.setContext(ctx);
            staves[hand] = st;
          });
          const staveList = scoreHands.map((h) => staves[h]!);
          if (k === 0) Stave.formatBegModifiers(staveList);
          // align note start across the two staves
          const startX = Math.max(...staveList.map((s) => s.getNoteStartX()));
          for (const s of staveList) s.setNoteStartX(startX);
          for (const s of staveList) s.draw();
          if (two) {
            if (k === 0) {
              new StaveConnector(staves.R!, staves.L!).setType('brace').setContext(ctx).draw();
              new StaveConnector(staves.R!, staves.L!).setType('singleLeft').setContext(ctx).draw();
            }
            if (repBegin) new StaveConnector(staves.R!, staves.L!).setType('boldDoubleLeft').setContext(ctx).draw();
            new StaveConnector(staves.R!, staves.L!).setType(last || repEnd ? 'boldDoubleRight' : 'singleRight').setContext(ctx).draw();
          }

          const voices: Voice[] = [];
          const beams: Beam[] = [];
          const ties: StaveTie[] = [];
          const made: { tick: Tick; note: StaveNote; hand: Hand }[] = [];
          for (const hand of scoreHands) {
            const ticks = m.hands[hand] ?? [];
            const clef = ws.clefs[hand];
            const dimmed = (hands !== 'both' && hands !== hand) || !inRange(mi);
            const fingerBelow = hand === 'L' && two;
            const notes: StaveNote[] = ticks.map((t) => {
              // the whole rest hangs from the fourth line, all other rests sit on the middle line
              const restKey = t.vexDur === 'w' ? (clef === 'treble' ? 'd/5' : 'f/3') : clef === 'treble' ? 'b/4' : 'd/3';
              const keys = t.rest ? [restKey] : t.pitches.map((p, j) => vexKey(p, ws.keySig, t.accs?.[j]).key);
              const note = new StaveNote({ keys, duration: t.vexDur + (t.rest ? 'r' : ''), dots: t.dots, clef, autoStem: true, alignCenter: !!t.fullRest });
              if (t.dots) Dot.buildAndAttach([note], { all: true });
              // explicit ink: VexFlow would draw stems in its default black (invisible in dark mode)
              note.setStyle(dimmed ? { fillStyle: dim, strokeStyle: dim } : { fillStyle: fg, strokeStyle: fg });
              if (!t.rest && !t.tied) {
                if (showFingering && !dimmed) {
                  const fs = t.fingers.filter(Boolean);
                  // numbers below the staff and on whole notes are drawn by hand further down: VexFlow
                  // would put them into beams or into the staff
                  if (fs.length && !fingerBelow && t.vexDur !== 'w') {
                    // chords: fingers from the lowest to the highest note, e.g. 5-3-1
                    const a = new Annotation(fs.join('-')).setVerticalJustification(AnnotationVerticalJustify.TOP);
                    a.setFont(textFont, 10.5, 600);
                    a.setStyle({ fillStyle: helper });
                    note.addModifier(a, 0);
                  }
                }
                noteAt.set(slurKey(hand, t.start), { note, line: li });
                struck[hand].push({ beat: t.start, note });
              }
              made.push({ tick: t, note, hand });
              return note;
            });
            const voice = new Voice({ numBeats: ws.timeSig[0], beatValue: ws.timeSig[1] }).setMode(VoiceMode.SOFT);
            voice.addTickables(notes);
            Accidental.applyAccidentals([voice], keySpec);
            voices.push(voice);
            const ink = dimmed ? dim : fg;
            if (notes.some((n) => !n.isRest())) {
              beams.push(...Beam.generateBeams(notes, { maintainStemDirections: false, ...(beamGroups ? { groups: beamGroups } : {}) }).map((b) => b.setStyle({ fillStyle: ink, strokeStyle: ink })));
            }
            // articulation goes to the note-head side (stems are final after beaming)
            ticks.forEach((t, i) => {
              if (t.rest || !t.art) return;
              const n = notes[i];
              const a = new Articulation(t.art === 'staccato' ? 'a.' : t.art === 'accent' ? 'a>' : 'a-');
              a.setPosition(n.getStemDirection() === 1 ? Modifier.Position.BELOW : Modifier.Position.ABOVE);
              a.setStyle({ fillStyle: ink, strokeStyle: ink });
              n.addModifier(a, 0);
            });
            // ties
            ticks.forEach((t, i) => {
              if (t.rest) return;
              const open = lastOpen[hand];
              if (t.tied && open) {
                const sameLine = open.line === li;
                const idx = t.pitches.map((_, j) => j);
                ties.push(new StaveTie({ firstNote: sameLine ? open.note : null, lastNote: notes[i], firstIndexes: idx, lastIndexes: idx }));
              }
              if (t.tieNext) lastOpen[hand] = { note: notes[i], line: li };
              else delete lastOpen[hand];
            });
          }
          const formatter = new Formatter();
          for (const v of voices) formatter.joinVoices([v]);
          formatter.formatToStave(voices, staveList[0]);
          voices.forEach((v, i) => v.draw(ctx, staveList[i]));
          for (const b of beams) b.setContext(ctx).draw();
          for (const t of ties) t.setContext(ctx).draw();

          // collect positions, elements and labels
          const first = staveList[0];
          const seen = new Set<number>();
          for (const { tick, note, hand } of made) {
            const nx = (tick.fullRest ? first.getNoteStartX() + 4 : note.getAbsoluteX()) + 6;
            if (!seen.has(tick.start)) {
              seen.add(tick.start);
              info.points.push({ beat: tick.start, x: nx });
            }
            if (tick.rest) continue;
            // room really needed above the top staff and below the bottom staff (stems, beams, ledger lines)
            if (hand === topHand || hand === bottomHand) {
              const ys = note.getYs();
              let lo = Math.min(...ys) - 6;
              let hi = Math.max(...ys) + 6;
              if (note.hasStem()) {
                const ext = note.getStemExtents();
                lo = Math.min(lo, ext.topY, ext.baseY);
                hi = Math.max(hi, ext.topY, ext.baseY);
              }
              const sTopY = info.staves.find((sv) => sv.hand === hand)?.topY ?? staffTop;
              const active = !tick.tied && !((hands !== 'both' && hands !== hand) || !inRange(mi));
              const fingerText = showFingering && active ? tick.fingers.filter(Boolean).join('-') : '';
              const below = hand === 'L' && two;
              // below the staff, the note heads, stems and beams: fingering (left hand), then the note names
              let underY = Math.max(sTopY + staveH, hi) + 12;
              if (fingerText && below) {
                labels.push({ x: nx, y: underY, text: fingerText, cls: 'finger', anchor: 'middle' });
                underY += 12;
              } else if (fingerText && tick.vexDur === 'w') {
                labels.push({ x: nx, y: Math.min(sTopY, lo) - 5, text: fingerText, cls: 'finger', anchor: 'middle' });
              }
              if (showNoteNames && active) labels.push({ x: nx, y: underY, text: tick.pitches.map((p, j) => nameOf(p, tick.accs?.[j])).join(' '), cls: 'notename', anchor: 'middle' });
              if (tick.fermata) {
                // drawn by hand: above the staff, the note and its fingering number
                const fingerAbove = showFingering && !(hand === 'L' && two) && tick.fingers.some(Boolean);
                                labels.push({ x: nx, y: Math.min(sTopY, lo) - 5 - (fingerAbove ? (tick.vexDur === 'w' ? 15 : 22) : 0), text: '\uE4C0', cls: `fermata${(hands !== 'both' && hands !== hand) || !inRange(mi) ? ' dimmed' : ''}`, anchor: 'middle' });
              }
              if (hand === topHand) {
                const above = staffTop - lo + (showFingering && !(hand === 'L' && two) && tick.fingers.some(Boolean) ? 21 : 0) + (tick.fermata ? 18 : 0) + (tick.art ? 6 : 0) + (ws.slurs?.some((sl) => sl.hand === hand && tick.start >= sl.start - 1e-6 && tick.start <= sl.end + 1e-6) ? 14 : 0) + 3;
                needTop = Math.max(needTop, above - noteRoomTop);
              }
              if (hand === bottomHand) {
                const below = hi - bottomLine + (showNoteNames ? 13 : 0) + (showFingering && hand === 'L' && two && tick.fingers.some(Boolean) ? 13 : 0) + (tick.art ? 6 : 0) + 3;
                needBottom = Math.max(needBottom, below - (22 + bottomDown + nameRoom));
              }
            }
            const el = note.getSVGElement();
            const targets = (wi: number) => wf.noteMap[wi] ?? [];
            if (el && !tick.tied) {
              const heads = Array.from(el.querySelectorAll<SVGElement>('.vf-notehead'));
              tick.noteIdx.forEach((wi, j) => {
                for (const ni of targets(wi)) {
                  const list = noteEls.current.get(ni) ?? [];
                  list.push(heads.length === tick.noteIdx.length ? heads[j] : (el as SVGElement));
                  if (tick.noteIdx.length === 1) list.push(el as SVGElement);
                  noteEls.current.set(ni, list);
                }
              });
            } else if (el) {
              for (const wi of tick.noteIdx) for (const ni of targets(wi)) noteEls.current.get(ni)?.push(el as SVGElement);
            }
          }
          const anchorX = (beat: number) => {
            const at = made.filter((mm) => mm.tick.start >= beat - 1e-6).sort((a, b) => a.tick.start - b.tick.start)[0];
            return (at && !at.tick.fullRest ? at.note.getAbsoluteX() : first.getNoteStartX()) - 2;
          };
          const within = (beat: number) => beat >= m.start - 1e-6 && beat < m.start + m.len - 1e-6;
          for (const c of ws.chords ?? []) {
            if (within(c.start)) labels.push({ x: anchorX(c.start), y: yTop + 16, text: chordSymbolName(c.symbol, naming), cls: 'chord' });
          }
          for (const d of ws.dynamics ?? []) {
            if (within(d.start)) labels.push({ x: anchorX(d.start), y: (two ? staffTop + staveH : bottomLine + bottomDown + extraBottom) + 34 + (showNoteNames ? 12 : 0), text: d.mark, cls: 'dynamic' });
          }
          info.points.push({ beat: m.start + m.len, x: x + w - 4 });
          info.endBeat = m.start + m.len;
          x += w;
        });
        usedWidth = Math.max(usedWidth, x);
        info.points.sort((a, b) => a.beat - b.beat || a.x - b.x);
        lineInfos.push(info);
      });

      // slurs: one curve on the same system, two open halves across a line break
      if (svg && ws.slurs?.length) svg.setAttribute('data-slurs', String(ws.slurs.length));
      for (const sl of ws.slurs ?? []) {
        const a = noteAt.get(slurKey(sl.hand, sl.start));
        const b = noteAt.get(slurKey(sl.hand, sl.end));
        if (!a || !b) continue;
        // below the heads when every stem under the slur points up, otherwise above the notes
        const up = (n: StaveNote) => !n.hasStem() || n.getStemDirection() === 1;
        const allUp = struck[sl.hand].filter((x) => x.beat >= sl.start - 1e-6 && x.beat <= sl.end + 1e-6).every((x) => up(x.note));
        const side = (n: StaveNote) => (allUp || !up(n) ? Curve.Position.NEAR_HEAD : Curve.Position.NEAR_TOP);
        const opts = { cps: [{ x: 0, y: 12 }, { x: 0, y: 12 }], thickness: 1.6, position: side(a.note), positionEnd: side(b.note), invert: !allUp && up(a.note) };
        if (!allUp && a.line === b.line && svg) {
          // mixed stems: an arc above everything it spans (heads, stems and beams)
          const topOf = (n: StaveNote) => {
            let y = Math.min(...n.getYs()) - 5;
            if (n.hasStem()) {
              const ext = n.getStemExtents();
              y = Math.min(y, ext.topY, ext.baseY);
            }
            return y;
          };
          const span = struck[sl.hand].filter((x) => x.beat >= sl.start - 1e-6 && x.beat <= sl.end + 1e-6);
          const x1 = a.note.getAbsoluteX() + 6;
          const x2 = b.note.getAbsoluteX() + 6;
          const y1 = topOf(a.note) - 5;
          const y2 = topOf(b.note) - 5;
          const peak = Math.min(...span.map((x) => topOf(x.note))) - 12;
          const c1 = Math.min(y1, peak) - 4;
          const c2 = Math.min(y2, peak) - 4;
          const dx = (x2 - x1) / 4;
          svgEl(svg, 'path', {
            d: `M ${x1} ${y1} C ${x1 + dx} ${c1}, ${x2 - dx} ${c2}, ${x2} ${y2} C ${x2 - dx} ${c2 - 2.2}, ${x1 + dx} ${c1 - 2.2}, ${x1} ${y1} Z`,
            class: 'score-slur',
          });
          continue;
        }
        const curves = a.line === b.line ? [new Curve(a.note, b.note, opts)] : [new Curve(a.note, undefined, opts), new Curve(undefined, b.note, opts)];
        for (const c of curves) {
          try {
            c.setContext(ctx).draw();
          } catch {
            /* a slur that cannot be drawn must not take the score down */
          }
        }
      }

      if (svg) {
        lineInfos.forEach((info, li) => {
          const ly = lineY[li];
          const xb = (beat: number) => xAtBeat(info.points, beat);
          const onLine = (beat: number) => beat >= info.startBeat - 1e-6 && beat < info.endBeat - 1e-6;
          const dynY = (two ? ly.topBottom : ly.bottomLine + bottomDown + extraBottom) + 29 + (showNoteNames ? 12 : 0);
          for (const h of ws.hairpins ?? []) {
            const from = Math.max(h.start, info.startBeat);
            const to = Math.min(h.end, info.endBeat);
            if (to - from < 1e-6) continue;
            const x1 = xb(from) - 2;
            const x2 = Math.max(x1 + 16, xb(to) - (to >= info.endBeat - 1e-6 ? 6 : 16));
            // a hairpin continued from/onto another system stays slightly open at the cut
            const openL = h.type === 'cresc' ? (from > h.start + 1e-6 ? 2.5 : 0) : 5.5;
            const openR = h.type === 'cresc' ? 5.5 : to < h.end - 1e-6 ? 2.5 : 0;
            for (const sgn of [-1, 1]) svgEl(svg, 'line', { x1, y1: dynY + sgn * openL, x2, y2: dynY + sgn * openR, class: 'score-line hairpin' });
          }
          let rowY = ly.bottomLine + 22 + bottomDown + nameRoom + fingerRoomBottom + extraBottom;
          if (!two && hasDyn) rowY += 18;
          if (hasLyrics) {
            const y = two ? ly.topBottom + 32 + nameRoom + oR.down + (hasDyn ? 16 : 0) : rowY + 11;
            for (const t of ws.lyrics ?? []) if (onLine(t.start)) labels.push({ x: xb(t.start), y, text: t.text, cls: 'lyric', anchor: 'middle' });
            if (!two) rowY += 16;
          }
          if (showCounts) {
            const unit = beatUnit(ws);
            const full = measureLen(ws);
            for (const mi of lines[li]) {
              const m = measures[mi];
              const starts = new Set<number>();
              for (const hand of scoreHands) for (const t of m.hands[hand] ?? []) if (!t.rest && !t.tied) starts.add(Math.round(t.start * 1000));
              // a pickup counts the end of a measure (e.g. "4" for one quarter before the bar line)
              const offset = mi === 0 && m.len < full - 1e-6 ? Math.round((full - m.len) / unit) : 0;
              const n = Math.round(m.len / unit);
              for (let i = 0; i < n; i++) {
                const b = m.start + i * unit;
                labels.push({ x: xb(b), y: rowY + 11, text: String(offset + i + 1), cls: 'count', anchor: 'middle' });
                if (unit >= 1 && starts.has(Math.round((b + unit / 2) * 1000))) labels.push({ x: xb(b + unit / 2), y: rowY + 11, text: '+', cls: 'count sub', anchor: 'middle' });
              }
            }
            rowY += 16;
          }
          if (hasPedal) {
            const y = rowY + 12;
            for (const p of ws.pedals ?? []) {
              const from = Math.max(p.start, info.startBeat);
              const to = Math.min(p.end, info.endBeat);
              if (to - from < 1e-6) continue;
              const x1 = xb(from) - 6;
              const x2 = Math.max(x1 + 34, xb(to) - 8);
              const starts = from <= p.start + 1e-6;
              if (starts) labels.push({ x: x1, y, text: 'Ped.', cls: 'pedal' });
              const ends = to >= p.end - 1e-6;
              svgEl(svg, 'path', { d: `M ${x1 + (starts ? 27 : 0)} ${y} H ${x2}${ends ? ` V ${y - 7}` : ''}`, class: 'score-line pedal', fill: 'none' });
            }
          }
        });
        for (const l of labels) svgEl(svg, 'text', { x: l.x, y: l.y, class: `score-label ${l.cls}`, ...(l.anchor ? { 'text-anchor': l.anchor } : {}) }, l.text);
      }
      if (fitContent && lines.length === 1 && usedWidth + 8 < total && svg) {
        // not renderer.resize(): that would apply the zoom a second time
        const w = usedWidth + 8;
        svg.setAttribute('width', String(w * zoom));
        svg.setAttribute('viewBox', `0 0 ${w} ${height}`);
        svg.style.width = `${w * zoom}px`;
        host.style.width = `${w * zoom}px`;
      } else host.style.width = '';
      linesRef.current = lineInfos;
      return { top: needTop, bottom: needBottom };
    };

    // second pass only when stems, beams or ledger lines need more room than estimated
    const need = draw(0, 0);
    if (need.top > 1 || need.bottom > 1) draw(Math.max(0, Math.ceil(need.top)), Math.max(0, Math.ceil(need.bottom)));
    setRenderTick((t) => t + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wf, width, ready, naming, showNoteNames, showFingering, hands, range?.from, range?.to, compact, maxWidth, hideTime, theme, scale, fitHeight, maxScale, showCounts, nameStyle, fitContent, ariaLabel]);

  // marks are applied as CSS classes on the engraved elements (no re-engraving); a repeated
  // measure shows the weakest of its passes
  useLayoutEffect(() => {
    const best = new Map<SVGElement, NoteMark | undefined>();
    for (const [idx, els] of noteEls.current) {
      const mark = marks?.[idx];
      for (const el of els) {
        const prev = best.get(el);
        if (!best.has(el) || (mark && (!prev || MARK_RANK[mark] > MARK_RANK[prev]))) best.set(el, mark);
      }
    }
    for (const [el, mark] of best) {
      const keep = Array.from(el.classList).filter((c) => !c.startsWith('mark-'));
      el.setAttribute('class', [...keep, ...(mark ? [`mark-${mark}`] : [])].join(' '));
    }
  }, [marks, renderTick]);

  // wrong notes as red ×-heads at the beat where they were played
  useLayoutEffect(() => {
    const svg = hostRef.current?.querySelector('svg');
    if (!svg) return;
    svg.querySelector('.score-extras')?.remove();
    const lines = linesRef.current;
    if (!extras?.length || !lines.length) return;
    const g = svgEl(svg, 'g', { class: 'score-extras', 'data-testid': 'score-extras' });
    for (const x of extras) {
      const beat = wf.toWritten(x.beat);
      let li = lines.findIndex((l) => beat < l.endBeat - 1e-6);
      if (li < 0) li = lines.length - 1;
      const line = lines[li];
      // the staff of the hand that plays in this register
      const staff = line.staves.length === 1 ? line.staves[0] : line.staves.find((s) => (x.pitch >= 60 ? s.hand === 'R' : s.hand === 'L')) ?? line.staves[0];
      const sp = spell(x.pitch, score.keySig, accIn(score, x.pitch));
      const step = sp.octave * 7 + sp.letter;
      const cy = staff.topY + (TOP_LINE_STEP[staff.clef] - step) * 5;
      const cx = xAtBeat(line.points, Math.max(line.startBeat, beat));
      // ledger lines
      for (let y = staff.topY - 10; y >= cy - 1; y -= 10) svgEl(g, 'line', { x1: cx - 8, y1: y, x2: cx + 8, y2: y, class: 'ledger' });
      for (let y = staff.topY + 50; y <= cy + 1; y += 10) svgEl(g, 'line', { x1: cx - 8, y1: y, x2: cx + 8, y2: y, class: 'ledger' });
      svgEl(g, 'path', { d: `M ${cx - 4.5} ${cy - 4.5} L ${cx + 4.5} ${cy + 4.5} M ${cx - 4.5} ${cy + 4.5} L ${cx + 4.5} ${cy - 4.5}`, class: x.faint ? 'xhead faint' : 'xhead', 'data-pitch': x.pitch });
      if (sp.acc) svgEl(g, 'text', { x: cx - 13, y: cy + 4, class: x.faint ? 'xacc faint' : 'xacc' }, sp.acc === 1 ? '♯' : '♭');
    }
  }, [extras, renderTick, wf, score]);

  useLayoutEffect(() => {
    placeCursor(cursorBeatRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderTick]);

  useEffect(() => {
    placeCursor(cursorBeat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursorBeat]);

  return (
    <div className={`score-view${compact ? ' compact' : ''}`} ref={wrapRef} data-testid="score-view" data-rendered={renderTick > 0 ? 'true' : 'false'}>
      <div ref={hostRef} className="score-host" />
      <div ref={cursorRef} className="score-cursor" style={{ display: 'none' }} />
    </div>
  );
});

/** Colour key for the marks of a play-mode result. */
export function ScoreLegend({ wrong = false, className }: { wrong?: boolean; className?: string }) {
  const t = useT(scoreMsg);
  const items: [string, string][] = [['perfekt', t('perfect')], ['gut', t('good')], ['ok', t('ok')], ['frueh', t('early')], ['spaet', t('late')], ['verpasst', t('missed')]];
  return (
    <ul className={`score-legend ${className ?? ''}`} data-testid="score-legend" aria-label={t('legendAria')}>
      {items.map(([cls, label]) => (
        <li key={cls}><i className={`dot ${cls}`} aria-hidden="true" />{label}</li>
      ))}
      {wrong && <li><i className="dot wrong" aria-hidden="true">×</i>{t('wrongNote')}</li>}
    </ul>
  );
}
