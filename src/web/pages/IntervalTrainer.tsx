import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { drillStages } from '../../shared/gating';
import { chordPool, intervalSizes, makeIntervalQuestion, type IntervalMode, type IntervalQuestion } from '../../shared/intervals';
import { chordSymbolName, genericIntervalName } from '../../shared/music';
import type { Score, ScoreNote } from '../../shared/score';
import { api, type DrillInput } from '../api';
import { Segmented } from '../components/bits';
import { Keyboard, type KeyHint } from '../components/Keyboard';
import { RangeHint } from '../components/RangeHint';
import { ScoreView } from '../components/ScoreView';
import { GateCard, LockedStages, useTrainerGate } from '../components/TrainerGate';
import { useCoach } from '../lib/coach';
import { useWakeLock } from '../practiceFocus';
import { bus } from '../midi/bus';
import { useMidi } from '../midi/provider';
import { useAnyKeyNext, usePianoActions } from '../pianoNav/registry';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { mascotDrillResult } from '../mascot/hooks';
import { intervalMsg, trainerMsg } from './trainers.i18n';
import { HowTo, markHowToSeen, RoundProgress, TrainerHead } from './trainerParts';

/** Interval sizes with a reading hint (how the two notes sit on lines and spaces). */
const INTERVAL_HINT = { 2: 'hint2', 3: 'hint3', 4: 'hint4', 5: 'hint5', 6: 'hint6', 8: 'hint8' } as const;
const ROUND = 10;

type Item = NonNullable<DrillInput['items']>[number];

function questionScore(q: IntervalQuestion, title: string): Score {
  const hand = q.clef === 'treble' ? 'R' : 'L';
  const notes: ScoreNote[] = q.melodic ? q.pitches.map((p, i) => ({ pitch: p, start: i * 2, dur: 2, hand })) : q.pitches.map((p) => ({ pitch: p, start: 0, dur: 4, hand }));
  return { id: 'frage', title, timeSig: [4, 4], keySig: 0, tempo: 60, clefs: { R: 'treble', L: 'bass' }, notes };
}

export function IntervalTrainer() {
  useWakeLock(true);
  const { state, refresh, refreshPlan, celebrate, toast } = useApp();
  const naming = state.settings.naming;
  const t = useT(intervalMsg);
  const lang = useLang();
  const tt = useT(trainerMsg);
  const gate = useTrainerGate('intervalle');
  const [mode, setMode] = useState<IntervalMode>('intervalle');
  const [q, setQ] = useState<IntervalQuestion | null>(null);
  const [step, setStep] = useState<'name' | 'play' | 'done' | 'summary'>('name');
  const [chosen, setChosen] = useState<number | string | null>(null);
  const [hints, setHints] = useState<Record<number, KeyHint>>({});
  const [tally, setTally] = useState({ total: 0, correct: 0 });
  const [saved, setSaved] = useState(false);
  const run = useRef({
    flawless: true, startedAt: 0, shownAt: 0, namedAt: 0, played: new Set<number>(), seq: 0, wrongNames: [] as (number | string)[], wrongKeys: [] as number[],
    items: [] as Item[], weak: {} as Record<string, number>,
  });

  // what went wrong in earlier rounds comes up more often (learner model or teacher)
  const bias = useCoach()?.bias.intervals;
  const biasWeak = useRef<Record<string, number>>({});
  biasWeak.current = bias?.weak ?? {};
  const label = useCallback((o: number | string) => (typeof o === 'number' ? genericIntervalName(o, lang) : chordSymbolName(o, naming)), [naming, lang]);
  const available = mode === 'intervalle' ? intervalSizes(gate.unlocked).length > 0 : chordPool(gate.unlocked).length > 0;
  const stages = drillStages('intervalle');
  const modeStages = stages.filter((s) => (mode === 'akkorde') === s.id.startsWith('akkorde'));
  const lockedHere = gate.locked.filter((s) => (mode === 'akkorde') === s.id.startsWith('akkorde'));

  const ask = useCallback(
    (m: IntervalMode = mode) => {
      const qq = makeIntervalQuestion(m, gate.unlocked, Math.random, { ...biasWeak.current, ...run.current.weak }, lang);
      if (!qq) return;
      Object.assign(run.current, { flawless: true, played: new Set<number>(), seq: 0, wrongNames: [], wrongKeys: [], shownAt: performance.now(), namedAt: 0 });
      setQ(qq);
      setChosen(null);
      setHints({});
      setStep('name');
    },
    [mode, gate.unlocked, lang],
  );

  const startRound = (m: IntervalMode = mode) => {
    markHowToSeen(`intervalle-${m}`);
    run.current.startedAt = performance.now();
    run.current.items = [];
    // what went wrong in the last round stays a little more frequent
    run.current.weak = Object.fromEntries(Object.entries(run.current.weak).map(([k, v]) => [k, Math.min(3, v)]));
    setTally({ total: 0, correct: 0 });
    setSaved(false);
    ask(m);
  };

  const finishQuestion = useCallback(() => {
    if (!q) return;
    const r = run.current;
    const ok = r.flawless;
    // what went wrong comes back more often in this round
    if (!ok) r.weak[q.group] = (r.weak[q.group] ?? 0) + 1.5;
    r.items.push({
      itemId: q.itemId, group: q.group, correct: ok, clef: q.clef, rtMs: Math.round(r.namedAt - r.shownAt), at: Date.now(),
      detail: { pitches: q.pitches, melodic: q.melodic, wrongNames: r.wrongNames, wrongKeys: r.wrongKeys, playMs: Math.round(performance.now() - r.namedAt) },
    });
    setTally((t) => ({ total: t.total + 1, correct: t.correct + (ok ? 1 : 0) }));
    setStep('done');
  }, [q]);

  // step 2: play the notes
  useEffect(() => {
    if (!q || step !== 'play') return;
    return bus.subscribe((e) => {
      const r = run.current;
      if (e.type === 'off') {
        if (!q.melodic) r.played.delete(e.pitch);
        return;
      }
      if (e.type !== 'on') return;
      if (q.melodic) {
        if (e.pitch === q.pitches[r.seq]) {
          r.seq++;
          setHints(Object.fromEntries(q.pitches.slice(0, r.seq).map((p) => [p, 'ok' as KeyHint])));
          if (r.seq >= q.pitches.length) finishQuestion();
        } else {
          r.flawless = false;
          r.wrongKeys.push(e.pitch);
          setHints({ [e.pitch]: 'wrong', [q.pitches[r.seq]]: 'next' });
        }
        return;
      }
      if (q.pitches.includes(e.pitch)) {
        r.played.add(e.pitch);
        setHints(Object.fromEntries([...r.played].map((p) => [p, 'ok' as KeyHint])));
        if (q.pitches.every((p) => r.played.has(p))) finishQuestion();
      } else {
        r.flawless = false;
        r.wrongKeys.push(e.pitch);
        setHints({ [e.pitch]: 'wrong', ...Object.fromEntries(q.pitches.filter((p) => !r.played.has(p)).map((p) => [p, 'next' as KeyHint])) });
      }
    });
  }, [q, step, finishQuestion]);

  const answer = q ? (q.size ?? q.symbol!) : null;

  const choose = (opt: number | string) => {
    if (!q || step !== 'name') return;
    setChosen(opt);
    if (opt !== answer) {
      run.current.flawless = false;
      run.current.wrongNames.push(opt);
      return;
    }
    run.current.namedAt = performance.now();
    setStep('play');
  };

  const next = async () => {
    if (tally.total >= ROUND) {
      setStep('summary');
      mascotDrillResult(tally.correct / Math.max(1, tally.total));
      try {
        const o = await api.postDrill({
          clientId: crypto.randomUUID(), kind: 'intervalle', durationMs: performance.now() - run.current.startedAt, total: tally.total, correct: tally.correct,
          items: run.current.items, detail: { mode },
        });
        celebrate(o.newMilestones);
        setSaved(true);
        void refresh();
        void refreshPlan();
      } catch (e) {
        toast({ kind: 'error', title: tt('roundNotSaved'), text: e instanceof Error ? e.message : undefined });
      }
      return;
    }
    ask();
  };
  // a key on the instrument goes on just like the button (piano navigation; off with the setting)
  const midi = useMidi();
  const anyKey = step === 'done' && midi.activeInputs.length > 0 && (state.settings.pianoNav ?? true);
  useAnyKeyNext(step === 'done', () => void next());
  // C: start a round, the next question, another round; nothing while a question is asked
  usePianoActions({
    main: !q ? (available ? { label: t('startRound', { n: ROUND }), run: () => startRound() } : undefined)
      : step === 'done' ? { label: tt(tally.total >= ROUND ? 'summary' : 'next'), run: () => void next() }
      : step === 'summary' ? { label: tt('anotherRound'), run: () => startRound() }
      : null,
  });

  const scoreTitle = t('scoreTitle');
  const mini = useMemo(() => (q ? questionScore(q, scoreTitle) : null), [q, scoreTitle]);
  // result per interval or chord
  const groups = useMemo(() => {
    if (step !== 'summary') return [];
    const m = new Map<string, { group: string; seen: number; correct: number }>();
    for (const it of run.current.items) {
      const g = m.get(it.group!) ?? { group: it.group!, seen: 0, correct: 0 };
      g.seen++;
      if (it.correct) g.correct++;
      m.set(it.group!, g);
    }
    return [...m.values()].sort((a, b) => a.correct / a.seen - b.correct / b.seen);
  }, [step]);
  const groupLabel = (g: string) => (g.startsWith('int:') ? genericIntervalName(Number(g.slice(4)), lang) : chordSymbolName(g.slice(4), naming));
  const hintKey = q?.size !== undefined ? (INTERVAL_HINT as Record<number, (typeof INTERVAL_HINT)[keyof typeof INTERVAL_HINT] | undefined>)[q.size] : undefined;
  const explain = q ? (q.size !== undefined ? (hintKey ? t(hintKey) : '') : q.explain ?? '') : '';

  return (
    <div
      className="page narrow trainer" data-testid="intervals" data-step={q ? step : 'intro'} data-locked={String(!available)} data-mode={mode}
      data-answer={answer ?? ''} data-pitches={q ? q.pitches.join(',') : ''} data-melodic={q ? String(q.melodic) : ''} data-total={tally.total} data-correct={tally.correct} data-saved={String(saved)}
      data-options={q ? q.options.join(',') : ''}
    >
      <TrainerHead title={t('title')} lead={q ? undefined : t(mode === 'akkorde' ? 'leadChords' : 'lead')} />
      {bias?.reason && <p className="small coach-note" data-testid="coach-bias">{bias.reason}</p>}
      <div className="row mode-switch">
        <Segmented
          label={t('modeAria')} value={mode} testId="intervals-mode"
          onChange={(k) => { setMode(k); setQ(null); setStep('name'); }}
          options={[{ value: 'intervalle', label: t('modeIntervals') }, { value: 'akkorde', label: t('modeChords') }]}
        />
        <Link className="small" to="/trainer/gehoer">{t('earLink')}</Link>
      </div>

      {!q && !available && <GateCard name={t(mode === 'akkorde' ? 'gateChords' : 'gateIntervals')} stage={modeStages[0]} onOpen={gate.open} />}

      {!q && available && (
        <section className="card">
          <p className="muted small" data-testid="intervals-scope">
            {tt('included', {
              list: mode === 'intervalle'
                ? t(gate.unlocked.has('bass') ? 'scopeBothClefs' : 'scopeTreble', { list: intervalSizes(gate.unlocked).map((s) => genericIntervalName(s, lang)).join(', ') })
                : [...new Set(chordPool(gate.unlocked).map((c) => chordSymbolName(c.symbol, naming)))].join(', '),
            })}
          </p>
          <div className="intro-actions">
            <button type="button" className="btn primary big" onClick={() => startRound()} data-testid="intervals-start">{t('startRound', { n: ROUND })}</button>
          </div>
          <HowTo
            key={mode} kind={`intervalle-${mode}`} answer="buttons-keys"
            steps={mode === 'akkorde' ? [t('chordStep1'), t('chordStep2'), t('chordStep3')] : [t('step1'), t('step2'), t('step3')]}
          />
          <LockedStages stages={lockedHere} onOpen={gate.open} />
        </section>
      )}

      {q && step !== 'summary' && mini && (
        <>
          <RoundProgress done={tally.total} total={ROUND} />
          <section className={`card flash-card ${step === 'done' ? (run.current.flawless ? 'correct' : 'wrong') : ''}`}>
            <ScoreView score={mini} naming={naming} compact hideTime showFingering={false} maxWidth={q.melodic ? 300 : 230} showNoteNames={step === 'done'} nameStyle="octave" />
            <div className="options" role="group" aria-label={tt('answerAria')}>
              {q.options.map((o) => (
                <button
                  key={o} type="button" disabled={step !== 'name'} data-option={o}
                  className={`btn option ${chosen === o ? (o === answer ? 'right' : 'wrong') : ''} ${step !== 'name' && o === answer ? 'right' : ''}`}
                  onClick={() => choose(o)}
                >{label(o)}</button>
              ))}
            </div>
            <p className="flash-msg" aria-live="polite">
              {step === 'name' && t(chosen !== null && chosen !== answer ? 'notQuite' : q.mode === 'akkorde' ? 'whichChord' : 'whichInterval')}
              {step === 'play' && t(q.melodic ? 'playMelodic' : 'playTogether')}
              {step === 'done' && t('answerDone', { answer: label(answer!), explain })}
            </p>
            {step === 'done' && (
              <div className="next-row">
                <button type="button" className="btn primary" onClick={() => void next()} autoFocus data-testid="intervals-next">{tt(tally.total >= ROUND ? 'summary' : 'next')}</button>
                {anyKey && <span className="small muted" data-testid="any-key-next">{tt('anyKeyNext')}</span>}
              </div>
            )}
          </section>
          <p className="small muted">{tt('firstTryTally', { correct: tally.correct, total: tally.total })}</p>
        </>
      )}

      {step === 'summary' && q && (
        <section className="card result" data-testid="intervals-summary">
          <h2 className={tally.correct / Math.max(1, tally.total) >= 0.8 ? 'good' : ''}>{tt('firstTryHeading', { correct: tally.correct, total: tally.total })}</h2>
          <p className="small">{t('firstTryMeans')}</p>
          <ul className="pairs" data-testid="intervals-groups">
            {groups.map((g) => <li key={g.group} data-group={g.group}>{t('groupResult', { label: groupLabel(g.group), correct: g.correct, seen: g.seen })}{g.correct < g.seen ? t('comesMoreOften') : ''}</li>)}
          </ul>
          <p className="next-step" data-testid="intervals-next-step">{t(groups.some((g) => g.correct < g.seen) ? 'nextWeak' : 'nextGood')}</p>
          <div className="next-actions">
            <button type="button" className="btn primary" onClick={() => startRound()}>{tt('anotherRound')}</button>
            {!groups.some((g) => g.correct < g.seen) && <Link className="btn" to="/trainer/blattspiel">{t('toSightread')}</Link>}
            <Link className="btn" to="/trainer">{tt('toTrainers')}</Link>
            <Link className="btn" to="/" data-testid="trainer-to-plan">{tt('toPlan')}</Link>
          </div>
        </section>
      )}

      {q && step !== 'summary' && <RangeHint pitches={q.pitches} what="task" />}
      {q && step !== 'summary' && <Keyboard from={40} to={79} hints={hints} naming={naming} />}
    </div>
  );
}
