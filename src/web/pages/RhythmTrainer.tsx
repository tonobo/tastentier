import { useEffect, useMemo, useRef, useState } from 'react';
import { scoreAttempt } from '../../shared/engine/attempt';
import type { PlayResult } from '../../shared/engine/play';
import { drillStages, gateText, stageStatus } from '../../shared/gating';
import { generateRhythm, RHYTHM_LEVELS, RHYTHM_RUNS_TO_ADVANCE } from '../../shared/rhythm';
import { measureCount, measureLen, totalBeats } from '../../shared/score';
import { api } from '../api';
import { noteText, Segmented } from '../components/bits';
import { ScoreView, type NoteMark, type ScoreViewHandle } from '../components/ScoreView';
import { scoreMsg, tendencyText } from '../components/ScoreView.i18n';
import { Keyboard } from '../components/Keyboard';
import { GateCard, LockedStages, useTrainerGate } from '../components/TrainerGate';
import { startTimedRun, type TimedRun } from '../lib/timedRun';
import { usePracticeRun, useWakeLock } from '../practiceFocus';
import { localized } from '../../shared/curriculum';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { useMidi } from '../midi/provider';
import { useAnyKeyNext, usePianoActions } from '../pianoNav/registry';
import { mascotDrillResult } from '../mascot/hooks';
import { rhythmMsg, trainerMsg } from './trainers.i18n';
import { HowTo, markHowToSeen, TrainerHead } from './trainerParts';

const newSeed = () => Math.floor(Math.random() * 1e6) + 1;

export function RhythmTrainer() {
  const { state, refresh, refreshPlan, celebrate, toast } = useApp();
  const gate = useTrainerGate('rhythmus');
  const lang = useLang();
  const t = useT(rhythmMsg);
  const tt = useT(trainerMsg);
  const ts = useT(scoreMsg);
  const reached = state.stats.rhythmLevel;
  const status = stageStatus('rhythmus', reached, gate.completed, gate.override);
  const unlocked = status.stage;
  const [level, setLevel] = useState(unlocked);
  const [seed, setSeed] = useState(newSeed);
  const [phase, setPhase] = useState<'idle' | 'countin' | 'running'>('idle');
  const [count, setCount] = useState<string | null>(null);
  const [result, setResult] = useState<PlayResult | null>(null);
  const [marks, setMarks] = useState<Record<number, NoteMark>>({});
  const [startEpoch, setStartEpoch] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const [info, setInfo] = useState<{ firstTry: boolean; levelUp: number | null; counted: boolean } | null>(null);
  const runRef = useRef<TimedRun | null>(null);
  const viewRef = useRef<ScoreViewHandle>(null);
  /** how often the current pattern was started: only the first try counts towards the next level */
  const tries = useRef(0);
  const score = useMemo(() => generateRhythm(level, seed, undefined, lang), [level, seed, lang]);
  const def = localized(RHYTHM_LEVELS[level]!, lang);
  const bpm = score.tempo;
  const beatMs = 60_000 / bpm;
  const beats = measureLen(score);
  const total = totalBeats(score);
  const cleanCount = state.stats.rhythmCleanPatterns?.length ?? 0;

  useEffect(() => () => runRef.current?.stop(), []);
  useEffect(() => setLevel((l) => Math.min(l, unlocked)), [unlocked]);
  // a newly opened level is selected right away
  const prevUnlocked = useRef(unlocked);
  useEffect(() => {
    if (unlocked > prevUnlocked.current) setLevel(unlocked);
    prevUnlocked.current = unlocked;
  }, [unlocked]);

  const start = () => {
    if (runRef.current) return;
    markHowToSeen('rhythmus');
    setResult(null);
    setMarks({});
    setInfo(null);
    setSaved(false);
    setPhase('countin');
    const firstTry = tries.current === 0;
    tries.current++;
    const t0 = performance.now();
    const playedLevel = level;
    const playedSeed = seed;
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
        if (!complete) {
          tries.current = Math.max(0, tries.current - 1);
          return;
        }
        const r = scoreAttempt(score, { hands: 'both', fromMeasure: 0, toMeasure: measureCount(score) - 1, bpm }, raw, { ignorePitch: true });
        setResult(r);
        mascotDrillResult(r.goodShare, { clean: r.clean });
        const m: Record<number, NoteMark> = {};
        for (const n of r.notes) m[n.idx] = n.judgment === 'verpasst' && n.delta !== undefined ? (n.delta < 0 ? 'frueh' : 'spaet') : n.judgment;
        setMarks(m);
        api
          .postDrill({ clientId: crypto.randomUUID(), kind: 'rhythmus', durationMs: performance.now() - t0, total: 1, correct: r.clean ? 1 : 0, run: { level: playedLevel, seed: playedSeed, firstTry, events: raw } })
          .then((o) => {
            celebrate(o.newMilestones);
            setInfo({ firstTry, levelUp: o.rhythmLevelUp ? o.rhythmLevel : null, counted: o.rhythmLevelUp || o.rhythmCleanAtLevel > cleanCount });
            if (o.rhythmLevelUp) {
              mascotDrillResult(1, { levelUp: true });
              const next = localized(RHYTHM_LEVELS[o.rhythmLevel]!, lang);
              toast({ kind: 'success', title: t('levelDoneToast', { n: o.rhythmLevel + 1, title: next.title }), text: next.news });
            }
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

  usePracticeRun(phase !== 'idle');
  useWakeLock(true);

  const next = () => {
    tries.current = 0;
    setSeed(newSeed());
    setResult(null);
    setMarks({});
    setInfo(null);
    setSaved(false);
  };

  // piano navigation. After a result any key goes on to the next pattern: that only shows a new pattern, it never
  // starts a try (the first try of a pattern is the one that counts, so a run starts only by C or the button).
  const midi = useMidi();
  const afterResult = phase === 'idle' && !!result && !status.locked;
  const anyKey = afterResult && midi.activeInputs.length > 0 && (state.settings.pianoNav ?? true);
  useAnyKeyNext(afterResult, next);
  usePianoActions({
    main: status.locked ? undefined : phase !== 'idle' ? null : result ? { label: t('nextPattern'), run: next } : { label: tt('start'), run: start },
    keyD: !status.locked && phase === 'idle' && result ? { label: t('sameAgain'), run: start } : null,
  });

  const stages = drillStages('rhythmus');
  const atTop = level === reached;
  const upLevel = info?.levelUp != null ? localized(RHYTHM_LEVELS[info.levelUp]!, lang) : null;
  const upStatus = info?.levelUp != null ? stageStatus('rhythmus', info.levelUp, gate.completed, gate.override) : null;

  return (
    <div
      className="page narrow trainer" data-testid="rhythm" data-phase={phase} data-start-epoch={startEpoch ?? ''} data-beat-ms={beatMs} data-seed={seed} data-level={level}
      data-locked={String(status.locked)} data-clean-count={cleanCount} data-reached={reached} data-saved={String(saved)}
    >
      <TrainerHead title={t('title')} lead={t('lead')} />
      {status.locked ? <GateCard name={t('gateName')} stage={stages[0]} onOpen={gate.open} /> : (
        <>
          {/* earlier stages stay selectable for review; the locked ones are only counted, not listed */}
          {unlocked > 0 && (
            <div className="row">
              <Segmented
                label={t('levelAria')} value={String(level)} onChange={(v) => { setLevel(Number(v)); next(); }} testId="rhythm-levels"
                options={RHYTHM_LEVELS.slice(0, unlocked + 1).map((_, i) => ({ value: String(i), label: tt('stageN', { n: i + 1 }), disabled: phase !== 'idle' }))}
              />
            </div>
          )}
          <div className="stage-box" data-testid="rhythm-stage">
            <span className="label">
              {tt('stageOf', { n: level + 1, total: RHYTHM_LEVELS.length })}
              {atTop && level < RHYTHM_LEVELS.length - 1 && (
                <>
                  {' '}· <span data-testid="rhythm-counter">{cleanCount}/{RHYTHM_RUNS_TO_ADVANCE}</span> {t('cleanFirstTry')}
                  <span className="run-dots" aria-hidden="true">{Array.from({ length: RHYTHM_RUNS_TO_ADVANCE }, (_, k) => <i key={k} className={k < cleanCount ? 'on' : ''} />)}</span>
                </>
              )}
            </span>
            <strong>{def.title}</strong>
            <span className="muted">{def.news}</span>
          </div>
          {status.waiting && <LockedStages stages={[status.waiting]} onOpen={gate.open} />}
          <section className="card score-card">
            {count && <div className="countin" aria-live="assertive">{count}</div>}
            <ScoreView ref={viewRef} score={score} showFingering={false} marks={marks} compact />
            <p className="muted small center" data-testid="rhythm-count-hint">{noteText(t('countHint', { bpm, count: def.count }))}</p>
          </section>
          <div className="row">
            {phase === 'idle' ? (
              <>
                {result
                  ? <button type="button" className="btn primary big" onClick={next} data-testid="rhythm-next">{t('nextPattern')}</button>
                  : <button type="button" className="btn primary big" onClick={start} data-testid="rhythm-start">{tt('start')}</button>}
                {result ? <button type="button" className="btn" onClick={start} data-testid="rhythm-again">{t('sameAgain')}</button> : <button type="button" className="btn" onClick={next}>{t('otherPattern')}</button>}
                {anyKey && <span className="small muted" data-testid="any-key-next">{tt('anyKeyNextOnly')}</span>}
              </>
            ) : (
              <button type="button" className="btn big" onClick={() => runRef.current?.stop()}>{tt('cancel')}</button>
            )}
          </div>
          {result && (
            <section className="card result" data-testid="rhythm-result" data-clean={String(result.clean)} data-first-try={String(info?.firstTry ?? '')} data-counted={String(info?.counted ?? '')}>
              <h2 className={result.clean ? 'good' : ''}>{t(result.clean ? 'cleanInTime' : 'notCleanYet')}</h2>
              <div className="chips">
                <span className="chip perfekt">{ts('countPerfect', { n: result.counts.perfekt })}</span>
                <span className="chip gut">{ts('countGood', { n: result.counts.gut })}</span>
                <span className="chip ok">{ts('countOk', { n: result.counts.ok })}</span>
                <span className="chip verpasst">{ts('countMissed', { n: result.counts.verpasst })}</span>
                <span className={`chip ${result.wrongNotes ? 'verpasst' : ''}`}>{t('nExtra', { n: result.wrongNotes })}</span>
              </div>
              <p className="small" data-testid="rhythm-tendency">{tendencyText(result, lang)}</p>
              {!upLevel && <p className="next-step" data-testid="rhythm-next-step">{t(result.clean ? 'nextClean' : 'nextAgain')}</p>}
              {info && result.clean && !info.firstTry && <p className="small">{t('onlyFirstTry')}</p>}
              {info && result.clean && info.firstTry && !info.counted && !upLevel && atTop && <p className="small">{t('alreadyCounted')}</p>}
              {upLevel && upStatus && (
                <p className="next-step" data-testid="rhythm-level-up">
                  {upStatus.waiting
                    ? t('levelDoneWaiting', { n: info!.levelUp!, title: upLevel.title, gate: gateText(upStatus.waiting, lang) })
                    : t('levelUnlocked', { n: info!.levelUp! + 1, title: upLevel.title, news: upLevel.news })}
                </p>
              )}
            </section>
          )}
          <HowTo kind="rhythmus" answer="tap" steps={[t('step1'), t('step2'), t('step3')]} note={t('stageNext')} />
          <Keyboard from={55} to={79} />
        </>
      )}
    </div>
  );
}
