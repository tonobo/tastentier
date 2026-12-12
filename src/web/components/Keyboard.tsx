import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isBlackKey, pitchClassName, type NoteNaming } from '../../shared/music';
import { instrumentRange } from '../../shared/settings';
import { resumeAudio } from '../audio/output';
import { bus } from '../midi/bus';
import { KEY_LABELS, keyboardBase, onKeyboardBase } from '../midi/computerKeyboard';
import { isThrough } from '../midi/ports';
import { useMidi } from '../midi/provider';
import { useT } from '../i18n';
import { useApp } from '../state';
import { keyboardMsg } from './components.i18n';
import { HandsLayer, laneHeight, type HandView, type KeyLayout } from './Hands';

const LS_SHOW = 'tastentier.screenKeyboard';
function readShow(): boolean {
  try {
    return localStorage.getItem(LS_SHOW) === 'show';
  } catch {
    return false;
  }
}

export type KeyHint = 'next' | 'ok' | 'wrong';

interface Props {
  /** lowest and highest pitch to show (extended to full octaves) */
  from?: number;
  to?: number;
  hints?: Record<number, KeyHint>;
  naming?: NoteNaming;
  showNames?: boolean;
  /** show which computer keys play which piano keys */
  showComputerKeys?: boolean;
  /**
   * With a piano connected the keyboard can step aside (touch devices, see styles-tablet.css):
   * the wrapper carries data-midi / data-show and a toggle to bring it back. Default true.
   */
  autoHide?: boolean;
  /** hands drawn over the keys (learn mode, simulation) */
  hands?: HandView[];
  /** keys shown as pressed without a MIDI or pointer source (the simulation) */
  pressed?: number[];
  /** hands as numbered dots only (short screens) */
  handsDots?: boolean;
  /** a line above the keys inside the keyboard block (it stays with the keyboard on phones) */
  top?: ReactNode;
}

/** On-screen piano: shows held keys from any source and can be played with mouse or touch. */
export function Keyboard({ autoHide = true, ...props }: Props) {
  const midi = useMidi();
  const [show, setShow] = useState(readShow);
  const t = useT(keyboardMsg);
  const connected = autoHide && midi.activeInputs.length > 0;
  // computer-key letters only help without an instrument: with a real MIDI input they are just noise on the keys
  const instrument = midi.activeInputs.some((p) => !isThrough(p.name));
  const toggle = () => {
    const next = !show;
    setShow(next);
    try {
      localStorage.setItem(LS_SHOW, next ? 'show' : 'hide');
    } catch {
      /* private mode */
    }
  };
  return (
    <div className="keyboard-wrap" data-testid="keyboard-wrap" data-midi={String(connected)} data-show={String(show)} data-launcher-avoid="">
      {props.top}
      {connected && (
        <button type="button" className="btn tiny kb-toggle" onClick={toggle} aria-expanded={show} data-testid="keyboard-toggle">
          {t(show ? 'hide' : 'show')}
        </button>
      )}
      <PianoKeys {...props} showComputerKeys={props.showComputerKeys ?? !instrument} />
    </div>
  );
}

function PianoKeys({ from = 48, to = 84, hints, naming = 'de', showNames = false, showComputerKeys = true, hands, pressed, handsDots }: Omit<Props, 'autoHide' | 'top'>) {
  const lo = Math.floor(from / 12) * 12;
  const [held, setHeld] = useState<Set<number>>(() => new Set(bus.held.keys()));
  const [base, setBase] = useState(keyboardBase());
  // keys the learner's instrument does not have are dimmed (still playable on screen)
  const settings = useApp().state.settings;
  const inst = useMemo(() => instrumentRange(settings), [settings]);
  // drawn up to the next C; a range that already ends on the top C of the instrument gets no extra octave
  const hi = to % 12 === 0 && to >= inst.high ? to : Math.ceil((to + 1) / 12) * 12;
  const pointerNotes = useRef(new Map<number, number>());
  const scrollRef = useRef<HTMLDivElement>(null);
  const keysRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const withHands = !!hands?.length;
  useEffect(() => {
    const el = keysRef.current;
    if (!el || !withHands) return;
    const measure = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [withHands]);

  useEffect(() => {
    const off = bus.subscribe((e) => {
      if (e.type === 'cc') return;
      setHeld(new Set(bus.held.keys()));
    });
    const offBase = onKeyboardBase(setBase);
    return () => {
      off();
      offBase();
    };
  }, []);

  const keys = useMemo(() => {
    const whites: number[] = [];
    const blacks: { pitch: number; pos: number }[] = [];
    for (let p = lo; p <= hi; p++) {
      if (isBlackKey(p)) blacks.push({ pitch: p, pos: whites.length });
      else whites.push(p);
    }
    return { whites, blacks };
  }, [lo, hi]);

  const press = (pitch: number, pointerId: number, e: React.PointerEvent) => {
    e.preventDefault();
    resumeAudio();
    release(pointerId);
    pointerNotes.current.set(pointerId, pitch);
    bus.emit({ type: 'on', pitch, vel: 78, t: e.timeStamp || performance.now(), source: 'virtual' });
  };
  const release = (pointerId: number) => {
    const pitch = pointerNotes.current.get(pointerId);
    if (pitch === undefined) return;
    pointerNotes.current.delete(pointerId);
    bus.emit({ type: 'off', pitch, t: performance.now(), source: 'virtual' });
  };

  // where the keys are wider than the screen (phones) they scroll sideways: keep the hinted key,
  // or middle C, in view
  const handTarget = hands?.flatMap((h) => (h.active ?? []).map((f) => h.keys[f - 1]))[0];
  const target = Object.keys(hints ?? {}).map(Number).find((p) => hints?.[p] === 'next') ?? handTarget ?? Number(Object.keys(hints ?? {})[0] ?? 60);
  // a hand about to move: its way (from the old key to the new one) should be in view as a whole
  const way = hands?.find((h) => h.arrow)?.arrow;
  const wayFrom = way ? Math.min(way.from, way.to) : target;
  const wayTo = way ? Math.max(way.from, way.to) : target;
  useEffect(() => {
    const wrap = scrollRef.current;
    if (!wrap || wrap.scrollWidth <= wrap.clientWidth + 1) return;
    const a = wrap.querySelector<HTMLElement>(`[data-pitch="${wayFrom}"]`);
    const b = wrap.querySelector<HTMLElement>(`[data-pitch="${wayTo}"]`);
    const key = wrap.querySelector<HTMLElement>(`[data-pitch="${target}"]`);
    if (!key) return;
    let left = key.offsetLeft;
    let right = left + key.offsetWidth;
    if (a && b && b.offsetLeft + b.offsetWidth - a.offsetLeft <= wrap.clientWidth - 16) {
      left = Math.min(left, a.offsetLeft);
      right = Math.max(right, b.offsetLeft + b.offsetWidth);
    }
    if (left >= wrap.scrollLeft + 8 && right <= wrap.scrollLeft + wrap.clientWidth - 8) return;
    wrap.scrollTo({ left: Math.max(0, (left + right) / 2 - wrap.clientWidth / 2) });
  }, [target, wayFrom, wayTo, lo, hi]);

  const n = keys.whites.length;
  const layout: KeyLayout = useMemo(() => ({ lo, whites: n, width: size.width, height: size.height, dots: handsDots }), [lo, n, size, handsDots]);
  const simHeld = new Set(pressed ?? []);
  const cls = (p: number) => `${held.has(p) || simHeld.has(p) ? ' held' : ''}${hints?.[p] ? ` hint-${hints[p]}` : ''}${p < inst.low || p > inst.high ? ' off-instrument' : ''}`;
  const label = (p: number) => KEY_LABELS[p - base];

  return (
    <div className="keyboard-scroll" ref={scrollRef}>
    <div className={`keyboard-stage${withHands ? ' with-hands' : ''}`} style={withHands ? { paddingBottom: laneHeight(layout) } : undefined}>
    <div ref={keysRef} className="keyboard" data-testid="keyboard" data-from={lo} data-to={hi} data-instrument-low={inst.low} data-instrument-high={inst.high} style={{ ['--white-keys' as string]: n }} onContextMenu={(e) => e.preventDefault()}>
      {keys.whites.map((p, i) => (
        <button
          key={p}
          type="button"
          tabIndex={-1}
          className={`key white${cls(p)}${p === 60 ? ' middle-c' : ''}`}
          style={{ left: `${(i / n) * 100}%`, width: `${100 / n}%` }}
          data-pitch={p}
          aria-label={pitchClassName(p, naming)}
          onPointerDown={(e) => press(p, e.pointerId, e)}
          onPointerUp={(e) => release(e.pointerId)}
          onPointerLeave={(e) => release(e.pointerId)}
          onPointerCancel={(e) => release(e.pointerId)}
        >
          {showComputerKeys && label(p) && <span className="kbd-hint">{label(p)}</span>}
          {(showNames || p % 12 === 0) && <span className="key-name">{p % 12 === 0 && !showNames ? (p === 60 ? (naming === 'de' ? 'c¹' : 'C4') : '') : pitchClassName(p, naming)}</span>}
        </button>
      ))}
      {keys.blacks.map(({ pitch: p, pos }) => (
        <button
          key={p}
          type="button"
          tabIndex={-1}
          className={`key black${cls(p)}`}
          style={{ left: `${((pos - 0.3) / n) * 100}%`, width: `${(0.6 / n) * 100}%` }}
          data-pitch={p}
          aria-label={pitchClassName(p, naming)}
          onPointerDown={(e) => press(p, e.pointerId, e)}
          onPointerUp={(e) => release(e.pointerId)}
          onPointerLeave={(e) => release(e.pointerId)}
          onPointerCancel={(e) => release(e.pointerId)}
        >
          {showComputerKeys && label(p) && <span className="kbd-hint">{label(p)}</span>}
        </button>
      ))}
    </div>
    {withHands && size.width > 0 && <HandsLayer layout={layout} hands={hands!} />}
    </div>
    </div>
  );
}

export { keyboardRange } from '../lib/keyboardRange';

// The range hint lives in its own file; re-exported for existing importers.
export { RangeHint } from './RangeHint';

export interface StaticKeyMark {
  /** text on the key (finger number, note name …) */
  label?: string;
  /** 1 = main colour, 2 = second colour */
  group?: 1 | 2;
  /** small second line under the label (e.g. the note name under a finger number) */
  sub?: string;
}

/**
 * A picture of a keyboard for lesson texts: not playable, no sound, keys can be marked and labelled.
 * `from`/`to` must be white keys.
 */
export function StaticKeyboard({ from, to, marks = {}, names = {}, label }: { from: number; to: number; marks?: Record<number, StaticKeyMark>; names?: Record<number, string>; label?: string }) {
  const whites: number[] = [];
  const blacks: { pitch: number; pos: number }[] = [];
  for (let p = from; p <= to; p++) {
    if (isBlackKey(p)) blacks.push({ pitch: p, pos: whites.length });
    else whites.push(p);
  }
  const n = whites.length;
  const cls = (p: number) => (marks[p] ? ` marked g${marks[p].group ?? 1}` : '');
  const text = (p: number) => marks[p]?.label ?? names[p];
  const t = useT(keyboardMsg);
  return (
    <div className="kbfig-scroll">
      <div className="kbfig" role="img" aria-label={label ?? t('keyboard')} data-testid="static-keyboard" style={{ ['--white-keys' as string]: n }}>
        {whites.map((p, i) => (
          <span key={p} className={`k white${cls(p)}`} data-pitch={p} style={{ left: `${(i / n) * 100}%`, width: `${100 / n}%` }}>
            {text(p) !== undefined ? <b>{text(p)}</b> : marks[p] ? <b className="dot" /> : null}
            {marks[p]?.sub && <i className="sub">{marks[p].sub}</i>}
          </span>
        ))}
        {blacks.map(({ pitch: p, pos }) => (
          <span key={p} className={`k black${cls(p)}`} data-pitch={p} style={{ left: `${((pos - 0.3) / n) * 100}%`, width: `${(0.6 / n) * 100}%` }}>
            {text(p) !== undefined ? <b>{text(p)}</b> : marks[p] ? <b className="dot" /> : null}
            {marks[p]?.sub && <i className="sub">{marks[p].sub}</i>}
          </span>
        ))}
      </div>
    </div>
  );
}
