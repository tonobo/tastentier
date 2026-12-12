import { useEffect, useMemo, useRef, useState } from 'react';
import { scoreAttempt } from '../../shared/engine/attempt';
import type { PlayResult } from '../../shared/engine/play';
import { drillStages, stageStatus } from '../../shared/gating';
import { measureCount, measureLen, totalBeats } from '../../shared/score';
import { generateSightread, sightreadParamsFor, type SightreadParams } from '../../shared/sightread';
import { api } from '../api';
import { noteText } from '../components/bits';
import { Keyboard } from '../components/Keyboard';
import { RangeHint } from '../components/RangeHint';
import { ScoreView, type NoteMark, type ScoreViewHandle } from '../components/ScoreView';
import { scoreMsg, tendencyText } from '../components/ScoreView.i18n';
import { GateCard, LockedStages, useTrainerGate } from '../components/TrainerGate';
import { useCoach } from '../lib/coach';
import { startTimedRun, type TimedRun } from '../lib/timedRun';
import { usePracticeRun, useWakeLock } from '../practiceFocus';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { useMidi } from '../midi/provider';
import { useAnyKeyNext, usePianoActions } from '../pianoNav/registry';
import { mascotDrillResult } from '../mascot/hooks';
import { sightreadMsg, trainerMsg } from './trainers.i18n';
import { HowTo, markHowToSeen, TrainerHead } from './trainerParts';

const newSeed = () => Math.floor(Math.random() * 1e6) + 1;
const HANDS_KEY = { R: 'handsR', L: 'handsL', both: 'handsBoth' } as const;

/** Sight-reading: a new four-bar line every time, one pass with the metronome, then it is gone. */
export function SightreadTrainer() {
  const { state, refresh, refreshPlan, celebrate, toast } = useApp();
  const naming = state.settings.naming;
  const lang = useLang();
  const t = useT(sightreadMsg);
  const tt = useT(trainerMsg);
  const ts = useT(scoreMsg);
  const gate = useTrainerGate('blattspiel');
  const stages = useMemo(() => drillStages('blattspiel'), []);
  const [seed, setSeed] = useState(newSeed);
  const [phase, setPhase] = useState<'idle' | 'countin' | 'running'>('idle');
  const [count, setCount] = useState<string | null>(null);
  const [result, setResult] = useState<PlayResult | null>(null);
  const [marks, setMarks] = useState<Record<number, NoteMark>>({});
  const [startEpoch, setStartEpoch] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const [lines, setLines] = useState(0);
  const runRef = useRef<TimedRun | null>(null);
  const viewRef = useRef<ScoreViewHandle>(null);

  // the "open anyway" override starts with the first stage; everything else follows the completed lessons
  const lessons = useMemo(() => (gate.override && stages[0].requires ? new Set([...gate.completed, stages[0].requires]) : gate.completed), [gate.override, gate.completed, stages]);
  const rhythmLevel = stageStatus('rhythmus', state.stats.rhythmLevel, gate.completed).stage;
  // the learner model (or the teacher) says which notes and rhythm cells deserve more room today
  const bias = useCoach()?.bias.sightread;
  const params: SightreadParams | null = useMemo(() => {
    const base = sightreadParamsFor(lessons, rhythmLevel, seed);
    if (!base || !bias) return base;
    return { ...base, ...(bias.focusNotes.length ? { focusNotes: bias.focusNotes } : {}), ...(bias.focusRhythms.length ? { focusRhythms: bias.focusRhythms } : {}) };
  }, [lessons, rhythmLevel, seed, bias]);
  const score = useMemo(() => (params ? generateSightread(params, lang) : null), [params, lang]);

  useEffect(() => () => runRef.current?.stop(), []);
  usePracticeRun(phase !== 'idle');
  useWakeLock(true);

  const start = () => {
    if (runRef.current || !score || !params || result) return;
    markHowToSeen('blattspiel');
    const bpm = score.tempo;
    const beatMs = 60_000 / bpm;
    const beats = measureLen(score);
    const total = totalBeats(score);
    setPhase('countin');
    const t0 = performance.now();
    const run = startTimedRun({
      intervalMs: beatMs, leadClicks: beats, clicks: total, accentEvery: beats, latencyMs: state.settings.latencyMs, tailMs: beatMs * 1.2,
      onCount: setCount,
      onStart: () => setPhase('running'),
      onFrame: (ms) => viewRef.current?.setCursor(Math.max(0, Math.min(total - 0.01, ms / beatMs))),
      onFinish: (raw, complete) => {
        runRef.current = null;
        setPhase('idle');
        setStartEpoch(null);
        viewRef.current?.setCursor(null);
        if (!complete) return;
        const r = scoreAttempt(score, { hands: 'both', fromMeasure: 0, toMeasure: measureCount(score) - 1, bpm }, raw);
        setResult(r);
        mascotDrillResult(r.totalNotes ? (r.totalNotes - r.counts.verpasst) / r.totalNotes : 0, { clean: r.clean });
        setLines((n) => n + 1);
        const m: Record<number, NoteMark> = {};
        for (const n of r.notes) m[n.idx] = n.judgment === 'verpasst' && n.delta !== undefined ? (n.delta < 0 ? 'frueh' : 'spaet') : n.judgment;
        setMarks(m);
        api
          .postDrill({ clientId: crypto.randomUUID(), kind: 'blattspiel', durationMs: performance.now() - t0, total: r.totalNotes, correct: r.totalNotes - r.counts.verpasst, run: { params, events: raw } })
          .then((o) => {
            celebrate(o.newMilestones);
            setSaved(true);
            void refresh();
            void refreshPlan();
          })
          .catch((e) => toast({ kind: 'error', title: tt('notSaved'), text: e instanceof Error ? e.message : undefined }));
      },
    });
    runRef.current = run;
    setStartEpoch(run.startEpoch);
  };

  // the line is thrown away after one pass: sight-reading only works with music you have not played yet
  const next = () => {
    setSeed(newSeed());
    setResult(null);
    setMarks({});
    setSaved(false);
  };

  // piano navigation. After a result any key goes on to a new line: that only shows the line, it never starts the
  // pass (a line is played once, so it starts only by C or the button).
  const midi = useMidi();
  const afterResult = phase === 'idle' && !!result && !!params;
  const anyKey = afterResult && midi.activeInputs.length > 0 && (state.settings.pianoNav ?? true);
  useAnyKeyNext(afterResult, next);
  usePianoActions({
    main: !params || !score ? undefined : phase !== 'idle' ? null : result ? { label: t('nextLine'), run: next } : { label: tt('start'), run: start },
  });

  const pitches = score?.notes.map((n) => n.pitch) ?? [60];
  const hit = result ? result.totalNotes - result.counts.verpasst : 0;

  return (
    <div
      className="page narrow trainer" data-testid="sightread" data-phase={phase} data-locked={String(!params)} data-start-epoch={startEpoch ?? ''} data-beat-ms={score ? 60_000 / score.tempo : ''}
      data-seed={seed} data-params={params ? JSON.stringify(params) : ''} data-saved={String(saved)} data-lines={lines}
    >
      <TrainerHead title={t('title')} lead={t('lead')} />
      {!params || !score ? <GateCard name={t('gateName')} stage={stages[0]} onOpen={gate.open} /> : (
        <>
          <section className="card score-card">
            {count && <div className="countin" aria-live="assertive">{count}</div>}
            <ScoreView ref={viewRef} score={score} naming={naming} showFingering={false} marks={marks} compact />
            <p className="muted small center" data-testid="sightread-info">{noteText(t('info', { tempo: score.tempo, hands: t(HANDS_KEY[params.hands]) }))}</p>
            {bias?.reason && <p className="small center coach-note" data-testid="coach-bias">{bias.reason}</p>}
          </section>
          <div className="row">
            {phase !== 'idle' ? <button type="button" className="btn big" onClick={() => runRef.current?.stop()}>{tt('cancel')}</button>
              : result ? <><button type="button" className="btn primary big" onClick={next} data-testid="sightread-next">{t('nextLine')}</button>{anyKey && <span className="small muted" data-testid="any-key-next">{tt('anyKeyNextOnly')}</span>}</>
                : <button type="button" className="btn primary big" onClick={start} data-testid="sightread-start">{tt('start')}</button>}
          </div>
          {result && (
            <section className="card result" data-testid="sightread-result" data-clean={String(result.clean)} data-hit={hit} data-total={result.totalNotes} data-wrong={result.wrongNotes}>
              <h2 className={result.clean ? 'good' : ''}>{result.clean ? t('cleanHeading') : t('hitHeading', { hit, total: result.totalNotes })}</h2>
              <div className="chips">
                <span className="chip perfekt">{ts('countPerfect', { n: result.counts.perfekt })}</span>
                <span className="chip gut">{ts('countGood', { n: result.counts.gut })}</span>
                <span className="chip ok">{ts('countOk', { n: result.counts.ok })}</span>
                <span className="chip verpasst">{ts('countMissed', { n: result.counts.verpasst })}</span>
                <span className={`chip ${result.wrongNotes ? 'verpasst' : ''}`}>{ts('countWrongNotes', { n: result.wrongNotes })}</span>
              </div>
              <p className="small">{tendencyText(result, lang)}</p>
              <p className="next-step" data-testid="sightread-next-step">{t(result.clean ? 'nextClean' : 'nextMissed')}</p>
              <p className="muted small">{t('lineGone')}</p>
            </section>
          )}
          <HowTo kind="blattspiel" steps={[t('step1'), t('step2'), t('step3')]} />
          <RangeHint pitches={pitches} what="line" />
          <Keyboard from={Math.min(...pitches) - 2} to={Math.max(...pitches) + 2} naming={naming} />
          <LockedStages stages={gate.locked} />
        </>
      )}
    </div>
  );
}
