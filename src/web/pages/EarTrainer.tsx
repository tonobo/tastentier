import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { makeEarItem, type EarItem } from '../../shared/ear';
import { drillStages } from '../../shared/gating';
import { noteName } from '../../shared/music';
import { api, type DrillInput } from '../api';
import { out, resumeAudio } from '../audio/output';
import { Keyboard, type KeyHint } from '../components/Keyboard';
import { RangeHint } from '../components/RangeHint';
import { GateCard, LockedStages, useTrainerGate } from '../components/TrainerGate';
import { useCoach } from '../lib/coach';
import { useWakeLock } from '../practiceFocus';
import { bus } from '../midi/bus';
import { useMidi } from '../midi/provider';
import { useAnyKeyNext, usePianoActions } from '../pianoNav/registry';
import { localized } from '../../shared/curriculum';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { mascotDrillResult } from '../mascot/hooks';
import { earMsg, trainerMsg } from './trainers.i18n';
import { HowTo, markHowToSeen, RoundProgress, TrainerHead } from './trainerParts';

const ROUND = 8;
const NOTE_MS = 620;

type Item = NonNullable<DrillInput['items']>[number];
type Step = 'intro' | 'listen' | 'answer' | 'done' | 'summary';

/** Ear training: a short melody in the current position is played and played back; later "major or minor?". */
export function EarTrainer() {
  useWakeLock(true);
  const { state, refresh, refreshPlan, celebrate, toast } = useApp();
  const naming = state.settings.naming;
  const t = useT(earMsg);
  const lang = useLang();
  const tt = useT(trainerMsg);
  const gate = useTrainerGate('gehoer');
  const bias = useCoach()?.bias.ear;
  const focusNotes = useRef<number[]>([]);
  focusNotes.current = bias?.focusNotes ?? [];
  const [item, setItem] = useState<EarItem | null>(null);
  const [step, setStep] = useState<Step>('intro');
  const [seq, setSeq] = useState(0);
  const [hints, setHints] = useState<Record<number, KeyHint>>({});
  const [note, setNote] = useState<string | null>(null);
  const [chosen, setChosen] = useState<'dur' | 'moll' | null>(null);
  const [tally, setTally] = useState({ total: 0, correct: 0 });
  const [saved, setSaved] = useState(false);
  const run = useRef({ flawless: true, startedAt: 0, readyAt: 0, firstAt: 0, seq: 0, misses: 0, played: [] as number[], wrongKeys: [] as number[], replays: 0, items: [] as Item[], timer: 0 });

  useEffect(() => () => window.clearTimeout(run.current.timer), []);

  const play = useCallback((it: EarItem, then?: () => void) => {
    resumeAudio();
    const t0 = performance.now() + 80;
    let end = t0;
    if (it.type === 'melodie') {
      it.notes.forEach((p, i) => {
        out.noteOn(p, 72, t0 + i * NOTE_MS);
        out.noteOff(p, t0 + i * NOTE_MS + NOTE_MS - 70);
      });
      end = t0 + it.notes.length * NOTE_MS;
    } else {
      // first one after the other, then together
      it.notes.forEach((p, i) => {
        out.noteOn(p, 70, t0 + i * 450);
        out.noteOff(p, t0 + i * 450 + 400);
      });
      const block = t0 + it.notes.length * 450 + 200;
      for (const p of it.notes) {
        out.noteOn(p, 70, block);
        out.noteOff(p, block + 1100);
      }
      end = block + 1100;
    }
    window.clearTimeout(run.current.timer);
    if (then) run.current.timer = window.setTimeout(then, Math.max(0, end - performance.now()));
  }, []);

  const ask = useCallback(() => {
    const it = makeEarItem(gate.unlocked, Math.random, { focusNotes: focusNotes.current });
    Object.assign(run.current, { flawless: true, seq: 0, misses: 0, played: [], wrongKeys: [], replays: 0, firstAt: 0 });
    setItem(it);
    setSeq(0);
    setChosen(null);
    setNote(null);
    setHints(it.type === 'melodie' ? { [it.notes[0]]: 'next' } : {});
    setStep('listen');
    play(it, () => {
      run.current.readyAt = performance.now();
      setStep('answer');
    });
  }, [gate.unlocked, play]);

  const startRound = () => {
    markHowToSeen('gehoer');
    run.current.startedAt = performance.now();
    run.current.items = [];
    setTally({ total: 0, correct: 0 });
    setSaved(false);
    ask();
  };

  const finishItem = useCallback((it: EarItem, answer?: string) => {
    const r = run.current;
    r.items.push({
      itemId: it.id, group: it.type === 'melodie' ? `melodie:${it.notes.length}` : 'dur-moll', correct: r.flawless, rtMs: Math.max(0, Math.round((r.firstAt || performance.now()) - r.readyAt)), at: Date.now(),
      detail: { type: it.type, notes: it.notes, played: r.played, wrongKeys: r.wrongKeys, replays: r.replays, ...(it.type === 'melodie' ? { position: it.position } : { quality: it.quality, answer }) },
    });
    setTally((t) => ({ total: t.total + 1, correct: t.correct + (r.flawless ? 1 : 0) }));
    setStep('done');
  }, []);

  useEffect(() => {
    if (!item || item.type !== 'melodie' || step !== 'answer') return;
    return bus.subscribe((e) => {
      if (e.type !== 'on') return;
      const r = run.current;
      if (!r.firstAt) r.firstAt = performance.now();
      r.played.push(e.pitch);
      const target = item.notes[r.seq];
      if (e.pitch === target) {
        r.seq++;
        r.misses = 0;
        setSeq(r.seq);
        setHints({ [e.pitch]: 'ok' });
        setNote(null);
        if (r.seq >= item.notes.length) finishItem(item);
        return;
      }
      r.flawless = false;
      r.misses++;
      r.wrongKeys.push(e.pitch);
      setHints({ [e.pitch]: 'wrong', ...(r.misses >= 2 ? { [target]: 'next' as KeyHint } : {}) });
      setNote(t(r.misses >= 2 ? 'keyMarked' : e.pitch < target ? 'higher' : 'lower'));
    });
  }, [item, step, finishItem, t]);

  const choose = (qual: 'dur' | 'moll') => {
    if (!item || item.type !== 'dur-moll' || step !== 'answer') return;
    const r = run.current;
    r.firstAt = performance.now();
    r.flawless = qual === item.quality;
    setChosen(qual);
    finishItem(item, qual);
  };

  const again = () => {
    if (!item) return;
    run.current.replays++;
    play(item);
  };

  const next = async () => {
    if (tally.total >= ROUND) {
      setStep('summary');
      mascotDrillResult(tally.correct / Math.max(1, tally.total));
      try {
        const o = await api.postDrill({ clientId: crypto.randomUUID(), kind: 'gehoer', durationMs: performance.now() - run.current.startedAt, total: tally.total, correct: tally.correct, items: run.current.items });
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

  const stages = drillStages('gehoer');
  const locked = gate.unlocked.size === 0;
  // C: start a round, the next item, another round; nothing while an item is asked (the keys are the answer)
  usePianoActions({
    main: step === 'intro' ? (locked ? undefined : { label: t('startRound', { n: ROUND }), run: startRound })
      : step === 'done' ? { label: tt(tally.total >= ROUND ? 'summary' : 'next'), run: () => void next() }
      : step === 'summary' ? { label: tt('anotherRound'), run: startRound }
      : null,
  });
  const melody = item?.type === 'melodie' ? item : null;
  const triad = item?.type === 'dur-moll' ? item : null;

  return (
    <div
      className="page narrow trainer" data-testid="ear" data-step={step} data-locked={String(locked)} data-type={item?.type ?? ''} data-notes={item ? item.notes.join(',') : ''}
      data-quality={triad?.quality ?? ''} data-seq={seq} data-total={tally.total} data-correct={tally.correct} data-saved={String(saved)}
    >
      <TrainerHead title={t('title')} lead={step === 'intro' ? t('lead') : undefined} />
      {bias?.reason && <p className="small coach-note" data-testid="coach-bias">{bias.reason}</p>}

      {step === 'intro' && locked && <GateCard name={t('gateName')} stage={stages[0]} onOpen={gate.open} />}

      {step === 'intro' && !locked && (
        <section className="card">
          <p className="muted small" data-testid="ear-scope">{tt('included', { list: stages.filter((s) => gate.unlocked.has(s.id)).map((s) => localized(s, lang).title).join(' · ') })}</p>
          <div className="intro-actions">
            <button type="button" className="btn primary big" onClick={startRound} data-testid="ear-start">{t('startRound', { n: ROUND })}</button>
          </div>
          <HowTo kind="gehoer" steps={[t('step1'), t('step2'), t('step3')]} />
          <LockedStages stages={gate.locked} onOpen={gate.open} />
        </section>
      )}

      {item && step !== 'intro' && step !== 'summary' && (
        <>
          <RoundProgress done={tally.total} total={ROUND} />
          <section className={`card flash-card ${step === 'done' ? (run.current.flawless ? 'correct' : 'wrong') : ''}`}>
            <div className="ear-box">
              <button type="button" className="btn" onClick={again} disabled={step === 'listen'} data-testid="ear-replay">{t('replay')}</button>
              {melody && <p className="muted small">{t('melodyInfo', { n: melody.notes.length, first: noteName(melody.notes[0], naming) })}</p>}
              {triad && <p className="muted small">{t('triadInfo')}</p>}
            </div>
            {melody && <div className="ear-notes" aria-label={t('playedAria', { seq, total: melody.notes.length })}>{melody.notes.map((_, i) => <i key={i} className={i < seq ? 'ok' : i === 0 ? 'given' : ''} />)}</div>}
            {triad && (
              <div className="options" role="group" aria-label={tt('answerAria')}>
                {(['dur', 'moll'] as const).map((o) => (
                  <button
                    key={o} type="button" disabled={step !== 'answer'} data-option={o}
                    className={`btn option ${step === 'done' && o === triad.quality ? 'right' : ''} ${chosen === o && o !== triad.quality ? 'wrong' : ''}`}
                    onClick={() => choose(o)}
                  >{t(o === 'dur' ? 'major' : 'minor')}</button>
                ))}
              </div>
            )}
            <p className="flash-msg" aria-live="polite">
              {step === 'listen' && t('listen')}
              {step === 'answer' && (note ?? t(melody ? (seq === 0 ? 'playBack' : 'goOn') : 'majorOrMinor'))}
              {step === 'done' && melody && t(run.current.flawless ? 'doneFirstTry' : 'doneEventually', { notes: melody.notes.map((p) => noteName(p, naming)).join(' – ') })}
              {step === 'done' && triad && t(triad.quality === 'dur' ? 'doneMajor' : 'doneMinor', { notes: triad.notes.map((p) => noteName(p, naming)).join(' – ') })}
            </p>
            {step === 'done' && (
              <div className="next-row">
                <button type="button" className="btn primary" onClick={() => void next()} autoFocus data-testid="ear-next">{tt(tally.total >= ROUND ? 'summary' : 'next')}</button>
                {anyKey && <span className="small muted" data-testid="any-key-next">{tt('anyKeyNext')}</span>}
              </div>
            )}
          </section>
          <p className="small muted">{tt('firstTryTally', { correct: tally.correct, total: tally.total })}</p>
        </>
      )}

      {step === 'summary' && (
        <section className="card result" data-testid="ear-summary">
          <h2 className={tally.correct / Math.max(1, tally.total) >= 0.75 ? 'good' : ''}>{tt('firstTryHeading', { correct: tally.correct, total: tally.total })}</h2>
          <p className="small">{t('firstTryMeans')}</p>
          <p className="next-step" data-testid="ear-next-step">{t(tally.correct / Math.max(1, tally.total) >= 0.75 ? 'nextGood' : 'nextWeak')}</p>
          <div className="next-actions">
            <button type="button" className="btn primary" onClick={startRound}>{tt('anotherRound')}</button>
            <Link className="btn" to="/trainer/noten">{tt('toReading')}</Link>
            <Link className="btn" to="/trainer">{tt('toTrainers')}</Link>
            <Link className="btn" to="/" data-testid="trainer-to-plan">{tt('toPlan')}</Link>
          </div>
        </section>
      )}

      {item && step !== 'intro' && step !== 'summary' && <RangeHint pitches={item.notes} what="task" />}
      {item && step !== 'intro' && step !== 'summary' && <Keyboard from={55} to={79} hints={hints} naming={naming} />}
    </div>
  );
}
