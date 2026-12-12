// The hands on the practice page: which hand view the keyboard draws in learn mode and in the simulation, the line
// above the keys (what to do now / how the hand moves next, the "Hands" switch and "Show me"), the start position
// card and the simulation itself. The derivation is shared/engine/handPositions.ts, the transport lib/handsTransport.ts.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isHintedMove, startPosition } from '../../shared/engine/handPositions';
import type { NoteNaming } from '../../shared/music';
import type { Score } from '../../shared/score';
import { out, resumeAudio } from '../audio/output';
import type { HandView } from '../components/Hands';
import { handsMsg } from '../components/Hands.i18n';
import { KeyboardFigureView } from '../components/LessonText';
import { useT } from '../i18n';
import { startLines } from '../lib/handText';
import { frameAt, simSteps, startFigure, startViews, viewsAt, type HandsContext } from '../lib/handViews';
export { handsContext, lineAt, simViews } from '../lib/handViews';
import { HandsTransport, SIM_SPEEDS, useTransport, type TransportState } from '../lib/handsTransport';
import { bus } from '../midi/bus';
import './practiceHands.css';

/** How long the ghost of the next position stands before the hand glides there (learn mode), ms. */
export const LEARN_GLIDE_DELAY_MS = 900;

// ------------------------------------------------------------------ learn mode

/** In learn mode: the ghost stands a moment, then the hand glides into the new position. */
export function useLearnHands(ctx: HandsContext | null, index: number, running: boolean): HandView[] {
  const [moved, setMoved] = useState(true);
  const hinted = !!ctx && running && index > 0 && ctx.hands.some((h) => {
    const f = frameAt(ctx, index, h);
    return !!f?.playing && isHintedMove(f.move.kind);
  });
  useEffect(() => {
    if (!hinted) return;
    setMoved(false);
    const id = window.setTimeout(() => setMoved(true), LEARN_GLIDE_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [hinted, index]);
  return useMemo(() => {
    if (!ctx) return [];
    if (!running) return startViews(ctx);
    return viewsAt(ctx, index, hinted && !moved ? 'before' : 'moved');
  }, [ctx, running, index, hinted, moved]);
}

// ------------------------------------------------------------------ simulation

export interface HandsSim {
  transport: HandsTransport | null;
  state: TransportState | null;
  start: () => void;
  stop: () => void;
}

/**
 * The simulation: a transport over the grips of the selection, sound through the normal output (never into the
 * input bus, so nothing is recorded). It ends by itself as soon as the learner plays a key.
 */
export function useHandsSim(ctx: HandsContext | null, tempo: number, onStep: (start: number | null) => void, onEnd: () => void): HandsSim {
  const [transport, setTransport] = useState<HandsTransport | null>(null);
  const state = useTransport(transport);
  const speedRef = useRef(60);
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  const stop = useCallback(() => {
    setTransport((tr) => {
      if (tr) {
        speedRef.current = tr.getState().speed;
        tr.dispose();
        out.allOff();
      }
      return null;
    });
  }, []);
  const start = useCallback(() => {
    if (!ctx || !ctx.events.length) return;
    resumeAudio();
    const tr = new HandsTransport(simSteps(ctx), tempo, { noteOn: (p, v) => out.noteOn(p, v), noteOff: (p) => out.noteOff(p) }, speedRef.current);
    setTransport(tr);
    tr.play();
  }, [ctx, tempo]);
  // the learner plays: the demonstration steps aside (keys the demo itself sounds are not the learner's)
  useEffect(() => {
    if (!transport) return;
    return bus.subscribe((e) => {
      if (e.type !== 'on' || transport.getState().sounding.includes(e.pitch)) return;
      stop();
      endRef.current();
    });
  }, [transport, stop]);
  useEffect(() => () => transport?.dispose(), [transport]);
  const startBeat = state && state.phase !== 'ready' && ctx ? ctx.events[state.index]?.start ?? null : null;
  useEffect(() => {
    if (transport) onStep(startBeat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startBeat, transport]);
  return { transport, state, start, stop };
}

// ------------------------------------------------------------------ the line above the keys

export function HandsBar({
  enabled, onToggle, line, canSimulate, onSimulate, sim, onSimClose, onStartCard, startCardOpen,
}: {
  enabled: boolean;
  onToggle: () => void;
  line: { text: string; move: string } | null;
  canSimulate: boolean;
  onSimulate: () => void;
  sim: HandsSim;
  onSimClose: () => void;
  onStartCard?: () => void;
  startCardOpen?: boolean;
}) {
  const t = useT(handsMsg);
  const s = sim.state;
  return (
    <div className={`hands-bar${s ? ' sim' : ''}`} data-testid="hands-bar" data-enabled={String(enabled)}>
      <button type="button" className={`btn tiny hands-toggle${enabled ? ' on' : ''}`} aria-pressed={enabled} onClick={onToggle} title={t('toggleTitle')} data-testid="hands-toggle">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12m0-7.5v-1a1.5 1.5 0 0 1 3 0V12m0-6.5a1.5 1.5 0 0 1 3 0V13m-9-1.5-1.3-1.6a1.6 1.6 0 0 0-2.5 2L8 18c1.2 1.8 2.8 3 5 3h1c3.3 0 5-2.4 5-5.5V8.5a1.5 1.5 0 0 0-3 0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span>{t('toggle')}</span>
      </button>
      {s ? (
        <div className="hands-transport" role="group" aria-label={t('simulate')} title={t('simHint')} data-testid="sim" data-index={s.index} data-phase={s.phase} data-playing={String(s.playing)} data-speed={s.speed} data-ended={String(s.ended)}>
          <button type="button" className="btn tiny" onClick={() => sim.transport?.step(-1)} aria-label={t('simPrev')} title={t('simPrev')} data-testid="sim-prev">◀</button>
          <button type="button" className="btn tiny primary sim-play" onClick={() => sim.transport?.toggle()} data-testid="sim-play">{t(s.playing ? 'simPause' : 'simPlay')}</button>
          <button type="button" className="btn tiny" onClick={() => sim.transport?.step(1)} aria-label={t('simNext')} title={t('simNext')} data-testid="sim-next">▶</button>
          <span className="sim-count" aria-live="polite">{t('simStep', { i: Math.min(s.total, s.index + 1), n: s.total })}</span>
          <span className="segmented sim-speed" role="group" aria-label={t('simSpeed')} data-testid="sim-speed">
            {SIM_SPEEDS.map((v) => (
              <button key={v} type="button" className={v === s.speed ? 'active' : ''} aria-pressed={v === s.speed} onClick={() => sim.transport?.setSpeed(v)} data-value={v}>{v}%</button>
            ))}
          </span>
          <button type="button" className="btn tiny quiet" onClick={onSimClose} data-testid="sim-close">{t('simClose')}</button>
        </div>
      ) : (
        <>
          {enabled && line && <p className="hands-line" data-testid="hands-line" data-move={line.move} aria-live="polite">{line.text}</p>}
          {enabled && onStartCard && !startCardOpen && <button type="button" className="btn tiny quiet" onClick={onStartCard} title={t('startShowTitle')} data-testid="start-card-open">{t('startShow')}</button>}
          {canSimulate && <button type="button" className="btn tiny" onClick={onSimulate} title={t('simulateTitle')} data-testid="simulate">▶ {t('simulate')}</button>}
        </>
      )}
      {s && enabled && line && <p className="hands-line sim-line" data-testid="hands-line" data-move={line.move} aria-live="polite">{line.text}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ start position

/**
 * Where the hands go before a run. `figure`: with the lesson keyboard figure – left out where the page shows the
 * hands at the same time anyway (wide screens: the 3D panel or the hands on the on-screen keyboard).
 */
export function StartPositionCard({ ctx, score, naming, onClose, figure = true }: { ctx: HandsContext; score: Score; naming: NoteNaming; onClose: () => void; figure?: boolean }) {
  const t = useT(handsMsg);
  const fig = useMemo(() => (figure ? startFigure(ctx) : null), [ctx, figure]);
  return (
    <section className="card start-position" data-testid="start-position" data-figure={String(!!fig)} aria-labelledby="start-position-title">
      <div className="start-position-head">
        <h2 id="start-position-title">{t('startTitle')}</h2>
        <button type="button" className="btn tiny" onClick={onClose} data-testid="start-position-close">{t('startGot')}</button>
      </div>
      <ul className="start-position-hands">
        {ctx.hands.map((h) => {
          const f = startPosition(ctx.plan, h, ctx.fromBeat);
          if (!f) return null;
          const lines = startLines(t, h, f, naming, score.keySig);
          return (
            <li key={h} className={`hand-${h}`} data-testid={`start-${h}`}>
              <span className="sw" aria-hidden="true" />
              <span>
                <strong>{lines.head}</strong>
                {ctx.hands.length > 1 && !frameAt(ctx, 0, h)?.playing && <span className="muted"> ({t('startLater')})</span>}
                <span className="muted small"> {lines.frame} {lines.landmark}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {fig && <KeyboardFigureView fig={fig} naming={naming} />}
    </section>
  );
}
