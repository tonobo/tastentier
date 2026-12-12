// Echo ("Vor- und Nachspielen") on the practice page: the chunk length switch, the turn bar in the dock (whose turn
// it is, which chunk, how the last turn went) and the result card. The run itself is echoRun.ts.

import { useState } from 'react';
import { ECHO_CHUNK_BARS, type EchoChunk, type EchoChunkBars } from '../../shared/engine/echo';
import { Segmented } from '../components/bits';
import { scoreMsg } from '../components/ScoreView.i18n';
import { useT } from '../i18n';
import { echoMsg } from './Echo.i18n';
import type { EchoSummary, EchoTurnResult, EchoView } from './echoRun';

const CHUNK_KEY = 'tastentier.ueben.echo-takte';

/** The chunk length the learner chose last (kept on this device). */
export function useEchoChunkBars(): [EchoChunkBars, (n: EchoChunkBars) => void] {
  const [n, setN] = useState<EchoChunkBars>(() => {
    try {
      return window.localStorage.getItem(CHUNK_KEY) === '2' ? 2 : 1;
    } catch {
      return 1;
    }
  });
  const set = (v: EchoChunkBars) => {
    setN(v);
    try {
      window.localStorage.setItem(CHUNK_KEY, String(v));
    } catch {
      /* private mode: not remembered */
    }
  };
  return [n, set];
}

export function EchoChunkControl({ value, onChange, disabled }: { value: EchoChunkBars; onChange: (n: EchoChunkBars) => void; disabled: boolean }) {
  const t = useT(echoMsg);
  return (
    <div className="control echo-chunk" title={t('chunkLabel')}>
      <span className="label">{t('chunkLabel')}</span>
      <Segmented
        label={t('chunkLabel')} testId="echo-chunk" value={String(value) as `${EchoChunkBars}`}
        onChange={(v) => !disabled && onChange(Number(v) as EchoChunkBars)}
        options={ECHO_CHUNK_BARS.map((n) => ({ value: String(n) as `${EchoChunkBars}`, label: t('chunkBarsShort', { n }), disabled }))}
      />
    </div>
  );
}

/**
 * The line above the hands while an echo run is on: whose turn it is (colour and word), which chunk, which try, and
 * how the learner's last turn went. Carries the class of the hands bar, so it docks like it on every screen size.
 */
export function EchoBar({ view, last, chunkLabel }: { view: EchoView; last: EchoTurnResult | null; chunkLabel: (c: EchoChunk) => string }) {
  const t = useT(echoMsg);
  const word = view.turn === 'app' ? t('turnListen') : view.turn === 'user' ? t('turnYou') : view.turn === 'cue' ? t('turnCue') : t('turnCountin');
  const hint = view.turn === 'app' ? t('turnListenHint') : view.turn === 'user' ? t('turnYouHint') : view.turn === 'cue' ? t('turnCueHint') : '';
  const verdict = last && (last.final
    ? t(last.right ? 'verdictFinalRight' : 'verdictFinalWrong')
    : t(last.verdict === 'right' ? 'verdictRight' : last.verdict === 'repeat' ? 'verdictRepeat' : 'verdictGiveUp'));
  return (
    <div className={`hands-bar echo-bar turn-${view.turn}`} data-testid="echo-bar" data-turn={view.turn} role="status" aria-live="polite">
      <span className="echo-turn" data-testid="echo-turn">{word}</span>
      <span className="echo-where">
        {view.final ? t('finalPass') : `${t('chunkOf', { i: view.chunkNo, n: view.chunks })} · ${chunkLabel(view.chunk)}`}
        {!view.final && view.attempt > 1 && <> · {t('attempt', { i: view.attempt })}</>}
      </span>
      {verdict && view.turn !== 'countin' && (
        <span className={`echo-verdict ${last!.right ? 'good' : last!.verdict === 'repeat' ? 'again' : 'bad'}`} data-testid="echo-verdict" data-verdict={last!.verdict}>{verdict}</span>
      )}
      {hint && <span className="echo-hint">{hint}</span>}
    </div>
  );
}

export interface EchoResultState {
  summary: EchoSummary;
  saved: boolean;
}

/** After the run: how the whole passage went, which chunks needed repeats, and what to do next. */
export function EchoResultCard({ state, chunkLabel, onAgain, onPractise, resultRef }: {
  state: EchoResultState;
  chunkLabel: (c: { from: number; to: number }) => string;
  onAgain: () => void;
  onPractise: (c: { from: number; to: number }) => void;
  resultRef?: React.Ref<HTMLElement>;
}) {
  const t = useT(echoMsg);
  const ts = useT(scoreMsg);
  const { summary, saved } = state;
  const played = summary.chunks.filter((c) => c.tries > 0);
  const repeated = played.filter((c) => c.tries > 1 || !c.right);
  const fin = summary.final;
  return (
    <section
      ref={resultRef} className="card result echo-result" data-testid="echo-result" data-completed={String(summary.completed)} data-saved={String(saved)}
      data-final-right={fin ? String(fin.right) : ''} data-repeated={repeated.length} data-chunks={played.map((c) => `${c.from}-${c.to}:${c.tries}:${c.right ? 1 : 0}`).join(' ')}
    >
      <h2 className={summary.completed && fin?.right !== false && !repeated.some((c) => !c.right) ? 'good' : ''}>{t(summary.completed ? 'resultDone' : 'resultStopped')}</h2>
      {fin ? (
        <>
          <p className="next-step">{fin.right ? t('finalRight') : t('finalNotYet', { missed: fin.play.counts.verpasst, wrong: fin.play.wrongNotes })}</p>
          <div className="chips">
            <span className="chip perfekt">{ts('countPerfect', { n: fin.play.counts.perfekt })}</span>
            <span className="chip gut">{ts('countGood', { n: fin.play.counts.gut })}</span>
            <span className="chip ok">{ts('countOk', { n: fin.play.counts.ok })}</span>
            <span className="chip verpasst">{ts('countMissed', { n: fin.play.counts.verpasst })}</span>
            <span className={`chip ${fin.play.wrongNotes ? 'verpasst' : ''}`}>{ts('countWrongNotes', { n: fin.play.wrongNotes })}</span>
          </div>
        </>
      ) : summary.chunks.length > 1 && <p className="next-step">{t('finalNotReached')}</p>}
      {played.length > 0 && (repeated.length === 0 ? <p className="small">{t('allFirstTry')}</p> : (
        <>
          <p className="small">{t('needRepeats')}</p>
          <ul className="echo-chunks" data-testid="echo-chunks">
            {repeated.map((c) => (
              <li key={c.index} data-right={String(c.right)} data-tries={c.tries}>
                {c.right ? t('chunkTries', { n: c.tries, bars: chunkLabel(c) }) : t('chunkNotYet', { n: c.tries, bars: chunkLabel(c) })}
              </li>
            ))}
          </ul>
        </>
      ))}
      <div className="result-actions" data-testid="result-actions">
        <button type="button" className="btn primary" onClick={onAgain} data-testid="echo-again" data-primary="true">{t('again')}</button>
        {repeated.slice(0, 3).map((c) => (
          <button key={c.index} type="button" className="btn" onClick={() => onPractise(c)} data-testid="echo-practise">{t('practiseOnly', { bars: chunkLabel(c) })}</button>
        ))}
      </div>
      <p className="small muted">{t('countsNote')}{saved ? ` · ${t('saved')}` : ''}</p>
    </section>
  );
}
