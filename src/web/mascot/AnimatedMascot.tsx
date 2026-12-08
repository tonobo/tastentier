// The living Tastentier: plays reactions from the mascot bus, blinks, does little things while idle, lights its
// key teeth to the notes being played and looks at the pointer. The decisions are in moves.ts (pure, tested);
// this file only connects them to time, the DOM and the settings.

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Mascot } from '../components/Mascot';
import { useT } from '../i18n';
import { bus as inputBus } from '../midi/bus';
import { useApp } from '../state';
import { mascotBus, type MascotMessage } from './bus';
import { mascotSpeechMsg, mascotUiMsg } from './mascot.i18n';
import { director, effectiveMotion, MascotPlayer, mouthKey, type MascotEvent, type MascotMotion, type MascotMove, type PlayerState } from './moves';
import './mascot.css';

/** The OS-level "reduce motion" preference, live. */
export function usePrefersReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(query);
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

/** Motion level from the learner's setting and the system preference. */
export function useMascotMotion(): MascotMotion {
  const setting = useApp().state.settings.mascotMotion;
  return effectiveMotion(setting, usePrefersReducedMotion());
}

export interface MascotController {
  trigger: (event: MascotEvent, extra?: Omit<MascotMessage, 'event'>) => void;
  play: (moves: MascotMove[], bpm?: number) => void;
  reset: () => void;
}

export interface LiveMascotOptions {
  stage: number;
  motion: MascotMotion;
  /** take events from the mascot bus: the primary mascot of a page, or the companion */
  listen?: 'primary' | 'secondary' | null;
  /** blink and small idle behaviour */
  idleLife?: boolean;
  /** key teeth light up with the notes being played */
  keysFromMidi?: boolean;
  /** the eyes follow the mouse pointer */
  followPointer?: boolean;
}

const nowEpoch = () => performance.timeOrigin + performance.now();
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** The state machine of one mascot on screen. */
export function useLiveMascot(o: LiveMascotOptions) {
  const playerRef = useRef<MascotPlayer | null>(null);
  playerRef.current ??= new MascotPlayer(director);
  const player = playerRef.current;
  const [state, setState] = useState<PlayerState>(player.state);
  const [beat, setBeat] = useState<{ ms: number; delay: number } | null>(null);
  const [blink, setBlink] = useState(false);
  const [lit, setLit] = useState<ReadonlySet<number>>(() => new Set());
  const svgRef = useRef<SVGSVGElement | null>(null);
  const timer = useRef(0);
  const ctxRef = useRef({ stage: o.stage, motion: o.motion });
  ctxRef.current = { stage: o.stage, motion: o.motion };

  const sync = useCallback(() => {
    setState(player.state);
    window.clearTimeout(timer.current);
    const d = player.nextDeadline();
    if (d === null) return;
    timer.current = window.setTimeout(() => {
      if (player.advance(performance.now())) sync();
    }, Math.max(0, d - performance.now()) + 4);
  }, [player]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const setTempo = useCallback((bpm?: number, epoch?: number) => {
    if (!bpm) return;
    const ms = 60_000 / bpm;
    // dance cycles are 1, 2 or 4 beats long: start them in phase with beat 0 of the metronome
    const cycle = ms * 4;
    const phase = epoch ? (((nowEpoch() - epoch) % cycle) + cycle) % cycle : 0;
    setBeat({ ms, delay: -phase });
  }, []);

  const handle = useCallback((m: MascotMessage) => {
    const { stage, motion } = ctxRef.current;
    if (m.stop) {
      player.stopAmbient(m.event);
      sync();
      return;
    }
    setTempo(m.bpm, m.beatEpoch);
    if (player.trigger(m.event, { now: performance.now(), stage, motion, subtle: m.subtle, date: new Date(), bpm: m.bpm })) sync();
  }, [player, sync, setTempo]);

  const controller = useMemo<MascotController>(() => ({
    trigger: (event, extra = {}) => handle({ event, ...extra }),
    play: (moves, bpm) => {
      setTempo(bpm ?? 100);
      player.play(moves.map((move) => ({ move })), performance.now());
      sync();
    },
    reset: () => {
      player.reset();
      sync();
    },
  }), [handle, player, sync, setTempo]);

  // events from the bus
  useEffect(() => {
    if (!o.listen) return;
    return mascotBus.subscribe(handle, { primary: o.listen === 'primary' });
  }, [o.listen, handle]);

  // switched off: back to rest at once
  useEffect(() => {
    if (o.motion === 'off') controller.reset();
  }, [o.motion, controller]);

  // blinking and idle behaviour (full motion only)
  const lively = o.idleLife && o.motion === 'full';
  useEffect(() => {
    if (!lively) return;
    let blinkT = 0;
    let idleT = 0;
    const nextBlink = () => {
      blinkT = window.setTimeout(() => {
        if (!document.hidden) {
          setBlink(true);
          window.setTimeout(() => setBlink(false), 130);
        }
        nextBlink();
      }, rand(2200, 6500));
    };
    const nextIdle = () => {
      idleT = window.setTimeout(() => {
        if (!document.hidden && player.idle(director.idle(), performance.now())) sync();
        nextIdle();
      }, rand(7000, 14_000));
    };
    nextBlink();
    nextIdle();
    return () => {
      window.clearTimeout(blinkT);
      window.clearTimeout(idleT);
    };
  }, [lively, player, sync]);

  // key teeth light up with the played notes
  useEffect(() => {
    if (!o.keysFromMidi || o.motion === 'off') return;
    const held = new Map<number, number>();
    const offTimers = new Set<number>();
    const update = () => setLit(new Set(held.keys()));
    const off = inputBus.subscribe((e) => {
      if (e.type === 'on') {
        const k = mouthKey(e.pitch);
        held.set(k, (held.get(k) ?? 0) + 1);
        update();
      } else if (e.type === 'off') {
        const k = mouthKey(e.pitch);
        // keep a tap visible for a moment
        const id = window.setTimeout(() => {
          offTimers.delete(id);
          const n = (held.get(k) ?? 1) - 1;
          if (n <= 0) held.delete(k);
          else held.set(k, n);
          update();
        }, 140);
        offTimers.add(id);
      }
    });
    return () => {
      off();
      for (const id of offTimers) window.clearTimeout(id);
      setLit(new Set());
    };
  }, [o.keysFromMidi, o.motion]);

  // the eyes follow the pointer (fine pointers only, full motion only)
  useEffect(() => {
    if (!o.followPointer || o.motion !== 'full' || typeof matchMedia !== 'function' || !matchMedia('(pointer: fine)').matches) return;
    let raf = 0;
    let last: PointerEvent | null = null;
    const apply = () => {
      raf = 0;
      const svg = svgRef.current;
      if (!svg || !last) return;
      const r = svg.getBoundingClientRect();
      const dx = last.clientX - (r.left + r.width / 2);
      const dy = last.clientY - (r.top + r.height * 0.36);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 260);
      svg.style.setProperty('--look-x', `${((dx / d) * 2.6 * k).toFixed(2)}px`);
      svg.style.setProperty('--look-y', `${((dy / d) * 2.2 * k).toFixed(2)}px`);
    };
    const move = (e: PointerEvent) => {
      last = e;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      window.removeEventListener('pointermove', move);
      cancelAnimationFrame(raf);
      svgRef.current?.style.removeProperty('--look-x');
      svgRef.current?.style.removeProperty('--look-y');
    };
  }, [o.followPointer, o.motion]);

  return { state, beat, blink, lit, svgRef, controller, handle };
}

export function currentSeason(d = new Date()): 'winter' | null {
  return d.getMonth() === 11 ? 'winter' : null;
}

interface Props extends Omit<LiveMascotOptions, 'motion'> {
  size?: number;
  mood?: 'neutral' | 'happy' | 'sleepy';
  title?: string;
  /** override the setting (gallery) */
  motion?: MascotMotion;
  /** clicking pets the mascot */
  interactive?: boolean;
  /** show speech bubbles; events listed in `quietEvents` stay silent (the page says it already) */
  bubble?: boolean;
  quietEvents?: MascotEvent[];
  season?: 'winter' | null;
  testId?: string;
  controllerRef?: RefObject<MascotController | null>;
}

/** A mascot with a life of its own, for Today, Progress and the gallery. */
export function AnimatedMascot({ stage, size = 140, mood, title, motion: motionOverride, interactive, bubble, quietEvents, season, testId, controllerRef, ...live }: Props) {
  const settingMotion = useMascotMotion();
  const motion = motionOverride ?? settingMotion;
  const m = useLiveMascot({ ...live, stage, motion });
  const t = useT(mascotSpeechMsg);
  const tu = useT(mascotUiMsg);
  useEffect(() => {
    if (!controllerRef) return;
    controllerRef.current = m.controller;
    return () => {
      controllerRef.current = null;
    };
  }, [controllerRef, m.controller]);
  const speech = bubble && motion !== 'off' && m.state.speech && !(m.state.event && quietEvents?.includes(m.state.event)) ? t(m.state.speech as keyof typeof mascotSpeechMsg.de) : null;
  const figure = (
    <Mascot
      stage={stage} size={size} mood={mood} title={title} move={m.state.move} seq={m.state.seq} motion={motion} blink={m.blink} lit={m.lit}
      beatMs={m.beat?.ms} beatDelayMs={m.beat?.delay} season={season === undefined ? currentSeason() : season} testId={testId} svgRef={m.svgRef}
    />
  );
  return (
    <div className="mascot-hero" data-reaction={m.state.event ?? ''}>
      {speech && <div className="mascot-bubble" role="status" key={m.state.seq} data-testid="mascot-bubble">{speech}</div>}
      {interactive && motion !== 'off' ? (
        <button type="button" className="mascot-button" aria-label={tu('pet')} onClick={() => m.handle({ event: 'praise' })} data-testid={testId ? `${testId}-pet` : undefined}>
          {figure}
        </button>
      ) : figure}
    </div>
  );
}
