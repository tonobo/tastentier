// The 3D hands as a React component: owns the canvas, the three.js scene (scene.ts) and the frame loop, and feeds
// the motion (motion.ts) with what happens on the practice page – the learner's progress in learn mode, the transport
// of "Show me". Loaded lazily by Hands3DPanel.tsx; this file and scene.ts are the only ones that import three.js.
//
// The loop draws only while something moves and the picture can be seen: it stops when hands and camera have come to
// rest, when the tab is hidden and when the panel is scrolled out of view, and starts again with the next change.

import { useEffect, useRef } from 'react';
import type { HandTone } from '../../shared/handTones';
import type { Hand } from '../../shared/score';
import { frameAt, type HandsContext } from '../lib/handViews';
import type { TransportState } from '../lib/handsTransport';
import { bus } from '../midi/bus';
import { buildTimeline, focusOf, LiveHands, passageFocus, sampleTimeline, type Focus, type Timeline } from './motion';
import { HandScene } from './scene';

export interface Hands3DProps {
  ctx: HandsContext;
  /** learn mode: the event the learner is at, and whether a run is on */
  learn: { index: number; running: boolean };
  /** "Show me": the transport's state (null: no demonstration) */
  sim: TransportState | null;
  /** seconds per beat at the demonstration's speed */
  beatSeconds: number;
  /**
   * "Listen" plays the passage at a tempo: the hands play along. `startPerf`: performance.now() of the beat
   * `origin`, `beatMs`: length of a beat. null: nothing is played.
   */
  play: { startPerf: number; beatMs: number; origin: number } | null;
  tone: HandTone;
  /** label of the middle C marker ("c¹" / "C4") */
  middleC: string;
  /** WebGL failed after all: the page falls back to the 2D hands */
  onFail: () => void;
}

const REDUCED = '(prefers-reduced-motion: reduce)';
const nowSeconds = () => performance.now() / 1000;

/** the scene, the motion and the frame loop of one mounted panel */
class Engine {
  private live: LiveHands;
  /** the passage at a tempo while "Listen" plays (times are performance seconds) */
  private timeline: Timeline | null = null;
  private ctx: HandsContext;
  private raf = 0;
  private last = 0;
  private snap = true;
  private seen = true;
  private reduced: boolean;
  private still: Focus;
  private ratio = Math.min(2, window.devicePixelRatio || 1);
  private slow = 0;
  private drawn = 0;
  /** keys the learner holds: pitch → [value, target] */
  private held = new Map<number, [number, number]>();
  private marks = new Map<number, number>();
  private attrs = new Map<string, string>();
  private observers: (() => void)[] = [];

  constructor(private scene: HandScene, private host: HTMLElement, private canvas: HTMLCanvasElement, ctx: HandsContext) {
    this.ctx = ctx;
    this.live = new LiveHands(ctx);
    this.still = passageFocus(ctx);
    const mq = window.matchMedia?.(REDUCED);
    this.reduced = !!mq?.matches;
    const onReduced = () => {
      this.reduced = !!mq?.matches;
      this.snap = true;
      this.invalidate();
    };
    mq?.addEventListener?.('change', onReduced);
    this.observers.push(() => mq?.removeEventListener?.('change', onReduced));

    const resize = () => {
      const w = Math.max(1, Math.round(host.clientWidth));
      const h = Math.max(1, Math.round(host.clientHeight));
      this.scene.setSize(w, h, this.ratio);
      this.snap = true;
      this.invalidate();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    this.observers.push(() => ro.disconnect());
    resize();

    // off screen or in a hidden tab: nothing is drawn
    const io = new IntersectionObserver((entries) => {
      this.seen = entries.some((e) => e.isIntersecting);
      this.set('data-seen', String(this.seen));
      if (this.seen) this.invalidate();
    });
    io.observe(host);
    this.observers.push(() => io.disconnect());
    const onVisible = () => {
      if (!document.hidden) this.invalidate();
    };
    document.addEventListener('visibilitychange', onVisible);
    this.observers.push(() => document.removeEventListener('visibilitychange', onVisible));

    // the keys the learner plays go down in the picture as well
    this.observers.push(bus.subscribe((e) => {
      if (e.type === 'cc') return;
      const cur = this.held.get(e.pitch);
      this.held.set(e.pitch, [cur ? cur[0] : 0, e.type === 'on' ? 1 : 0]);
      this.invalidate();
    }));
  }

  /** DOM writes only when the value changes */
  private set(name: string, value: string): void {
    if (this.attrs.get(name) === value) return;
    this.attrs.set(name, value);
    this.host.setAttribute(name, value);
  }

  setContext(ctx: HandsContext): void {
    if (ctx === this.ctx) return;
    this.ctx = ctx;
    this.live = new LiveHands(ctx);
    this.timeline = null;
    this.still = passageFocus(ctx);
    this.snap = true;
    this.invalidate();
  }

  /** "Listen" started or ended: the hands play the passage at its tempo, then return to the start position */
  setPlay(play: Hands3DProps['play']): void {
    if (play) {
      this.timeline = buildTimeline(this.ctx, 60_000 / play.beatMs, { lead: play.startPerf / 1000, originBeat: play.origin, tail: 0.4 });
      this.marks.clear();
    } else if (this.timeline) {
      this.live = new LiveHands(this.ctx);
      this.live.resumeFrom(this.timeline, nowSeconds());
      this.timeline = null;
    } else return;
    this.set('data-play', String(!!this.timeline));
    this.set('data-moving', 'true');
    this.invalidate();
  }

  /** what the page shows now: the demonstration if there is one, otherwise learn mode */
  follow(learn: { index: number; running: boolean }, sim: TransportState | null, beatSeconds: number): void {
    if (this.timeline) return;
    const now = nowSeconds();
    if (sim) this.live.sim(now, sim, beatSeconds);
    else this.live.learn(now, learn.index, learn.running);
    // the keys that come next are pointed out (not while the demonstration holds them down)
    this.marks.clear();
    const index = sim ? sim.index : learn.running ? learn.index : 0;
    if (!sim || sim.phase !== 'press') {
      for (const h of this.live.hands) {
        const f = frameAt(this.ctx, index, h);
        if (f?.playing) for (const p of f.plays) this.marks.set(p.pitch, 1);
      }
    }
    for (const s of this.live.state()) {
      this.set(`data-keys-${s.hand}`, s.keys.join(','));
      this.set(`data-cue-${s.hand}`, s.cue.join(','));
      this.set(`data-crossing-${s.hand}`, s.crossing ?? '');
    }
    this.set('data-hands', this.live.hands.join(','));
    // (for tests: "moving" from the change on, not only from the next frame)
    this.set('data-moving', 'true');
    this.invalidate();
  }

  setTone(tone: HandTone): void {
    this.scene.setTone(tone);
    this.invalidate();
  }

  invalidate(): void {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (): void => {
    this.raf = 0;
    if (!this.seen || document.hidden) {
      this.last = 0;
      this.set('data-moving', 'false');
      return;
    }
    const now = nowSeconds();
    const dt = this.last ? Math.min(0.1, now - this.last) : 1 / 60;
    this.last = now;
    const f = this.timeline ? sampleTimeline(this.timeline, this.ctx, now) : this.live.sample(now);
    if (this.timeline) {
      for (const h of f.hands) {
        this.set(`data-keys-${h.hand}`, h.keys.join(','));
        this.set(`data-cue-${h.hand}`, h.cue.join(','));
        this.set(`data-crossing-${h.hand}`, h.crossing ?? '');
      }
    }

    let keysMoving = false;
    const keys = new Map<number, number>();
    for (const [pitch, v] of this.held) {
      const step = dt / 0.06;
      v[0] = v[1] > v[0] ? Math.min(v[1], v[0] + step) : Math.max(v[1], v[0] - step);
      if (v[0] !== v[1]) keysMoving = true;
      if (v[0] > 0) keys.set(pitch, v[0]);
      else if (v[1] === 0) this.held.delete(pitch);
    }

    // reduced motion: the camera stands still and shows the whole passage; the hands still move
    const focus = this.reduced ? this.still : focusOf(f.hands);
    const camMoving = this.scene.render({ hands: f.hands, keys, marks: this.marks, focus }, this.snap || this.reduced ? undefined : dt);
    this.snap = false;
    this.drawn++;
    const moving = f.moving || camMoving || keysMoving;

    // a slow GPU (a notebook's on a HiDPI screen): if frames take too long, draw at a lower pixel ratio from then on
    if (this.ratio > 1 && moving && this.drawn > 30) {
      this.slow = dt > 0.024 ? this.slow + 1 : Math.max(0, this.slow - 1);
      if (this.slow > 45) {
        this.ratio = 1;
        this.scene.setSize(Math.max(1, this.host.clientWidth), Math.max(1, this.host.clientHeight), 1);
      }
    }

    for (const h of f.hands) this.set(`data-active-${h.hand}`, h.active.join(','));
    this.set('data-moving', String(moving));
    this.set('data-ready', 'true');
    if (moving) this.invalidate();
    else {
      // at rest: where the hands are (for tests) – and no further frame until something changes
      this.last = 0;
      const d = this.scene.debug();
      for (const h of f.hands) {
        this.set(`data-anchor-${h.hand}`, h.anchor.toFixed(2));
        this.set(`data-tips-${h.hand}`, h.tips.map((p) => p.x.toFixed(2)).join(','));
      }
      this.set('data-reach-error', d.reachError.toFixed(3));
      this.set('data-camera', d.camera.map((v) => v.toFixed(2)).join(','));
      this.set('data-frames', String(d.frames));
      this.set('data-pixel-ratio', String(this.ratio));
    }
  };

  dispose(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const off of this.observers) off();
    this.observers = [];
    this.scene.dispose();
  }
}

export default function Hands3D({ ctx, learn, sim, beatSeconds, play, tone, middleC, onFail }: Hands3DProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const first = useRef({ ctx, tone, onFail });
  first.current = { ctx, tone, onFail };

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = canvasRef.current!;
    let scene: HandScene;
    try {
      scene = new HandScene(canvas, { tone: first.current.tone, middleC });
    } catch {
      first.current.onFail();
      return;
    }
    const eng = new Engine(scene, host, canvas, first.current.ctx);
    engine.current = eng;
    // a lost context (the GPU process restarted, too many contexts): back to the 2D hands
    const lost = () => first.current.onFail();
    canvas.addEventListener('webglcontextlost', lost);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      engine.current = null;
      eng.dispose();
    };
  }, [middleC]);

  useEffect(() => {
    engine.current?.setTone(tone);
  }, [tone]);

  useEffect(() => {
    const eng = engine.current;
    if (!eng) return;
    eng.setContext(ctx);
    eng.setPlay(play);
    eng.follow(learn, sim, beatSeconds);
  }, [ctx, learn.index, learn.running, sim, beatSeconds, play, middleC]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={hostRef} className="hands3d-stage" data-testid="hands3d-stage" data-hands={hostHands(ctx)}>
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  );
}

const hostHands = (ctx: HandsContext): string => (ctx.hands as Hand[]).join(',');
