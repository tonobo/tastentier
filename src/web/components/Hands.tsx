// Stylised hands seen from above, drawn over the on-screen keyboard: palm below the keys, the fingers reach up onto
// them, the tips (with the finger number) sit on the keys the fingers rest on. A position change glides (unless the
// learner prefers reduced motion); a ghost and an arrow show where the hand goes next. Where the keys are too narrow
// for a drawing, only numbered dots on the keys remain.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { FingerMap } from '../../shared/engine/handPositions';
import { isBlackKey } from '../../shared/music';
import type { Finger, Hand } from '../../shared/score';
import { handToneColours } from '../../shared/handTones';
import { useT } from '../i18n';
import { useApp } from '../state';
import { handsMsg } from './Hands.i18n';
import './hands.css';

export interface HandView {
  hand: Hand;
  /** key under each finger (thumb first) */
  keys: FingerMap;
  /** finger(s) that play now */
  active?: Finger[];
  /** finger(s) that play next (lighter mark) */
  next?: Finger[];
  /** finger(s) pressing their key right now (simulation) */
  pressed?: Finger[];
  /** where the hand goes next: drawn as an outline */
  ghost?: FingerMap | null;
  /** an arrow from one key to another (the leading finger's way) */
  arrow?: { from: number; to: number } | null;
  /** thumb passing under / a finger crossing over: changes what is drawn on top */
  crossing?: { kind: 'thumb-under' | 'finger-over'; finger: Finger } | null;
  /** the hand does not play at the moment (drawn quieter) */
  resting?: boolean;
  /** the move it is about (for tests and styling) */
  move?: string;
}

export interface KeyLayout {
  /** lowest drawn pitch (a C) and the number of white keys */
  lo: number;
  whites: number;
  /** size of the keyboard element in px */
  width: number;
  height: number;
  /** only numbered dots (no room for a drawn hand, e.g. a phone held sideways) */
  dots?: boolean;
}

/** keys narrower than this get dots instead of a drawn hand */
export const MIN_HAND_KEY_PX = 24;

export function handsMode(l: KeyLayout): 'hand' | 'dots' {
  return !l.dots && l.width / l.whites >= MIN_HAND_KEY_PX && l.height >= 70 ? 'hand' : 'dots';
}

/** Height of the strip below the keys that holds the palms (0 in dots mode). */
export function laneHeight(l: KeyLayout): number {
  return handsMode(l) === 'hand' ? Math.round(Math.min(84, (l.width / l.whites) * 1.35)) : 0;
}

function whitesBefore(lo: number, p: number): number {
  let n = 0;
  for (let q = lo; q < p; q++) if (!isBlackKey(q)) n++;
  return n;
}

/** Centre of a key in px and the height where a finger tip rests on it. */
export function keyPoint(l: KeyLayout, pitch: number): { x: number; y: number } {
  const kw = l.width / l.whites;
  const i = whitesBefore(l.lo, pitch);
  return isBlackKey(pitch) ? { x: i * kw, y: l.height * 0.4 } : { x: (i + 0.5) * kw, y: l.height * 0.73 };
}

interface Geo {
  tips: { x: number; y: number }[];
}

function geoOf(l: KeyLayout, keys: FingerMap): Geo {
  return { tips: keys.map((p) => keyPoint(l, p)) };
}

function lerpGeo(a: Geo, b: Geo, k: number): Geo {
  return { tips: a.tips.map((t, i) => ({ x: t.x + (b.tips[i].x - t.x) * k, y: t.y + (b.tips[i].y - t.y) * k })) };
}

const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** The drawn geometry follows the target keys, gliding over `ms` (instantly with reduced motion). */
function useGlide(target: Geo, ms: number, reduced: boolean): Geo {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);
  const key = target.tips.map((t) => `${t.x.toFixed(1)},${t.y.toFixed(1)}`).join(' ');
  useEffect(() => {
    const from = shownRef.current;
    if (reduced || ms <= 0) {
      shownRef.current = target;
      setShown(target);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const frame = () => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      const g = lerpGeo(from, target, ease(k));
      shownRef.current = g;
      setShown(g);
      if (k < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reduced, ms]);
  return shown;
}

interface Shape {
  palm: { x: number; y: number; w: number; h: number; r: number };
  wrist: string;
  fingers: { finger: Finger; knuckle: { x: number; y: number }; tip: { x: number; y: number }; width: number }[];
  r: number;
}

/** Palm, knuckles and finger widths for tips at the given points. */
export function handShape(l: KeyLayout, hand: Hand, g: Geo): Shape {
  const kw = l.width / l.whites;
  const lane = laneHeight(l);
  const s = hand === 'R' ? 1 : -1;
  const ks = kw * 0.74;
  // the palm sits under fingers 2–5, a little towards the thumb
  const cx = (g.tips[1].x + g.tips[2].x + g.tips[3].x + g.tips[4].x) / 4 - s * kw * 0.15;
  const top = l.height + lane * 0.22;
  const h = lane * 0.78 + 4;
  const w = ks * 4;
  const palm = { x: cx - w / 2, y: top, w, h, r: Math.min(w, h) * 0.46 };
  const knuckles = [2, 3, 4, 5].map((f) => ({ x: cx + s * (f - 3.5) * ks, y: top + 3 + (f === 3 ? -2 : f === 5 ? 5 : f === 2 ? 1 : 0) }));
  const thumbKnuckle = { x: cx - s * (w / 2 - ks * 0.25), y: top + h * 0.42 };
  const r = Math.max(9, Math.min(14, kw * 0.28));
  const fingers = g.tips.map((tip, i) => ({
    finger: (i + 1) as Finger,
    knuckle: i === 0 ? thumbKnuckle : knuckles[i - 1],
    tip,
    width: kw * (i === 0 ? 0.46 : i === 4 ? 0.34 : 0.39),
  }));
  const wb = top + h - palm.r * 0.4;
  const wrist = `M${cx - w * 0.36},${wb} L${cx - w * 0.3},${top + h + lane} L${cx + w * 0.3},${top + h + lane} L${cx + w * 0.36},${wb} Z`;
  return { palm, wrist, fingers, r };
}

function DrawnHand({ l, view, reduced, mode }: { l: KeyLayout; view: HandView; reduced: boolean; mode: 'hand' | 'dots' }) {
  const target = useMemo(() => geoOf(l, view.keys), [l, view.keys]);
  const g = useGlide(target, 460, reduced);
  const shape = handShape(l, view.hand, g);
  const active = new Set(view.active ?? []);
  const next = new Set(view.next ?? []);
  const pressed = new Set(view.pressed ?? []);
  const tip = (f: (typeof shape.fingers)[number]) => {
    const r = mode === 'dots' ? Math.max(8, Math.min(12, (l.width / l.whites) * 0.36)) : shape.r;
    const press = pressed.has(f.finger);
    return (
      <g key={`t${f.finger}`} className={`tip${active.has(f.finger) ? ' active' : ''}${next.has(f.finger) ? ' next' : ''}${press ? ' pressed' : ''}`} data-finger={f.finger} data-pitch={view.keys[f.finger - 1]}>
        {active.has(f.finger) && <circle className="tip-ring" cx={f.tip.x} cy={f.tip.y} r={r + 4.5} />}
        {next.has(f.finger) && !active.has(f.finger) && <circle className="tip-next" cx={f.tip.x} cy={f.tip.y} r={r + 3.5} />}
        <circle className="tip-dot" cx={f.tip.x} cy={f.tip.y + (press ? 2 : 0)} r={press ? r * 0.92 : r} />
        <text x={f.tip.x} y={f.tip.y + (press ? 2 : 0)} dy="0.35em" fontSize={r * 1.15}>{f.finger}</text>
      </g>
    );
  };
  const finger = (f: (typeof shape.fingers)[number], under = false) => (
    <g key={`f${f.finger}`} className={`finger${under ? ' under' : ''}`}>
      <line className="finger-edge" x1={f.knuckle.x} y1={f.knuckle.y} x2={f.tip.x} y2={f.tip.y} strokeWidth={f.width + 3} />
      <line className="finger-fill" x1={f.knuckle.x} y1={f.knuckle.y} x2={f.tip.x} y2={f.tip.y} strokeWidth={f.width} />
    </g>
  );
  const cross = view.crossing;
  const thumb = shape.fingers[0];
  const others = shape.fingers.slice(1).filter((f) => !(cross?.kind === 'finger-over' && f.finger === cross.finger));
  const over = cross?.kind === 'finger-over' ? shape.fingers[cross.finger - 1] : null;
  const p = shape.palm;
  return (
    <g
      className={`hand hand-${view.hand}${view.resting ? ' resting' : ''}${cross ? ` crossing ${cross.kind}` : ''}`}
      data-testid={`hand-${view.hand}`} data-keys={view.keys.join(',')} data-active={[...active].join(',')} data-next={[...next].join(',')}
      data-pressed={[...pressed].join(',')} data-move={view.move ?? 'none'} data-resting={String(!!view.resting)}
    >
      {mode === 'hand' && (
        <>
          <path className="wrist" d={shape.wrist} />
          {others.map((f) => finger(f))}
          <rect className="palm" x={p.x} y={p.y} width={p.w} height={p.h} rx={p.r} />
          {/* passing under: the thumb shows through the hand, dashed */}
          {finger(thumb, cross?.kind === 'thumb-under')}
          {over && finger(over)}
        </>
      )}
      {(cross?.kind === 'thumb-under' ? [thumb, ...others, ...(over ? [over] : [])] : [...others, thumb, ...(over ? [over] : [])]).map(tip)}
    </g>
  );
}

function Ghost({ l, hand, keys, mode }: { l: KeyLayout; hand: Hand; keys: FingerMap; mode: 'hand' | 'dots' }) {
  const shape = handShape(l, hand, geoOf(l, keys));
  const r = mode === 'dots' ? Math.max(8, Math.min(12, (l.width / l.whites) * 0.36)) : shape.r;
  const p = shape.palm;
  return (
    <g className={`hand-ghost hand-${hand}`} data-testid={`hand-ghost-${hand}`} data-keys={keys.join(',')}>
      {mode === 'hand' && (
        <>
          <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={p.r} />
          {shape.fingers.map((f) => <line key={f.finger} x1={f.knuckle.x} y1={f.knuckle.y} x2={f.tip.x} y2={f.tip.y} />)}
        </>
      )}
      {shape.fingers.map((f) => (
        <g key={`g${f.finger}`}>
          <circle cx={f.tip.x} cy={f.tip.y} r={r} />
          <text x={f.tip.x} y={f.tip.y} dy="0.35em" fontSize={r * 1.05}>{f.finger}</text>
        </g>
      ))}
    </g>
  );
}

function Arrow({ l, hand, from, to }: { l: KeyLayout; hand: Hand; from: number; to: number }) {
  const a = keyPoint(l, from);
  const b = keyPoint(l, to);
  const y = l.height * 0.3;
  const dist = Math.abs(b.x - a.x);
  const peak = Math.max(8, y - Math.min(l.height * 0.22, 10 + dist * 0.12));
  const dir = b.x >= a.x ? 1 : -1;
  const x2 = b.x - dir * 6;
  return (
    <g className={`hand-arrow hand-${hand}`} data-testid={`hand-arrow-${hand}`} data-from={from} data-to={to}>
      <path d={`M${a.x},${y} Q${(a.x + x2) / 2},${peak} ${x2},${y}`} markerEnd={`url(#hand-arrowhead-${hand})`} />
    </g>
  );
}

/** The layer over the keys: hands, ghosts and arrows. `layout` comes from the keyboard. */
export function HandsLayer({ layout, hands }: { layout: KeyLayout; hands: HandView[] }) {
  const reduced = useReducedMotion();
  const t = useT(handsMsg);
  const mode = handsMode(layout);
  const lane = laneHeight(layout);
  const tone = useApp().state.settings.handTone ?? 'tone3';
  const skin = handToneColours(tone);
  if (layout.width <= 0) return null;
  return (
    <svg
      className={`hands-layer mode-${mode}${reduced ? ' reduced' : ''}`} data-testid="hands-layer" data-mode={mode} data-tone={skin ? tone : 'neutral'} role="img" aria-label={t('handsAria')}
      style={skin ? ({ ['--skin' as string]: skin.skin, ['--skin-edge' as string]: skin.edge }) : undefined}
      width={layout.width} height={layout.height + lane} viewBox={`0 0 ${layout.width} ${layout.height + lane}`}
    >
      <defs>
        {(['R', 'L'] as const).map((h) => (
          <marker key={h} id={`hand-arrowhead-${h}`} className={`hand-${h}`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" />
          </marker>
        ))}
      </defs>
      {hands.map((h) => h.ghost && <Ghost key={`g${h.hand}`} l={layout} hand={h.hand} keys={h.ghost} mode={mode} />)}
      {hands.map((h) => <DrawnHand key={h.hand} l={layout} view={h} reduced={reduced} mode={mode} />)}
      {hands.map((h) => h.arrow && h.arrow.from !== h.arrow.to && <Arrow key={`a${h.hand}`} l={layout} hand={h.hand} from={h.arrow.from} to={h.arrow.to} />)}
    </svg>
  );
}
