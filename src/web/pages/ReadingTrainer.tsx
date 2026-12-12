import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { drillStages, gateText, stageStatus } from '../../shared/gating';
import { noteName, pitchClassName } from '../../shared/music';
import type { Score } from '../../shared/score';
import {
  accidentalDeck, accidentalWay, errorClassLabel, READING_STAGES, readingStageText, classifyReadingError, contrastCards, newCard, parseReadingCardId, personalFastMs, pickReadingCard, reviewCard, slowMsFor,
  type CardState, type ErrorClass, type ReadingCard, type Review,
} from '../../shared/srs';
import { api, type DrillOutcome } from '../api';
import { formatSeconds } from '../../shared/i18n/core';
import { Keyboard, StaticKeyboard, type KeyHint } from '../components/Keyboard';
import { Segmented } from '../components/bits';
import { RangeHint } from '../components/RangeHint';
import { ScoreView, type ExtraMark } from '../components/ScoreView';
import { GateCard, LockedStages, useTrainerGate } from '../components/TrainerGate';
import { useCoach } from '../lib/coach';
import { usePracticeRun, useWakeLock } from '../practiceFocus';
import { bus } from '../midi/bus';
import { localized } from '../../shared/curriculum';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { usePianoActions } from '../pianoNav/registry';
import { mascotDrillResult } from '../mascot/hooks';
import { readingMsg, trainerMsg } from './trainers.i18n';
import { HowTo, markHowToSeen, RoundProgress, TrainerHead } from './trainerParts';

const ROUND_SIZES = [10, 20, 40];

function cardScore(card: ReadingCard, title: string): Score {
  const hand = card.clef === 'treble' ? 'R' : 'L';
  return {
    id: card.id, title, timeSig: [4, 4], keySig: 0, tempo: 60, clefs: { R: 'treble', L: 'bass' },
    notes: [{ pitch: card.pitch, start: 0, dur: 4, hand, ...(card.acc ? { acc: card.acc } : {}) }],
  };
}

type Phase = 'intro' | 'question' | 'feedback' | 'summary';
/** what is practised: the staged notes, or the accidentals set (♯/♭ onto black keys) */
type ReadingSet = 'noten' | 'vorzeichen';

interface Summary {
  total: number;
  correct: number;
  avgRt: number | null;
  slow: string[];
  /** "wanted ↔ played" */
  pairs: { key: string; text: string; count: number }[];
  classes: { cls: ErrorClass; count: number }[];
  /** wrong answers on a ♯/♭ note or with a missed accidental */
  accMistakes: number;
}

/** "Fis = F with ♯: the black key right of F – in the group of three", plus a little keyboard picture. */
function AccidentalWay({ card, naming }: { card: ReadingCard; naming: 'de' | 'en' }) {
  const t = useT(readingMsg);
  const way = accidentalWay(card.pitch, card.acc);
  if (!way) return null;
  const name = pitchClassName(card.pitch, naming, 0, way.acc);
  const base = pitchClassName(way.base, naming);
  const from = Math.floor(Math.min(card.pitch, way.base) / 12) * 12;
  return (
    <div className="acc-way" data-testid="acc-way">
      <p>{t('accWay', { name, base, sign: way.acc === 1 ? '♯' : '♭', dir: t(way.acc === 1 ? 'dirRight' : 'dirLeft'), group: t(way.group === 'twins' ? 'groupTwins' : 'groupTriplets') })}</p>
      <StaticKeyboard from={from} to={from + 11} marks={{ [way.base]: { label: base, group: 2 }, [card.pitch]: { label: name, group: 1 } }} />
    </div>
  );
}

export function ReadingTrainer() {
  const { state, refresh, refreshPlan, celebrate, toast } = useApp();
  const naming = state.settings.naming;
  const lang = useLang();
  const t = useT(readingMsg);
  const tt = useT(trainerMsg);
  const seconds = (ms: number) => formatSeconds(lang, ms);
  const gate = useTrainerGate('noten');
  const [params, setParams] = useSearchParams();
  const set: ReadingSet = params.get('set') === 'vorzeichen' ? 'vorzeichen' : 'noten';
  const [cards, setCards] = useState<Map<string, CardState> | null>(null);
  const [phase, setPhase] = useState<Phase>('intro');
  const [sizeChoice, setSizeChoice] = useState<number | 'due' | null>(null);
  const [card, setCard] = useState<ReadingCard | null>(null);
  const [cardIsNew, setCardIsNew] = useState(false);
  const [index, setIndex] = useState(0);
  const [tally, setTally] = useState({ correct: 0, wrong: 0 });
  const [hints, setHints] = useState<Record<number, KeyHint>>({});
  const [played, setPlayed] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<DrillOutcome | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);

  const session = useRef({
    reviews: [] as Review[], cards: new Map<string, CardState>(), introduced: 0, shownAt: 0, answered: false, startedAt: 0, lastId: undefined as string | undefined,
    stage: 0, fastMs: 1500, contrast: [] as string[], size: 20, reachedBefore: 0, deck: undefined as ReadingCard[] | undefined, set: 'noten' as ReadingSet,
  });

  const load = useCallback(() => {
    api.srs().then((r) => setCards(new Map(r.cards.map((c) => [c.id, c]))), () => toast({ kind: 'error', title: t('cardsNotLoaded') }));
  }, [toast, t]);
  useEffect(load, [load]);

  // what practice has reached, combined with what the lessons allow
  const status = stageStatus('noten', state.reading.reached, gate.completed, gate.override);
  const stage = status.stage;
  const accDeck = useMemo(() => accidentalDeck(gate.completed, gate.override), [gate.completed, gate.override]);
  const deck = set === 'vorzeichen' ? accDeck : undefined;
  const accDue = useMemo(() => {
    const now = Date.now();
    return accDeck.filter((c) => {
      const st = cards?.get(c.id);
      return !st || Date.parse(st.due) <= now;
    }).length;
  }, [accDeck, cards]);
  const due = set === 'vorzeichen' ? accDue : state.reading.locked && gate.override ? READING_STAGES[0].cards.length : state.reading.due;
  // "n cards due" and the length of a round belong together: the default round covers the due cards
  const dueSize = Math.min(40, Math.max(10, due));
  const choice = sizeChoice ?? (set === 'vorzeichen' ? 10 : due >= 5 ? 'due' : 20);
  const size = choice === 'due' ? dueSize : choice;

  const chooseSet = (v: ReadingSet) => {
    setSizeChoice(null);
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (v === 'vorzeichen') n.set('set', v);
      else n.delete('set');
      return n;
    }, { replace: true });
    setPhase('intro');
    setCard(null);
  };

  const bias = useCoach()?.bias.reading;
  const focusCards = useRef<string[]>([]);
  focusCards.current = bias?.focusCards ?? [];
  const nextCard = useCallback(() => {
    const s = session.current;
    const done = s.reviews.length;
    const acc = done ? s.reviews.filter((r) => r.correct).length / done : undefined;
    const c = pickReadingCard(s.cards, { now: new Date(), stage: s.stage, lastId: s.lastId, sessionAccuracy: acc, introduced: s.introduced, contrast: s.contrast, focus: focusCards.current, deck: s.deck });
    s.contrast = [];
    const fresh = !s.cards.has(c.id);
    if (fresh) s.introduced++;
    s.lastId = c.id;
    s.answered = false;
    setCard(c);
    setCardIsNew(fresh);
    setIndex(done);
    setHints({});
    setPlayed(null);
    setMessage(null);
    setPhase('question');
    // start the clock when the note is actually on screen
    requestAnimationFrame(() => requestAnimationFrame(() => (session.current.shownAt = performance.now())));
    s.shownAt = performance.now();
  }, []);

  const start = () => {
    if (!cards) return;
    markHowToSeen(`noten-${set}`);
    session.current = {
      reviews: [], cards: new Map(cards), introduced: 0, shownAt: 0, answered: false, startedAt: performance.now(), lastId: undefined,
      stage, fastMs: personalFastMs(cards.values()), contrast: [], size, reachedBefore: state.reading.reached, deck, set,
    };
    setTally({ correct: 0, wrong: 0 });
    setOutcome(null);
    setSummary(null);
    nextCard();
  };

  const finish = useCallback(async () => {
    const s = session.current;
    const reviews = s.reviews;
    const ok = reviews.filter((r) => r.correct);
    const name = (id: string) => {
      const c = parseReadingCardId(id);
      return c ? t('cardName', { note: noteName(c.pitch, naming, 0, c.acc), clef: t(c.clef === 'treble' ? 'clefTreble' : 'clefBass') }) : id;
    };
    const pairs = new Map<string, Summary['pairs'][number]>();
    const classes = new Map<ErrorClass, number>();
    let accMistakes = 0;
    for (const r of reviews) {
      const c = parseReadingCardId(r.cardId);
      if (r.correct || !c || r.answered === undefined) continue;
      const key = `${r.cardId}>${r.answered}`;
      const p = pairs.get(key) ?? { key, text: `${name(r.cardId)} ↔ ${noteName(r.answered, naming)}`, count: 0 };
      p.count++;
      pairs.set(key, p);
      const cls = classifyReadingError(c.clef, c.pitch, r.answered);
      classes.set(cls, (classes.get(cls) ?? 0) + 1);
      if (cls === 'accidental' || accidentalWay(c.pitch, c.acc)) accMistakes++;
    }
    setSummary({
      total: reviews.length,
      correct: ok.length,
      avgRt: ok.length ? Math.round(ok.reduce((a, r) => a + r.rtMs, 0) / ok.length) : null,
      pairs: [...pairs.values()].sort((a, b) => b.count - a.count),
      classes: [...classes.entries()].map(([cls, count]) => ({ cls, count })).sort((a, b) => b.count - a.count),
      slow: [...new Set(ok.filter((r) => r.rtMs > slowMsFor(s.fastMs)).map((r) => name(r.cardId)))],
      accMistakes,
    });
    setPhase('summary');
    setCard(null);
    if (reviews.length) mascotDrillResult(ok.length / reviews.length);
    try {
      const o = await api.postDrill({ clientId: crypto.randomUUID(), kind: 'noten', durationMs: performance.now() - s.startedAt, total: reviews.length, correct: ok.length, reviews, detail: { set: s.set } });
      setOutcome(o);
      celebrate(o.newMilestones);
      load();
      void refresh();
      void refreshPlan();
    } catch (e) {
      toast({ kind: 'error', title: tt('roundNotSaved'), text: e instanceof Error ? e.message : undefined });
    }
  }, [naming, celebrate, load, refresh, refreshPlan, toast, t, tt]);

  useEffect(() => {
    if (phase !== 'question' || !card) return;
    const off = bus.subscribe((e) => {
      if (e.type !== 'on') return;
      const s = session.current;
      const rt = Math.max(0, Math.round(e.t - s.shownAt));
      const now = new Date();
      if (e.pitch === card.pitch) {
        if (!s.answered) {
          s.answered = true;
          const r: Review = { cardId: card.id, correct: true, rtMs: rt, at: now.getTime() };
          s.reviews.push(r);
          s.cards.set(card.id, reviewCard(s.cards.get(card.id) ?? newCard(card.id, now), r, now, { fastMs: s.fastMs }));
          setTally((t) => ({ ...t, correct: t.correct + 1 }));
        }
        setHints({ [card.pitch]: 'ok' });
        setPhase('feedback');
        // after a mistake the right answer stays a moment longer on screen
        advanceTimer.current = window.setTimeout(() => (session.current.reviews.length >= session.current.size ? void finish() : nextCard()), s.reviews.at(-1)?.correct ? 650 : 1100);
        return;
      }
      if (!s.answered) {
        s.answered = true;
        const r: Review = { cardId: card.id, correct: false, rtMs: rt, answered: e.pitch, at: now.getTime() };
        s.reviews.push(r);
        s.cards.set(card.id, reviewCard(s.cards.get(card.id) ?? newCard(card.id, now), r, now, { fastMs: s.fastMs }));
        // the note that was played instead comes next with a good chance: a contrast pair
        s.contrast = contrastCards(card, e.pitch, s.deck);
        setTally((t) => ({ ...t, wrong: t.wrong + 1 }));
      }
      setHints({ [e.pitch]: 'wrong', [card.pitch]: 'next' });
      setPlayed(e.pitch);
      const cls = classifyReadingError(card.clef, card.pitch, e.pitch);
      const why = cls === 'octave' ? t('whyOctave') : cls === 'clef' ? t(card.clef === 'treble' ? 'whyClefBass' : 'whyClefTreble') : '';
      setMessage(t('wrongKey', { played: noteName(e.pitch, naming), wanted: noteName(card.pitch, naming, 0, card.acc), why }));
    });
    return off;
  }, [phase, card, naming, nextCard, finish, t]);

  // the pause between two cards must survive the phase change, but not leaving the page
  const advanceTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(advanceTimer.current), []);

  usePracticeRun(phase === 'question' || phase === 'feedback');
  useWakeLock(true);
  // C: start a round or another one; nothing during the round (the keys are the answers, the cards go on by themselves)
  usePianoActions({
    main: phase === 'intro' ? (status.locked ? undefined : { label: t('startRound'), run: start })
      : phase === 'summary' ? { label: tt('anotherRound'), run: start }
      : null,
  });

  const scoreTitle = t('scoreTitle');
  const mini = useMemo(() => (card ? cardScore(card, scoreTitle) : null), [card, scoreTitle]);
  // after an answer the score shows the name of the note and, after a mistake, the key that was played (red ×)
  const answered = phase === 'feedback' || message !== null;
  const extras = useMemo<ExtraMark[] | undefined>(() => (played !== null ? [{ pitch: played, beat: 2 }] : undefined), [played]);
  const stageInfo = readingStageText(stage, lang);
  const stages = drillStages('noten');
  const roundSize = phase === 'intro' ? size : session.current.size;
  const newReached = outcome ? outcome.unlockedStage : state.reading.reached;
  const stageUp = outcome !== null && newReached > session.current.reachedBefore;
  const newStatus = stageStatus('noten', newReached, gate.completed, gate.override);
  const playedSet = phase === 'intro' ? set : session.current.set;
  const isAcc = playedSet === 'vorzeichen';
  const accWay = card ? accidentalWay(card.pitch, card.acc) : null;
  // the way from the sign to the key: for a new ♯/♭ card right away, otherwise after a mistake
  const showWay = !!card && !!accWay && (message !== null || (isAcc && cardIsNew && phase === 'question'));
  const rate = summary && summary.total ? summary.correct / summary.total : 0;
  const scopeList = [...new Set(accDeck.map((c) => t(c.clef === 'treble' ? 'accTreble' : 'accBass')))].join(lang === 'de' ? ' und ' : ' and ');
  const scopeExample = `${noteName(66, naming, 0, 1)} = ${noteName(66, naming, 0, -1)}`;

  const steps = isAcc ? [t('accStep1'), t('accStep2'), t('accStep3')] : [t('step1'), t('step2'), t('step3')];

  return (
    <div
      className="page narrow trainer" data-testid="reading" data-phase={phase} data-card={card?.id ?? ''} data-pitch={card?.pitch ?? ''} data-index={index}
      data-correct={tally.correct} data-wrong={tally.wrong} data-saved={outcome ? 'true' : 'false'} data-stage={stage} data-locked={String(status.locked)} data-size={roundSize} data-set={playedSet}
    >
      <TrainerHead title={t('title')} lead={phase === 'intro' ? t(isAcc ? 'leadAcc' : 'lead') : undefined} level={isAcc ? null : stage + 1} />
      {bias?.reason && !isAcc && <p className="small coach-note" data-testid="coach-bias">{bias.reason}</p>}

      {phase === 'intro' && status.locked && <GateCard name={t('gateName')} stage={stages[0]} onOpen={gate.open} />}

      {phase === 'intro' && !status.locked && (
        <>
          <div className="mode-switch">
            <Segmented<ReadingSet>
              label={t('modeAria')} value={set} testId="reading-mode" onChange={chooseSet}
              options={[{ value: 'noten', label: t('modeNotes') }, { value: 'vorzeichen', label: t('modeAcc'), disabled: accDeck.length === 0 }]}
            />
          </div>
          <section className="card">
            {isAcc ? (
              <div className="stage-box">
                <span className="label">{t('modeAcc')}</span>
                <span className="muted" data-testid="acc-scope">{t('accScope', { list: scopeList, example: scopeExample })}</span>
              </div>
            ) : (
              <div className="stage-box">
                <span className="label">{tt('stageOf', { n: stage + 1, total: READING_STAGES.length })}</span>
                <strong>{stageInfo.title}</strong>
                <span className="muted">{stageInfo.hint}</span>
              </div>
            )}
            {!isAcc && status.waiting && <LockedStages stages={[status.waiting]} onOpen={gate.open} />}
            <div className="intro-actions">
              <button type="button" className="btn primary big" onClick={start} disabled={!cards} data-testid="reading-start">{t('startRound')}</button>
              <div className="segmented" role="group" aria-label={t('roundLengthAria')}>
                {due >= 5 && !isAcc && <button type="button" className={choice === 'due' ? 'active' : ''} onClick={() => setSizeChoice('due')}>{t('dueRound', { n: dueSize })}</button>}
                {ROUND_SIZES.map((n) => (
                  <button key={n} type="button" className={n === choice ? 'active' : ''} onClick={() => setSizeChoice(n)}>{t('nNotes', { n })}</button>
                ))}
              </div>
            </div>
            <p className="muted small intro-foot">
              {t('dueCards', { n: due })}{due > 0 && due < dueSize && choice === 'due' ? t('dueRepeats') : ''}{isAcc ? '' : t('bestStreak', { n: state.stats.readingBestStreak })}
            </p>
            <HowTo key={set} kind={`noten-${set}`} steps={steps} note={isAcc ? undefined : t('method')} />
          </section>
        </>
      )}

      {(phase === 'question' || phase === 'feedback') && mini && card && (
        <>
          <RoundProgress done={session.current.reviews.length} total={roundSize} />
          <section className={`card flash-card ${phase === 'feedback' ? 'correct' : ''} ${message ? 'wrong' : ''}`} data-testid="reading-card">
            <div className="card-badges">{cardIsNew && <span className="tag new" data-testid="card-new">{t('newCard')}</span>}</div>
            <ScoreView score={mini} naming={naming} compact hideTime showFingering={false} maxWidth={230} showNoteNames={answered} nameStyle="octave" extras={extras} />
            <p className="flash-msg" aria-live="polite" data-testid="reading-msg">
              {message ?? (phase === 'feedback' ? t('correctNamed', { name: noteName(card.pitch, naming, 0, card.acc) }) : t('whichKey'))}
            </p>
            {isAcc && !showWay && <p className="acc-rule" data-testid="acc-rule">{t('accRule')}</p>}
            {showWay && <AccidentalWay card={card} naming={naming} />}
          </section>
          <div className="row between small muted">
            <span>{t('tally', { correct: tally.correct, wrong: tally.wrong })}</span>
            <button type="button" className="btn tiny" onClick={() => void finish()} disabled={session.current.reviews.length === 0}>{t('endRound')}</button>
          </div>
        </>
      )}

      {phase === 'summary' && summary && (
        <section className="card result" data-testid="reading-summary">
          <h2 className={summary.total && rate >= 0.85 ? 'good' : ''}>{t('summaryHeading', { correct: summary.correct, total: summary.total })}</h2>
          <dl className="facts">
            <div><dt>{t('hitRate')}</dt><dd>{t('pct', { n: summary.total ? Math.round(rate * 100) : 0 })}</dd></div>
            <div><dt>{t('reactionTime')}</dt><dd>{summary.avgRt !== null ? seconds(summary.avgRt) : '–'}</dd></div>
            <div><dt>{t('streak')}</dt><dd>{outcome ? t('streakValue', { streak: outcome.readingStreak, best: outcome.readingBestStreak }) : '…'}</dd></div>
          </dl>
          {summary.pairs.length > 0 && (
            <div data-testid="reading-pairs">
              <p className="small">{t('confused')}</p>
              <ul className="pairs">{summary.pairs.slice(0, 6).map((p) => <li key={p.key}>{p.text}{p.count > 1 ? ` (${p.count}×)` : ''}</li>)}</ul>
            </div>
          )}
          {summary.classes.filter((c) => c.cls !== 'other').length > 0 && (
            <p className="small" data-testid="reading-classes">
              {t('errorKinds', { list: summary.classes.filter((c) => c.cls !== 'other').map((c) => `${c.count}× ${errorClassLabel(c.cls, lang)}`).join(', ') })}
            </p>
          )}
          {summary.slow.length > 0 && <p className="small">{t('slowButRight', { limit: seconds(slowMsFor(session.current.fastMs)), list: summary.slow.join(', ') })}</p>}
          {stageUp && (
            <p className="next-step" data-testid="reading-stage-up">
              {newStatus.waiting
                ? t('stageDoneWaiting', { title: localized(newStatus.waiting, lang).title, gate: gateText(newStatus.waiting, lang) })
                : t('stageUnlocked', readingStageText(newReached, lang))}
            </p>
          )}
          <p className="next-step" data-testid="reading-next">
            {summary.total > 0 && rate < 0.7
              ? t('tooHard')
              : !isAcc && summary.accMistakes > 0 && accDeck.length > 0
                ? t('nextAcc')
                : rate >= 0.85
                  ? t(isAcc ? 'nextNotes' : 'nextSightread')
                  : t('nextAgain')}
          </p>
          <div className="next-actions">
            <button type="button" className="btn primary" onClick={start} data-testid="reading-again">{tt('anotherRound')}</button>
            {!isAcc && summary.accMistakes > 0 && accDeck.length > 0 && <button type="button" className="btn" onClick={() => chooseSet('vorzeichen')} data-testid="reading-to-acc">{t('toAcc')}</button>}
            {isAcc && <button type="button" className="btn" onClick={() => chooseSet('noten')} data-testid="reading-to-notes">{t('toNotes')}</button>}
            {rate >= 0.85 && <Link className="btn" to="/trainer/blattspiel" data-testid="reading-to-sightread">{t('toSightread')}</Link>}
            <Link className="btn" to="/">{t('toPlan')}</Link>
          </div>
        </section>
      )}

      {phase !== 'summary' && !status.locked && card && <RangeHint pitches={[card.pitch]} what="note" />}
      {phase !== 'summary' && !status.locked && <Keyboard from={36} to={84} hints={hints} naming={naming} />}
    </div>
  );
}
