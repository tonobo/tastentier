import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { usePracticeMascot } from '../mascot/hooks';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { practiceContext, usePublishPageContext, wrongPerBar, type PracticeResultSummary } from '../teacher/pageContext';
import { getCurriculumScore, isLearnModeGoal, lessonForScore, localized, scoreKindLabel } from '../../shared/curriculum';
import { scoreAttempt } from '../../shared/engine/attempt';
import { CLEAN_GOOD_SHARE, fermataPause, fermataResumeFrom, fermataStops, timeNotes, windowsFor, type PlayResult } from '../../shared/engine/play';
import type { PedalJudgment, PedalResult } from '../../shared/engine/pedal';
import { hintLimit, lowErrorLimit, WaitSession, type WaitResult } from '../../shared/engine/wait';
import type { RawEvent } from '../../shared/midi';
import { accIn, noteName } from '../../shared/music';
import { performNotes } from '../../shared/perform';
import { measurePass, writtenMeasureNumber } from '../../shared/repeats';
import {
  CLEAN_RUNS_PER_STEP, guidanceFor, isGuidedScore, ladderComplete, ladderTempo, LADDER, NAMES_OFF_FROM_IDX, passageKey, passageSits, passageTempo, stepBackOffer, type AttemptAids,
} from '../../shared/progress';
import {
  beatUnit, buildEvents, handsOf, measureCount, measureLen, measureLength, measureStart, selectNotes, type HandSel, type Score, type ScoreEvent,
} from '../../shared/score';
import { useDocumentTitle } from '../lib/docTitle';
import { api, ApiError, type AttemptListItem, type AttemptOutcome, type LearnResult } from '../api';
import { out, resumeAudio, Scheduler } from '../audio/output';
import { Ladder, noteText, Segmented, Stars } from '../components/bits';
import { instrumentRange } from '../../shared/settings';
import { Keyboard, RangeHint, keyboardRange, type KeyHint } from '../components/Keyboard';
import { ScoreLegend, ScoreView, type ExtraMark, type NoteMark, type ScoreViewHandle } from '../components/ScoreView';
import { scoreMsg } from '../components/ScoreView.i18n';
import { bus } from '../midi/bus';
import { PHONE_QUERY, revealTogether, SHORT_LANDSCAPE_QUERY, useElementHeight, useFocusMode, useLiveElementHeight, useMedia, usePracticeRun, useViewportHeight, useWakeLock } from '../practiceFocus';
import { tipLink } from '../components/Feedback';
import { useCoach } from '../lib/coach';
import { useLang, useT } from '../i18n';
import { useApp } from '../state';
import { practiceMsg } from './Practice.i18n';
import { looksMemorized, nowAdvice, practicePresets, resultActions, type ResultAction } from './practiceFlow';
import { deriveHandPlan } from '../../shared/engine/handPositions';
import { handsContext, HandsBar, lineAt, simViews, StartPositionCard, useHandsSim, useLearnHands } from './practiceHands';
import { handsMsg } from '../components/Hands.i18n';
import { Hands3DPanel, useHands3dOpen, webglAvailable } from '../hands3d/Hands3DPanel';
import { usePianoActions, usePianoNavLock, usePianoRange } from '../pianoNav/registry';
import { startViews } from '../lib/handViews';
import type { EchoChunk } from '../../shared/engine/echo';
import { echoMsg } from './Echo.i18n';
import { startEchoRun, type EchoTurnResult, type EchoView } from './echoRun';
import { EchoBar, EchoChunkControl, EchoResultCard, useEchoChunkBars, type EchoResultState } from './practiceEcho';

/** learn: the app waits; play: an exam run with metronome; echo: "Vor- und Nachspielen" (practice only, see echoRun.ts) */
type Mode = 'learn' | 'play' | 'echo';

const OPTIONS_OPEN_KEY = 'tastentier.ueben.optionen';
const MEMORIZED_HIDDEN_KEY = 'tastentier.ueben.auswendig-ausgeblendet';
/** wide screens keep the options panel open or closed as the learner left it; phones and tablets always start closed */
const WIDE_QUERY = '(min-width: 1181px) and (min-height: 501px)';

function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean): void {
  try {
    if (on) window.localStorage.setItem(key, '1');
    else window.localStorage.removeItem(key);
  } catch {
    /* private mode: not remembered */
  }
}
type Phase = 'idle' | 'countin' | 'running' | 'demo' | 'replay' | 'sim' | 'echo';

interface LocalResult {
  mode: 'learn' | 'play';
  play?: PlayResult;
  learn?: WaitResult & { finished: boolean };
  outcome?: AttemptOutcome;
  tempoPct: number;
  full: boolean;
  aids: AttemptAids;
  /** learn mode: events for which the key marking appeared */
  hintEvents?: number[];
  /** wrong notes with their beat, for the ×-heads in the score */
  extras?: ExtraMark[];
}

const GUIDE_SEEN_KEY = 'tastentier.kurzanleitung.gesehen';

/** Short guide to the practice page: open on the very first visit, collapsed afterwards. */
function QuickGuide({ guided }: { guided: boolean }) {
  const t = useT(practiceMsg);
  const [open, setOpen] = useState(() => {
    try {
      return window.localStorage.getItem(GUIDE_SEEN_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const remember = () => {
    try {
      window.localStorage.setItem(GUIDE_SEEN_KEY, '1');
    } catch {
      /* private mode: the guide simply opens again next time */
    }
  };
  // open on the first visit only: from the next page load on it is collapsed
  useEffect(remember, []);
  return (
    <details className="card quick-guide" open={open} data-testid="quick-guide" data-open={String(open)} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; setOpen(o); if (!o) remember(); }}>
      <summary>{t('guideSummary')}</summary>
      <dl>
        <div><dt>{t('guideLearnTerm')}</dt><dd>{t('guideLearnText')} {guided ? t('guideLearnGuided') : t('guideLearnUnguided')}</dd></div>
        <div><dt>{t('guidePlayTerm')}</dt><dd>{t('guidePlayText')}</dd></div>
        <div><dt>{t('guideDigitsTerm')}</dt><dd>{t('guideDigitsText')}</dd></div>
        <div><dt>{noteText('♩ = 60')}</dt><dd>{t('guideTempoText')}</dd></div>
        <div><dt>{t('guideLadderTerm')}</dt><dd>{t('guideLadderText')}</dd></div>
        <div><dt>{t('guideLoopTerm')}</dt><dd>{t('guideLoopText')}</dd></div>
        <div><dt>{t('guideDemoTerm')}</dt><dd>{t('guideDemoText')}</dd></div>
        <div><dt>{t('guideEchoTerm')}</dt><dd>{t('guideEchoText')}</dd></div>
      </dl>
      <button type="button" className="btn tiny" onClick={(e) => { remember(); setOpen(false); (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; }} data-testid="quick-guide-close">{t('guideClose')}</button>
    </details>
  );
}

/** What the sustain pedal did in a play run, in the beginner tone of the result card. */
function PedalNote({ pedal, barLabel }: { pedal: PedalResult; barLabel: (played: number) => string }) {
  const t = useT(practiceMsg);
  const bars = (j: PedalJudgment) => [...new Set(pedal.spans.filter((x) => x.judgment === j).map((x) => barLabel(x.measure)))].join(', ');
  const judged = pedal.heard || pedal.counts;
  return (
    <p
      className="small" data-testid="pedal-result" data-heard={String(pedal.heard)} data-counts={String(pedal.counts)} data-total={pedal.total} data-ok={pedal.ok}
      data-late={pedal.late} data-early={pedal.early} data-missing={pedal.missing} data-blurred={pedal.blurred} data-failed={String(!!pedal.failed)}
    >
      {!judged ? t('pedalNotHeard') : (
        <>
          {pedal.ok + pedal.late === pedal.total ? t('pedalAllGood', { total: pedal.total }) : t('pedalSummary', { ok: pedal.ok + pedal.late, total: pedal.total })}
          {pedal.late > 0 && t('pedalLate', { n: pedal.late })}
          {pedal.early > 0 && t('pedalEarly', { bars: bars('early') })}
          {pedal.missing > 0 && t('pedalMissing', { bars: bars('missing') })}
          {pedal.blurred > 0 && t('pedalBlurred', { bars: [...new Set(pedal.blurs.map((x) => barLabel(x.measure)))].join(', ') })}
          {pedal.failed && <> {t('pedalFailed')}</>}
        </>
      )}
    </p>
  );
}

function marksFromPlay(r: PlayResult): Record<number, NoteMark> {
  const marks: Record<number, NoteMark> = {};
  for (const n of r.notes) {
    marks[n.idx] = n.judgment === 'verpasst' && n.delta !== undefined ? (n.delta < 0 ? 'frueh' : 'spaet') : n.judgment;
  }
  return marks;
}

export function PracticePage() {
  const { scoreId = '' } = useParams();
  const { findScore } = useApp();
  const t = useT(practiceMsg);
  const score = findScore(scoreId);
  if (!score) {
    return (
      <div className="page narrow">
        <h1>{t('notFoundTitle')}</h1>
        <p className="muted">{t('notFoundText')}</p>
        <Link className="btn" to="/stuecke">{t('toLibrary')}</Link>
      </div>
    );
  }
  return <Practice key={score.id} score={score} />;
}

function Practice({ score }: { score: Score }) {
  const { state, refresh, refreshPlan, toast, celebrate, saveSettings } = useApp();
  const lang = useLang();
  const t = useT(practiceMsg);
  const ts = useT(scoreMsg);
  useDocumentTitle(score.title);
  // the current tip for this piece: from the teacher when there is one, from the learner model otherwise
  const tip = useCoach()?.tips.find((x) => x.scoreId === score.id);
  const [params] = useSearchParams();
  const progress = state.pieces[score.id];
  const settings = state.settings;
  const naming = settings.naming;
  const hands = useMemo(() => handsOf(score), [score]);
  const mCount = useMemo(() => measureCount(score), [score]);
  const info = getCurriculumScore(score.id);
  const baseLesson = lessonForScore(score.id);
  const lesson = baseLesson && localized(baseLesson, lang);
  const guided = isGuidedScore(score.id);
  const guidance = guidanceFor(progress, { guided });
  // presets of plan links, tips and the teacher's "practise now" button (see practicePresets)
  const presets = useMemo(() => practicePresets(params, score), [params, score]);
  const aidsOff = presets.aidsOff;

  const [mode, setMode] = useState<Mode>(() => presets.mode ?? (progress?.learnDone ? 'play' : 'learn'));
  const [handSel, setHandSel] = useState<HandSel>(() => presets.hands ?? 'both');
  const [from, setFrom] = useState(() => presets.loop?.[0] ?? 0);
  const [to, setTo] = useState(() => presets.loop?.[1] ?? mCount - 1);
  const [tempoPct, setTempoPct] = useState(() => presets.tempoPct ?? (progress ? ladderTempo(progress) : LADDER[0]));
  const [metronome, setMetronome] = useState(true);
  const [repeat, setRepeat] = useState(false);
  const [showNames, setShowNames] = useState(guidance.noteNames && !aidsOff);
  const [keyHelp, setKeyHelp] = useState(guidance.keyHighlight && !aidsOff);
  const [backBusy, setBackBusy] = useState(false);
  const [showCounts, setShowCounts] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [marks, setMarks] = useState<Record<number, NoteMark>>({});
  const [hints, setHints] = useState<Record<number, KeyHint>>({});
  const [count, setCount] = useState<string | null>(null);
  const [result, setResult] = useState<LocalResult | null>(null);
  const [history, setHistory] = useState<AttemptListItem[]>([]);
  const [startEpoch, setStartEpoch] = useState<number | null>(null);
  const [learnPos, setLearnPos] = useState({ index: 0, total: 0, wrong: 0 });
  const [moreOpen, setMoreOpenState] = useState(() => window.matchMedia?.(WIDE_QUERY).matches && readFlag(OPTIONS_OPEN_KEY));
  const setMoreOpen = useCallback((next: boolean | ((o: boolean) => boolean)) => {
    setMoreOpenState((o) => {
      const v = typeof next === 'function' ? next(o) : next;
      // remembered only on wide screens, and only when the learner chose it (not when a run closes the panel)
      if (typeof next === 'function' && window.matchMedia?.(WIDE_QUERY).matches) writeFlag(OPTIONS_OPEN_KEY, v);
      return v;
    });
  }, []);
  const [pendingStart, setPendingStart] = useState(false);
  const [memoHidden, setMemoHidden] = useState(() => readFlag(`${MEMORIZED_HIDDEN_KEY}.${score.id}`));
  const scoreCardRef = useRef<HTMLElement>(null);
  const focus = useFocusMode();
  const wakeLock = useWakeLock(true);
  const resultRef = useRef<HTMLElement>(null);
  const controlsRef = useRef<HTMLElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  const viewRef = useRef<ScoreViewHandle>(null);
  const runRef = useRef<{ stop: (submit: boolean) => void } | null>(null);
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  // "Repeat": the pause before the next pass. Cleared on stop, abort and unmount – a timer that outlives the page
  // would start a run nobody sees, and record it.
  const repeatTimerRef = useRef(0);
  const mountedRef = useRef(false);
  const clearRepeatTimer = () => {
    window.clearTimeout(repeatTimerRef.current);
    repeatTimerRef.current = 0;
  };
  /** After a completed run (learn or play) and its upload: the next pass, if "Repeat" is still on and the page still open. */
  const scheduleRepeat = useCallback(() => {
    if (!mountedRef.current || !repeatRef.current) return;
    window.clearTimeout(repeatTimerRef.current);
    repeatTimerRef.current = window.setTimeout(() => {
      repeatTimerRef.current = 0;
      if (mountedRef.current && repeatRef.current && !runRef.current) startRef.current();
    }, 900);
  }, []);
  // aids are recorded with every attempt: note names count as used when they were visible at any time during the run
  const showNamesRef = useRef(showNames);
  showNamesRef.current = showNames;
  const namesUsedRef = useRef(false);
  if (showNames) namesUsedRef.current = true;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const startRef = useRef<() => void>(() => {});

  const sel = useMemo(() => ({ hands: hands.length === 1 ? ('both' as HandSel) : handSel, fromMeasure: from, toMeasure: to }), [hands, handSel, from, to]);
  const bpm = (score.tempo * tempoPct) / 100;
  const beatMs = 60_000 / bpm;
  const isFull = from === 0 && to === mCount - 1 && sel.hands === 'both';
  const kbRange = useMemo(() => keyboardRange(score.notes.map((n) => n.pitch), 2, instrumentRange(state.settings)), [score, state.settings]);
  const scorePitches = useMemo(() => score.notes.map((n) => n.pitch), [score]);
  const range = useMemo(() => ({ from, to }), [from, to]);
  /** grips of the whole piece: a learn run much faster than one per second hardly waited for the cursor */
  // ------------------------------------------------------------ hands (learn mode and "Show me")
  const th = useT(handsMsg);
  const handsOn = settings.showHands ?? true;
  const handPlan = useMemo(() => deriveHandPlan(score), [score]);
  const selEvents = useMemo(() => buildEvents(score, sel), [score, sel]);
  const handsCtx = useMemo(() => handsContext(handPlan, selEvents, sel.hands, measureStart(score, from)), [handPlan, selEvents, sel.hands, score, from]);
  const [startCardOpen, setStartCardOpen] = useState(true);
  const fullGrips = useMemo(() => buildEvents(score, { hands: 'both', fromMeasure: 0, toMeasure: mCount - 1 }).length, [score, mCount]);

  const loadHistory = useCallback(() => {
    api.attempts(score.id, 12).then((r) => setHistory(r.attempts), () => {});
  }, [score.id]);
  useEffect(loadHistory, [loadHistory]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      repeatRef.current = false;
      window.clearTimeout(repeatTimerRef.current);
      repeatTimerRef.current = 0;
      runRef.current?.stop(false);
    };
  }, []);
  useEffect(() => {
    if (!repeat) clearRepeatTimer();
  }, [repeat]);

  const submit = useCallback(
    async (local: LocalResult, events: RawEvent[], durationMs: number) => {
      try {
        const outcome = await api.postAttempt({
          clientId: crypto.randomUUID(), scoreId: score.id, mode: local.mode, hands: sel.hands, fromMeasure: sel.fromMeasure, toMeasure: sel.toMeasure,
          tempoPct: local.tempoPct, bpm: (score.tempo * local.tempoPct) / 100, durationMs, events,
          aids: local.aids, latencyMs: local.mode === 'play' ? settings.latencyMs : undefined,
          learn: local.learn && {
            hintEvents: local.hintEvents,
            finished: local.learn.finished, totalEvents: local.learn.totalEvents, totalNotes: local.learn.totalNotes, wrongNotes: local.learn.wrongNotes,
            wrongByMeasure: local.learn.wrongByMeasure, troubleNotes: local.learn.troubleNotes, durationMs: local.learn.durationMs, lowError: local.learn.lowError,
            accuracy: local.learn.accuracy,
          },
        });
        setResult((r) => (r === local ? { ...local, outcome, play: outcome.result.mode === 'play' ? (outcome.result as PlayResult) : local.play } : r));
        celebrate(outcome.newMilestones);
        if (outcome.events.includes('ladderUp')) toast({ kind: 'success', title: t('toastLadderUpTitle'), text: t('toastLadderUpText', { pct: ladderTempo(outcome.progress) }) });
        if (outcome.events.includes('ladderDone')) toast({ kind: 'success', title: t('toastLadderDoneTitle'), text: t('toastLadderDoneText') });
        if (outcome.events.includes('passageReady')) toast({ kind: 'success', title: t('toastPassageReadyTitle'), text: t('toastPassageReadyText') });
        // guidance fades with progress – say so instead of silently removing an aid
        const before = guidanceFor(progressRef.current, { guided });
        const after = guidanceFor(outcome.progress, { guided });
        if (before.noteNames && !after.noteNames && showNamesRef.current) {
          setShowNames(false);
          toast({ kind: 'info', title: t('toastNamesOffTitle'), text: t('toastNamesOffText') });
        }
        if (before.keyHighlight && !after.keyHighlight) {
          setKeyHelp(false);
          toast({ kind: 'info', title: t('toastKeysOffTitle'), text: t('toastKeysOffText') });
        }
        for (const s of ['star1', 'star2', 'star3'] as const) if (outcome.events.includes(s)) toast({ kind: 'success', title: t('toastStars', { stars: '★'.repeat(Number(s.slice(4))), title: score.title }) });
        await refresh();
        void refreshPlan();
        loadHistory();
      } catch (e) {
        // 'queued': kept on this device and sent later (api.ts), not lost
        if (e instanceof ApiError && e.code === 'queued') toast({ kind: 'info', title: t('toastAttemptQueued'), text: e.message });
        else toast({ kind: 'error', title: t('toastAttemptNotSaved'), text: e instanceof Error ? e.message : undefined });
      }
    },
    [score, sel, refresh, refreshPlan, loadHistory, toast, celebrate, settings.latencyMs, guided, t],
  );

  // ------------------------------------------------------------ learn mode
  const startLearn = useCallback(() => {
    const events: ScoreEvent[] = buildEvents(score, sel);
    if (!events.length) {
      toast({ kind: 'info', title: t('toastNoNotes') });
      return;
    }
    const t0 = performance.now();
    const session = new WaitSession(events, t0, { pedals: score.pedals });
    const raw: RawEvent[] = [];
    const localMarks: Record<number, NoteMark> = {};
    let wrongOnCurrent = 0;
    let wrongTimer = 0;
    // The key marking is a delayed aid: it appears after hesitating or after a wrong key (immediately only in unit 1).
    const delay = guidance.keyHintDelayMs;
    const hinted = new Set<number>();
    let hintVisible = false;
    let hintTimer = 0;
    let keyHelpUsed = keyHelpRef.current;
    namesUsedRef.current = showNamesRef.current;
    const showNext = (flash?: number) => {
      const next: Record<number, KeyHint> = {};
      if (keyHelpRef.current && hintVisible && !session.finished) {
        keyHelpUsed = true;
        hinted.add(session.index);
        for (const p of session.missing) next[p] = 'next';
      }
      if (flash !== undefined) next[flash] = 'wrong';
      setHints(next);
    };
    const armHint = () => {
      window.clearTimeout(hintTimer);
      hintVisible = delay === 0;
      if (delay > 0) {
        hintTimer = window.setTimeout(() => {
          hintVisible = true;
          showNext();
        }, delay);
      }
    };
    armHint();
    setMarks({});
    setResult(null);
    setEchoResult(null);
    setStartCardOpen(false);
    setPhase('running');
    setLearnPos({ index: 0, total: events.length, wrong: 0 });
    viewRef.current?.setCursor(events[0].start);
    showNext();

    const finish = (finished: boolean) => {
      off();
      window.clearTimeout(wrongTimer);
      window.clearTimeout(hintTimer);
      runRef.current = null;
      setPhase('idle');
      setHints({});
      viewRef.current?.setCursor(null);
      const r = session.result();
      if (!finished && raw.length === 0) return;
      const aids: AttemptAids = { noteNames: namesUsedRef.current, keyHighlight: keyHelpUsed, metronome: false, hintsShown: hinted.size, hintDelayMs: keyHelpUsed ? delay : null };
      const local: LocalResult = { mode: 'learn', learn: { ...r, finished }, tempoPct: 100, full: isFull, aids, hintEvents: [...hinted] };
      setResult(local);
      // "Repeat" in learn mode: a finished run starts the next one (a cancelled one does not)
      void submit(local, raw, performance.now() - t0).then(() => finished && scheduleRepeat());
    };

    const off = bus.subscribe((e) => {
      const t = Math.round((e.t - t0) * 10) / 10;
      if (e.type === 'cc') {
        raw.push([t, 2, e.cc, e.value]);
        if (e.cc === 64) session.pedal(e.value >= 64, e.t);
        return;
      }
      if (e.type === 'off') {
        raw.push([t, 0, e.pitch, 0]);
        // a fermata was let go: only now the wait for the next grip (and its key hint) begins
        if (session.noteOff(e.pitch, e.t)) {
          armHint();
          showNext();
        }
        return;
      }
      raw.push([t, 1, e.pitch, e.vel]);
      const step = session.noteOn(e.pitch, e.t);
      if (step.wrong) {
        wrongOnCurrent++;
        setLearnPos((p) => ({ ...p, wrong: p.wrong + 1 }));
        // a wrong key shows where the right one is
        hintVisible = true;
        window.clearTimeout(hintTimer);
        showNext(e.pitch);
        window.clearTimeout(wrongTimer);
        wrongTimer = window.setTimeout(() => showNext(), 450);
        return;
      }
      if (step.completed !== undefined) {
        for (const n of events[step.completed].notes) localMarks[n.idx] = wrongOnCurrent > 0 ? 'trouble' : 'done';
        wrongOnCurrent = 0;
        setMarks({ ...localMarks });
        setLearnPos((p) => ({ ...p, index: session.index }));
        if (step.finished) {
          finish(true);
          return;
        }
        viewRef.current?.setCursor(session.current!.start);
        if (session.holdingFermata) {
          // hold the fermata as long as you like: no key hint while it sounds
          window.clearTimeout(hintTimer);
          hintVisible = false;
        } else armHint();
      }
      showNext();
    });
    runRef.current = { stop: (doSubmit) => (doSubmit ? finish(false) : (off(), window.clearTimeout(wrongTimer), window.clearTimeout(hintTimer), (runRef.current = null))) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [score, sel, isFull, submit, scheduleRepeat, toast, guidance.keyHintDelayMs, t]);

  const keyHelpRef = useRef(keyHelp);
  keyHelpRef.current = keyHelp;

  // ------------------------------------------------------------ play mode
  const startPlay = useCallback(() => {
    const expected = selectNotes(score, sel);
    if (!expected.length) {
      toast({ kind: 'info', title: t('toastNoNotes') });
      return;
    }
    resumeAudio();
    const mLen = measureLen(score);
    const unit = beatUnit(score);
    const origin = measureStart(score, from);
    const end = measureStart(score, to) + measureLength(score, to);
    const pickup = from === 0 ? score.pickup ?? 0 : 0;
    // one full measure of count-in; with a pickup the count runs on into the incomplete measure
    const lead = mLen + (pickup > 0 ? mLen - pickup : 0);
    const startPerf = performance.now() + 350 + lead * beatMs;
    const latency = settings.latencyMs;
    const raw: RawEvent[] = [];
    const scheduler = new Scheduler();
    const downbeatOffset = pickup > 0 ? pickup : 0; // beats from origin to the first full bar line

    // Fermatas: metronome and cursor wait at the written end of a fermata until the next key is played (at most
    // `maxPauseMs`), then go on from there – the same rule the scoring uses (engine/play.ts `fermataTimeline`).
    // A fermata at the end of the selection rings out: the recording runs one written value longer.
    const stops = fermataStops(timeNotes(expected, beatMs, origin), beatMs);
    const waits = stops.filter((x) => !x.final);
    const ringOut = Math.max(Math.min(700, beatMs), ...stops.filter((x) => x.final).map((x) => x.end - x.onset));
    const win = windowsFor(beatMs);
    let shift = 0; // ms of fermata pauses so far
    let waitIdx = 0; // next fermata to wait at
    let finished = false;
    const endPerf = () => startPerf + shift + (end - origin) * beatMs + ringOut;
    const segmentEnd = () => (waitIdx < waits.length ? waits[waitIdx].end / beatMs : end - origin);

    /** metronome clicks on the beat grid from `fromB` up to (excluding) `toB`, beats relative to origin */
    const scheduleBeats = (fromB: number, toB: number) => {
      const first = Math.ceil((fromB + lead) / unit - 1e-6);
      for (let k = Math.max(0, first); -lead + k * unit < toB - 1e-6; k++) {
        const b = -lead + k * unit;
        const rel = b - downbeatOffset;
        const inBar = ((rel % mLen) + mLen) % mLen;
        const accent = inBar < 1e-6 || mLen - inBar < 1e-6;
        const at = startPerf + shift + b * beatMs;
        if (b < 0) {
          const beatNo = Math.round(inBar / unit) + 1;
          scheduler.add(at, (when) => {
            out.click(accent, when);
            window.setTimeout(() => setCount(String(beatNo)), Math.max(0, when - performance.now()));
          });
        } else if (metronome && at > performance.now() + 15) {
          scheduler.add(at, (when) => out.click(accent, when));
        }
      }
    };
    scheduleBeats(-lead, segmentEnd());
    /** the music goes on after the fermata `waitIdx`: by a key at `tRel` (ms, played timeline) or after the longest pause */
    const resume = (tRel: number | null) => {
      const stop = waits[waitIdx];
      const fromB = stop.end / beatMs;
      shift += tRel === null ? stop.maxPauseMs : fermataPause(stop, shift, tRel);
      waitIdx++;
      if (!finished) scheduleBeats(fromB, segmentEnd());
    };

    namesUsedRef.current = showNamesRef.current;
    setMarks({});
    setResult(null);
    setEchoResult(null);
    setHints({});
    setPhase('countin');
    setStartEpoch(performance.timeOrigin + startPerf);
    viewRef.current?.setCursor(origin);

    let raf = 0;
    let started = false;
    const frame = () => {
      const now = performance.now();
      if (now >= startPerf && !started) {
        started = true;
        setPhase('running');
        setCount(null);
      }
      // the cursor stands still at a fermata until the music goes on
      const beat = origin + Math.min(Math.max(0, now - startPerf - shift) / beatMs, segmentEnd());
      viewRef.current?.setCursor(Math.min(beat, end - 0.001));
      if (tick()) return;
      raf = requestAnimationFrame(frame);
    };
    /** fermata timeout and end of the run; true when the run ended */
    const tick = () => {
      const now = performance.now();
      if (waitIdx < waits.length && now - startPerf - latency > waits[waitIdx].end + shift + waits[waitIdx].maxPauseMs) resume(null);
      // never while waiting at a fermata: the pause ends (by a key or the timeout) before the music does
      if (waitIdx >= waits.length && now >= endPerf()) {
        finish(true);
        return true;
      }
      return false;
    };
    // timers keep the run alive when the tab is throttled; rAF only moves the cursor
    const endTimer = window.setInterval(tick, 50);

    const off = bus.subscribe((e) => {
      const t = Math.round((e.t - startPerf - latency) * 10) / 10;
      if (e.type === 'on') {
        raw.push([t, 1, e.pitch, e.vel]);
        if (waitIdx < waits.length && t >= fermataResumeFrom(waits[waitIdx], shift, win)) resume(t);
      } else if (e.type === 'off') raw.push([t, 0, e.pitch, 0]);
      else raw.push([t, 2, e.cc, e.value]);
    });

    const cleanup = () => {
      finished = true;
      off();
      cancelAnimationFrame(raf);
      window.clearInterval(endTimer);
      scheduler.stop();
      runRef.current = null;
      setCount(null);
      setStartEpoch(null);
      viewRef.current?.setCursor(null);
    };
    const finish = (complete: boolean) => {
      if (finished) return;
      cleanup();
      setPhase('idle');
      if (!complete) return;
      const play = scoreAttempt(score, { ...sel, bpm }, raw, { pedal: settings.pedalMode });
      const aids: AttemptAids = { noteNames: namesUsedRef.current, keyHighlight: false, metronome, hintsShown: 0, hintDelayMs: null };
      const local: LocalResult = {
        mode: 'play', play, tempoPct, full: isFull, aids,
        extras: play.extras.filter((x) => !x.ghost).map((x) => ({ pitch: x.pitch, beat: origin + x.t / beatMs })),
      };
      setMarks(marksFromPlay(play));
      setResult(local);
      void submit(local, raw, performance.now() - (startPerf - lead * beatMs)).then(scheduleRepeat);
    };
    runRef.current = { stop: () => finish(false) };
    raf = requestAnimationFrame(frame);
  }, [score, sel, from, to, beatMs, bpm, tempoPct, metronome, settings.latencyMs, settings.pedalMode, isFull, submit, scheduleRepeat, toast, t]);

  // ------------------------------------------------------------ demo and replay
  const [demoClock, setDemoClock] = useState<{ startPerf: number; beatMs: number; origin: number } | null>(null);
  const playback = useCallback(
    (kind: 'demo' | 'replay', events: { t: number; on: boolean; pitch: number; vel: number }[], pbBeatMs: number, origin: number, end: number, lead = 0) => {
      resumeAudio();
      const scheduler = new Scheduler();
      const startPerf = performance.now() + 250 + lead;
      // the 3D hands play along with "Listen" (not with the replay of a recording: that is not the written music)
      if (kind === 'demo') setDemoClock({ startPerf, beatMs: pbBeatMs, origin });
      for (const ev of events) {
        scheduler.add(startPerf + ev.t, (when) => (ev.on ? out.noteOn(ev.pitch, ev.vel, when) : out.noteOff(ev.pitch, when)));
      }
      const endPerf = startPerf + (end - origin) * pbBeatMs + 300;
      let raf = 0;
      const frame = () => {
        const now = performance.now();
        viewRef.current?.setCursor(Math.min(end - 0.001, origin + Math.max(0, now - startPerf) / pbBeatMs));
        if (now >= endPerf) return stop();
        raf = requestAnimationFrame(frame);
      };
      const timer = window.setTimeout(() => stop(), endPerf - performance.now() + 50);
      const stop = () => {
        cancelAnimationFrame(raf);
        window.clearTimeout(timer);
        scheduler.stop();
        out.allOff();
        runRef.current = null;
        setPhase('idle');
        setDemoClock(null);
        viewRef.current?.setCursor(null);
      };
      runRef.current = { stop };
      setPhase(kind);
      raf = requestAnimationFrame(frame);
    },
    [],
  );

  const startDemo = () => {
    const notes = selectNotes(score, sel);
    const origin = measureStart(score, from);
    const end = measureStart(score, to) + measureLength(score, to);
    const actions = performNotes(notes, { beatMs, originBeat: origin, velocity: (n) => (n.hand === 'L' ? 62 : 76) });
    setMarks({});
    playback('demo', actions.map((a) => ({ t: a.t, on: a.kind === 'on', pitch: a.pitch, vel: a.vel })), beatMs, origin, end);
  };

  const replay = async (a: AttemptListItem) => {
    try {
      const full = await api.attempt(a.id);
      const pbBeat = 60_000 / a.bpm;
      setFrom(a.fromMeasure);
      setTo(a.toMeasure);
      if (a.mode === 'play') setMarks(marksFromPlay(full.result as PlayResult));
      else setMarks({});
      const origin = measureStart(score, a.fromMeasure);
      const end = a.mode === 'play' ? measureStart(score, a.toMeasure) + measureLength(score, a.toMeasure) : origin + Math.max(1, (full.events.at(-1)?.[0] ?? 0) / pbBeat);
      const evs = full.events.filter((e) => e[1] !== 2).map((e) => ({ t: e[0], on: e[1] === 1, pitch: e[2], vel: e[3] }));
      const lead = Math.max(0, -Math.min(0, ...evs.map((e) => e.t)));
      playback('replay', evs, pbBeat, origin, end, lead);
    } catch (e) {
      toast({ kind: 'error', title: t('toastReplayUnavailable'), text: e instanceof Error ? e.message : undefined });
    }
  };

  const sim = useHandsSim(handsCtx, score.tempo, (beat) => viewRef.current?.setCursor(beat), () => {
    // the learner started playing: the demonstration has stepped aside
    runRef.current = null;
    viewRef.current?.setCursor(null);
    setPhase('idle');
  });
  const stopSim = sim.stop;
  const startSim = () => {
    if (runRef.current || !selEvents.length) return;
    setMarks({});
    setStartCardOpen(false);
    sim.start();
    setPhase('sim');
    runRef.current = {
      stop: () => {
        stopSim();
        runRef.current = null;
        viewRef.current?.setCursor(null);
      },
    };
  };
  const closeSim = () => {
    runRef.current?.stop(false);
    setPhase('idle');
  };

  // ------------------------------------------------------------ echo ("Vor- und Nachspielen")
  // The app plays a chunk, the learner plays it back in the next bar(s), over one continuous metronome (echoRun.ts).
  // Practice only: recorded as an echo run, never as an attempt – the ladder, stars and streaks stay untouched.
  const te = useT(echoMsg);
  const [chunkBars, setChunkBars] = useEchoChunkBars();
  const [echoView, setEchoView] = useState<EchoView | null>(null);
  const [echoPlay, setEchoPlay] = useState<{ startPerf: number; beatMs: number; origin: number; chunk: EchoChunk } | null>(null);
  const [echoLast, setEchoLast] = useState<EchoTurnResult | null>(null);
  const [echoExtras, setEchoExtras] = useState<ExtraMark[]>([]);
  const [echoResult, setEchoResult] = useState<EchoResultState | null>(null);
  const startEcho = useCallback(() => {
    const clientId = crypto.randomUUID();
    const runSel = sel;
    const runTempo = tempoPct;
    const runBpm = bpm;
    const latencyMs = settings.latencyMs;
    const noteIdx = (c: { from: number; to: number }) => new Set(selectNotes(score, { hands: runSel.hands, fromMeasure: c.from, toMeasure: c.to }).map((n) => n.idx));
    let seenSeq = -1;
    const run = startEchoRun({ score, hands: runSel.hands, from: runSel.fromMeasure, to: runSel.toMeasure, chunkBars, beatMs, latencyMs }, {
      onView: (v) => {
        setEchoView(v);
        if (v.seq === seenSeq) return;
        seenSeq = v.seq;
        // the learner's turn: the marks of the last try of this chunk make room; the final pass starts on clean music
        if (v.turn === 'user' && !v.final) {
          const idx = noteIdx(v.chunk);
          setMarks((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !idx.has(Number(k)))));
          setEchoExtras((x) => x.filter((e) => e.faint));
        }
        if (v.turn === 'cue') {
          setMarks({});
          setEchoExtras([]);
        }
      },
      onAppPlay: (p) => {
        setEchoPlay(p);
        if (p) setEchoExtras((x) => x.filter((e) => !e.faint));
      },
      onTurnResult: (r) => {
        setEchoLast(r);
        setMarks((m) => ({ ...m, ...marksFromPlay(r.play) }));
        setEchoExtras((x) => [...x.filter((e) => e.faint), ...r.play.extras.filter((e) => !e.ghost).map((e) => ({ pitch: e.pitch, beat: r.chunk.origin + e.t / beatMs }))]);
      },
      // keys while the app plays: not scored, drawn faintly where they fell
      onIgnored: (x) => setEchoExtras((xs) => [...xs, { ...x, faint: true }].slice(-24)),
      onCursor: (b) => viewRef.current?.setCursor(b),
      onEnd: (summary) => {
        runRef.current = null;
        setPhase('idle');
        setEchoView(null);
        setEchoPlay(null);
        setEchoLast(null);
        setEchoExtras((x) => x.filter((e) => !e.faint));
        const state: EchoResultState = { summary, saved: false };
        setEchoResult(state);
        // nothing played back yet (stopped during the count-in or the first demo): nothing to record
        if (!summary.chunks.some((c) => c.tries > 0)) return;
        api.postEchoRun({
          clientId, scoreId: score.id, hands: runSel.hands, fromMeasure: runSel.fromMeasure, toMeasure: runSel.toMeasure, chunkBars, tempoPct: runTempo, bpm: runBpm,
          durationMs: summary.durationMs, completed: summary.completed, latencyMs, chunks: summary.chunks.map(({ from: f, to: e, tries, right }) => ({ from: f, to: e, tries, right })),
          finalEvents: summary.final?.events,
        }).then(
          () => {
            if (!mountedRef.current) return;
            setEchoResult((r) => (r === state ? { ...state, saved: true } : r));
            void refresh();
          },
          (e) => {
            if (e instanceof ApiError && e.code === 'queued') toast({ kind: 'info', title: t('toastAttemptQueued'), text: e.message });
            else toast({ kind: 'error', title: t('toastAttemptNotSaved'), text: e instanceof Error ? e.message : undefined });
          },
        );
      },
    });
    if (!run) {
      toast({ kind: 'info', title: t('toastNoNotes') });
      return;
    }
    setResult(null);
    setEchoResult(null);
    setHints({});
    setStartCardOpen(false);
    setPhase('echo');
    runRef.current = { stop: run.stop };
  }, [score, sel, tempoPct, bpm, beatMs, chunkBars, settings.latencyMs, refresh, toast, t]);
  const echoChunkLabel = (c: { from: number; to: number }) => barRangeLabel(c.from, c.to);

  const start = () => {
    if (runRef.current) return;
    if (mode === 'learn') startLearn();
    else if (mode === 'echo') startEcho();
    else startPlay();
  };
  startRef.current = start;
  const stop = () => {
    setRepeat(false);
    clearRepeatTimer();
    // a learn run with notes and an echo run with turns are kept (the echo run as practice time only)
    runRef.current?.stop((mode === 'learn' && phase === 'running') || phase === 'echo');
    if ((phase !== 'running' || mode !== 'learn') && phase !== 'echo') setPhase('idle');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
 const el = e.target as HTMLElement;
      // the simulation: space pauses, the arrow keys go grip by grip, Escape ends it
      if (phase === 'sim' && sim.transport && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) {
        if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
          e.preventDefault();
          sim.transport.step(e.code === 'ArrowLeft' ? -1 : 1);
          return;
        }
        if (e.code === 'Escape') {
          closeSim();
          return;
        }
        if (e.code === 'Space' && el.tagName !== 'BUTTON') {
          e.preventDefault();
          sim.transport.toggle();
          return;
        }
      }
      // echo: Escape ends the run (like the stop button)
      if (phase === 'echo' && e.code === 'Escape') {
        e.preventDefault();
        stop();
        return;
      }
      if (e.code !== 'Space' || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(el.tagName)) return;
      e.preventDefault();
      if (runRef.current) stop();
      else start();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const busy = phase !== 'idle';
  // the 3D hands (default) take the place of the 2D hands on the keyboard; folded away, switched off, without WebGL
  // or on a phone lying on its side (no room) the 2D hands are drawn as before
  const noRoomFor3d = useMedia(SHORT_LANDSCAPE_QUERY);
  const [hands3dOpen, setHands3dOpen] = useHands3dOpen();
  const [hands3dFailed, setHands3dFailed] = useState(false);
  const hands3dPanel = handsOn && (settings.hands3d ?? true) && !noRoomFor3d && !hands3dFailed && (mode === 'learn' || mode === 'echo' || !!sim.state || phase === 'demo') && handsCtx.hands.length > 0 && webglAvailable();
  // echo: the hands show the chunk of the turn – they play it with the app, and wait in its start position while the
  // learner plays it back
  const echoChunk = phase === 'echo' ? echoPlay?.chunk ?? echoView?.chunk ?? null : null;
  const echoFrom = echoChunk?.from ?? -1;
  const echoTo = echoChunk?.to ?? -1;
  const echoCtx = useMemo(
    () => (echoFrom < 0 ? null : handsContext(handPlan, buildEvents(score, { hands: sel.hands, fromMeasure: echoFrom, toMeasure: echoTo }), sel.hands, measureStart(score, echoFrom))),
    [echoFrom, echoTo, handPlan, score, sel.hands],
  );
  const hands3d = hands3dPanel && hands3dOpen;
  const learn3d = useMemo(() => ({ index: learnPos.index, running: phase === 'running' && mode === 'learn' }), [learnPos.index, phase, mode]);
  // wide screens: the panel stands on its own above the keyboard and stays in view during a run (hands3d.css);
  // phones and tablets: it is part of the keyboard block, which sticks to the bottom there anyway
  const hands3dAside = useMedia(WIDE_QUERY);
  const hands3dView = hands3dPanel && (
    <Hands3DPanel
      open={hands3dOpen} onOpen={setHands3dOpen} ctx={echoCtx ?? handsCtx} learn={learn3d} sim={sim.state}
      beatSeconds={60 / ((score.tempo * (sim.state?.speed ?? 100)) / 100)} play={phase === 'echo' ? echoPlay : demoClock} tone={settings.handTone ?? 'tone3'}
      middleC={naming === 'de' ? 'c¹' : 'C4'} onFail={() => setHands3dFailed(true)}
    />
  );
  // wide screens: the open 3D panel and the line above it form the dock; without it the keyboard block (with the 2D
  // hands and the same line) is the dock. During a run it sticks to the bottom (hands3d.css, styles-practice.css) and
  // the music's cursor keeps clear of its measured height.
  const dock3d = hands3dAside && hands3d;
  const dockH = useLiveElementHeight(pageRef, hands3dAside ? (dock3d ? '.practice > .practice-dock' : '.practice > .keyboard-wrap') : null, `${dock3d}|${mode}|${phase}|${!!sim.state}`);
  const learnHands = useLearnHands(handsOn && mode === 'learn' ? handsCtx : null, learnPos.index, phase === 'running' && mode === 'learn');
  // phones: no app chrome during a run (styles-phone.css); in landscape one system fills the height
  usePracticeRun(busy);
  useEffect(() => {
    if (busy) setMoreOpen(false);
    else if (window.matchMedia?.(WIDE_QUERY).matches && readFlag(OPTIONS_OPEN_KEY)) setMoreOpen(true);
  }, [busy, setMoreOpen]);
  const isPhone = useMedia(PHONE_QUERY);
  // a button under the result sets up the next run and starts it once the new settings are rendered
  useEffect(() => {
    if (!pendingStart) return;
    setPendingStart(false);
    if (runRef.current) return;
    // the music (and, on wide screens, the controls with the stop button) back in view
    (isPhone ? scoreCardRef.current : controlsRef.current)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    startRef.current();
  }, [pendingStart, isPhone]);
  const runAction = (a: ResultAction) => {
    if (busy || a.kind === 'plan') return;
    if (a.kind === 'play') setMode('play');
    if (a.kind === 'noNames') setShowNames(false);
    if (a.kind === 'whole') {
      setFrom(0);
      setTo(mCount - 1);
      setHandSel('both');
    }
    if (a.kind !== 'again' || mode === 'play') setTempoPct(a.tempo);
    setPendingStart(true);
  };
  const shortLandscape = useMedia(SHORT_LANDSCAPE_QUERY);
  const vh = useViewportHeight();
  const keysH = useElementHeight(pageRef, '.practice > .keyboard-wrap .keyboard-scroll');
  // a fresh result should be in view without hunting for it (no-op when it already is)
  useEffect(() => {
    if ((result || echoResult) && !busy) revealTogether(resultRef.current, controlsRef.current);
  }, [result, echoResult, busy]);
  const measureOptions = Array.from({ length: mCount }, (_, i) => i);
  // the mascot in the corner reacts to results and keeps time while the piece is played (src/web/mascot)
  usePracticeMascot({ phase, mode, beatMs, startEpoch, result });

  // what the floating chat sends along: the piece, the loop, the tempo and the last result (wrong keys per bar)
  const { pathname } = useLocation();
  const lastSummary = useMemo<PracticeResultSummary | null>(() => {
    if (!result) return null;
    const written = (m: number) => writtenMeasureNumber(score, m);
    if (result.play) {
      const p = result.play;
      return {
        mode: 'play', notes: p.totalNotes, wrong: p.wrongNotes, missed: p.counts.verpasst, clean: p.clean, tempoPct: result.tempoPct,
        wrongPerBar: wrongPerBar(p.measures.map((m) => [m.measure, m.wrong] as [number, number]), written),
      };
    }
    if (result.learn) {
      const l = result.learn;
      return {
        mode: 'learn', notes: l.totalNotes, wrong: l.wrongNotes, clean: l.lowError && l.finished,
        wrongPerBar: wrongPerBar(Object.entries(l.wrongByMeasure).map(([m, n]) => [Number(m), n] as [number, number]), written),
      };
    }
    return null;
  }, [result, score]);
  usePublishPageContext(
    practiceContext({
      route: pathname, scoreId: score.id, title: score.title, mode, hands: sel.hands,
      bars: from === 0 && to === mCount - 1 ? null : { from: writtenMeasureNumber(score, from), to: writtenMeasureNumber(score, to) },
      tempoPct, lesson: lesson ? { id: lesson.id, title: lesson.title } : null, last: lastSummary,
    }),
  );

  const play = result?.play;
  const learn = result?.learn;
  const outcome = result?.outcome;
  const learnOut = outcome?.result.mode === 'learn' ? (outcome.result as LearnResult) : undefined;
  const step = progress ? ladderTempo(progress) : LADDER[0];
  const passage = isFull ? undefined : progress?.passages?.[passageKey(sel.hands, from, to)];
  const passageStep = passageTempo(passage, progress);
  const passageDone = !!passage && passage.ladderIdx >= LADDER.length;
  const hasDynamics = !!score.dynamics?.length;
  const goodPct = Math.round(CLEAN_GOOD_SHARE * 100);
  const evenness = (std: number) => t(std < 8 ? 'evenVery' : std < 15 ? 'even' : 'uneven');
  // Written bar number of a played measure; repeated bars say which pass it is.
  const barLabel = (played: number) => {
    const n = writtenMeasureNumber(score, played);
    const pass = measurePass(score, played);
    return pass === 1 ? String(n) : pass === 2 ? t('barRepeat', { n }) : t('barPass', { n, pass });
  };
  const barRangeLabel = (a: number, b: number) => (a === b ? t('barOne', { a: barLabel(a) }) : t('barRange', { a: barLabel(a), b: barLabel(b) }));
  const loopLabel = `${sel.hands === 'R' ? t('loopRightHand') : sel.hands === 'L' ? t('loopLeftHand') : ''}${barRangeLabel(from, to)}`;
  const playNow = nowAdvice({ mode: mode === 'echo' ? 'play' : mode, progress, guided, full: isFull, tempoPct });
  const now = mode === 'echo' ? { key: 'nowEcho' as const, pct: tempoPct, n: chunkBars } : playNow;
  const nowText = mode === 'echo' ? t('nowEcho', { bars: te('chunkBarsShort', { n: chunkBars }), pct: tempoPct }) : t(playNow.key, { pct: playNow.pct, n: playNow.n, label: loopLabel });
  const resultClean = play ? play.clean : !!learn?.lowError;
  const actions = result
    ? resultActions({
      mode: result.mode, wrong: learn?.wrongNotes ?? 0, clean: resultClean, finished: learn ? learn.finished : true, full: result.full,
      tempoPct: result.mode === 'play' ? result.tempoPct : tempoPct, progress: outcome?.progress, events: outcome?.events ?? [],
    })
    : [];
  const actionLabel = (a: ResultAction) =>
    a.kind === 'plan' ? t('actPlan')
    : a.kind === 'again' ? (result?.mode === 'play' ? t('actAgainAt', { pct: a.tempo }) : t('actAgain'))
    : a.kind === 'play' ? t('actPlay', { pct: a.tempo })
    : a.kind === 'tempo' ? t('actTempo', { pct: a.tempo })
    : a.kind === 'slower' ? t('actSlower', { pct: a.tempo })
    : a.kind === 'noNames' ? t('actNoNames')
    : t('actWhole');
  // piano navigation: C = the first result button, or Start; D = "Show me", E = learn ⇄ play; while a run, "Listen"
  // or "Show me" is going on the commands are locked, and holding the leader aborts it. Unlike the cancel button
  // (which keeps a learn run that has notes, as an unfinished attempt) this abort throws the run away: nothing is
  // saved, nothing changes in the progress.
  const navigate = useNavigate();
  const abortRun = () => {
    setRepeat(false);
    clearRepeatTimer();
    if (phase === 'sim') return closeSim();
    runRef.current?.stop(false);
    setPhase('idle');
    setHints({});
    setCount(null);
    viewRef.current?.setCursor(null);
    if (phase === 'running' && mode === 'learn') setMarks({});
    if (phase === 'echo') {
      // thrown away: no result, no marks, nothing recorded
      setEchoView(null);
      setEchoPlay(null);
      setEchoLast(null);
      setEchoExtras([]);
      setMarks({});
    }
  };
  usePianoNavLock(phase !== 'idle', abortRun);
  usePianoRange(scorePitches);
  const firstAction = result && phase === 'idle' ? actions[0] : undefined;
  const canSimulate = handsOn && phase === 'idle' && selEvents.length > 0;
  usePianoActions({
    main: phase !== 'idle' ? null
      : firstAction ? { label: actionLabel(firstAction), run: () => (firstAction.kind === 'plan' ? navigate('/') : runAction(firstAction)) }
      : { label: t(mode === 'learn' ? 'startLearn' : mode === 'echo' ? 'startEcho' : 'startPlay'), run: start },
    keyD: canSimulate && mode === 'learn' ? { label: th('simulate'), run: startSim } : null,
    keyE: phase === 'idle' ? { label: t(mode === 'play' ? 'switchToLearn' : 'switchToPlay'), run: () => setMode((m) => (m === 'play' ? 'learn' : 'play')) } : null,
  });
  const resultButtons = result && phase === 'idle' && (
    <div className="result-actions" data-testid="result-actions">
      {actions.map((a, i) =>
        a.kind === 'plan' ? (
          <Link key={a.kind} className={`btn${i === 0 ? ' primary' : ' quiet'}`} to="/" data-testid="result-action-plan" data-primary={String(i === 0)}>{actionLabel(a)}</Link>
        ) : (
          <button key={a.kind} type="button" className={`btn${i === 0 ? ' primary' : ''}`} onClick={() => runAction(a)} data-testid={`result-action-${a.kind}`} data-primary={String(i === 0)} data-tempo={a.tempo}>
            {actionLabel(a)}
          </button>
        ),
      )}
    </div>
  );
  // played from memory? then steer gently towards reading (only a suggestion; nothing is reset)
  const memorized = !!result && result.full && resultClean && !memoHidden && looksMemorized(outcome?.progress ?? progress, history, fullGrips);
  const hideMemorized = () => {
    writeFlag(`${MEMORIZED_HIDDEN_KEY}.${score.id}`, true);
    setMemoHidden(true);
  };
  const memorizedNudge = memorized && (
    <aside className="memorized-nudge" data-testid="memorized-nudge">
      <p><strong>{t('memoTitle')}</strong> {t('memoText')}</p>
      <div className="memorized-actions">
        {(showNames || keyHelp) && (
          <button type="button" className="btn tiny" onClick={() => { setShowNames(false); setKeyHelp(false); }} data-testid="memorized-aids-off">{t('memoAidsOff')}</button>
        )}
        <Link className="btn tiny" to="/trainer/noten" data-testid="memorized-reading">{t('memoReading')}</Link>
        <Link className="btn tiny" to="/trainer/blattspiel" data-testid="memorized-sightread">{t('memoSightread')}</Link>
        <button type="button" className="btn tiny quiet" onClick={hideMemorized} data-testid="memorized-hide">{t('memoHide')}</button>
      </div>
    </aside>
  );
  const doStepBack = async () => {
    setBackBusy(true);
    try {
      const r = await api.stepBack(score.id);
      setTempoPct(ladderTempo(r.progress));
      toast({ kind: 'info', title: t('toastStepBackTitle', { pct: ladderTempo(r.progress) }), text: t('toastStepBackText') });
      await refresh();
      void refreshPlan();
    } catch (e) {
      toast({ kind: 'error', title: t('toastNotSaved'), text: e instanceof Error ? e.message : undefined });
    } finally {
      setBackBusy(false);
    }
  };

  // the hands block: the start position card, the line above the hands and, on wide screens, the dock with the 3D
  // hands (layout only; see practiceHands.tsx)
  const startCard = handsOn && mode === 'learn' && phase === 'idle' && startCardOpen && (
    <StartPositionCard ctx={handsCtx} score={score} naming={naming} onClose={() => setStartCardOpen(false)} figure={!hands3dAside} />
  );
  const handsBar = phase === 'echo' && echoView ? <EchoBar view={echoView} last={echoLast} chunkLabel={echoChunkLabel} /> : (mode === 'learn' || !!sim.state) && (
    <HandsBar
      enabled={handsOn} onToggle={() => void saveSettings({ showHands: !handsOn })}
      line={sim.state ? lineAt(handsCtx, sim.state.index, th, naming, score.keySig) : lineAt(handsCtx, phase === 'running' ? learnPos.index : 0, th, naming, score.keySig)}
      canSimulate={canSimulate} onSimulate={startSim} sim={sim} onSimClose={closeSim}
      onStartCard={phase === 'idle' ? () => setStartCardOpen(true) : undefined} startCardOpen={startCardOpen}
    />
  );

  return (
    <div
      ref={pageRef}
      className={`page practice${focus.active ? ' focus' : ''}`}
      data-testid="practice"
      data-phase={phase}
      data-mode={mode}
      data-start-epoch={startEpoch ?? ''}
      data-beat-ms={beatMs}
      data-score={score.id}
      data-focus={String(focus.active)}
      data-echo-turn={echoView?.turn ?? ''}
      data-echo-seq={echoView?.seq ?? ''}
      data-echo-from={echoView?.chunk.from ?? ''}
      data-echo-to={echoView?.chunk.to ?? ''}
      data-echo-attempt={echoView?.attempt ?? ''}
      data-echo-final={echoView ? String(echoView.final) : ''}
      data-echo-user-epoch={echoView?.userEpoch ?? ''}
      data-echo-verdict={echoLast?.verdict ?? ''}
      data-wake-lock={wakeLock}
      style={hands3dAside && dockH ? ({ '--run-dock-clear': dockH + 16 } as CSSProperties) : undefined}
    >
      <header className="practice-head">
        <div>
          <div className="crumbs">
            {lesson ? <Link to={`/lernpfad/${lesson.id}`}>{lesson.title}</Link> : <Link to="/stuecke">{t('crumbPieces')}</Link>}
          </div>
          <h1>{score.title}</h1>
          <p className="muted small">
            {score.composer ? `${score.composer} · ` : ''}
            {noteText(t('headMeta', { beats: score.timeSig[0], unit: score.timeSig[1], tempo: score.tempo }))}
            {info ? ` · ${scoreKindLabel(info.kind, lang)}` : ''}
          </p>
        </div>
        <div className="practice-status">
          <Stars n={progress?.stars ?? 0} size={24} />
          <Ladder progress={progress} />
        </div>
      </header>
      {tip && (
        <aside className="piece-tip" data-testid="piece-tip" data-source={tip.source}>
          <span className="tile-kicker">{t(tip.source === 'teacher' ? 'tipFromTeacher' : 'tipFromData')}</span>
          <p>{tip.text}</p>
          {tipLink(tip) && tip.measures && <Link className="btn tiny" to={tipLink(tip)!} reloadDocument data-testid="piece-tip-open">{t('tipOpen')}</Link>}
        </aside>
      )}

      <section ref={controlsRef} className={`card controls${moreOpen ? ' more-open' : ''}`} aria-label={t('controlsAria')}>
        {!busy && <p className="practice-now in-controls" data-testid="practice-now" data-key={now.key}>{nowText}</p>}
        <div className="control mode">
          <span className="label">{t('mode')}</span>
          <Segmented
            label={t('mode')} testId="mode" value={mode}
            onChange={(m) => !busy && setMode(m)}
            options={[{ value: 'learn', label: t('modeLearn'), disabled: busy }, { value: 'play', label: t('modePlay'), disabled: busy }, { value: 'echo', label: t('modeEcho'), disabled: busy }]}
          />
        </div>
        {mode === 'echo' && <EchoChunkControl value={chunkBars} onChange={setChunkBars} disabled={busy} />}
        {hands.length === 2 && (
          <div className="control hands">
            <span className="label">{t('hands')}</span>
            <Segmented
              label={t('hands')} testId="hands" value={handSel}
              onChange={(h) => !busy && setHandSel(h)}
              options={[{ value: 'both', label: t('handsBoth'), disabled: busy }, { value: 'R', label: t('handsRight'), disabled: busy }, { value: 'L', label: t('handsLeft'), disabled: busy }]}
            />
          </div>
        )}
        <div className="control grow tempo">
          <label className="label" htmlFor="tempo">
            {t('tempo')} <strong data-testid="tempo-value">{t('pct', { n: tempoPct })}</strong> <span className="muted">({noteText(`♩ = ${Math.round(bpm)}`)})</span>
          </label>
          <div className="tempo-row">
            <input id="tempo" type="range" min={40} max={150} step={5} value={tempoPct} disabled={busy || mode === 'learn'} onChange={(e) => setTempoPct(Number(e.target.value))} data-testid="tempo" />
            <button type="button" className="btn tiny" disabled={busy || tempoPct === step} onClick={() => setTempoPct(step)} title={t('ladderStepTitle')}>
              {t('ladderButton', { pct: step })}
            </button>
          </div>
        </div>
        <div className="control loop">
          <span className="label">{t('barsLoop')}</span>
          <div className="range-row">
            <select aria-label={t('fromBar')} value={from} disabled={busy} data-testid="from-measure" onChange={(e) => { const v = Number(e.target.value); setFrom(v); if (v > to) setTo(v); }}>
              {measureOptions.map((i) => <option key={i} value={i}>{barLabel(i)}</option>)}
            </select>
            <span>–</span>
            <select aria-label={t('toBar')} value={to} disabled={busy} data-testid="to-measure" onChange={(e) => { const v = Number(e.target.value); setTo(v); if (v < from) setFrom(v); }}>
              {measureOptions.map((i) => <option key={i} value={i}>{barLabel(i)}</option>)}
            </select>
            {(from !== 0 || to !== mCount - 1) && <button type="button" className="btn tiny" disabled={busy} onClick={() => { setFrom(0); setTo(mCount - 1); }}>{t('allBars')}</button>}
          </div>
        </div>
        <div className="control toggles">
          <label><input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} data-testid="toggle-names" /> {t('toggleNames')}</label>
          <label><input type="checkbox" checked={keyHelp} onChange={(e) => setKeyHelp(e.target.checked)} data-testid="toggle-keys" /> {t('toggleKeys')}</label>
          <label><input type="checkbox" checked={showCounts} onChange={(e) => setShowCounts(e.target.checked)} data-testid="toggle-counts" /> {t('toggleCounts')}</label>
          <label><input type="checkbox" checked={metronome} disabled={busy} onChange={(e) => setMetronome(e.target.checked)} /> {t('toggleMetronome')}</label>
          <label><input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} data-testid="toggle-repeat" /> {t('toggleRepeat')}</label>
        </div>
        <button type="button" className="btn controls-more" aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)} data-testid="controls-more">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="controls-more-icon"><path d="M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4" /></svg>
          <span className="controls-summary">
            {hands.length === 2 ? t(handSel === 'both' ? 'summaryBothHands' : handSel === 'R' ? 'handsRight' : 'handsLeft') : ''}
            {mode !== 'learn' ? `${hands.length === 2 ? ' · ' : ''}${t('pct', { n: tempoPct })}` : ''}
            {from !== 0 || to !== mCount - 1 ? ` · ${t('summaryBars', { from: from + 1, to: to + 1 })}` : ''}
          </span>
          <span className="controls-more-label">{t(moreOpen ? 'less' : 'options')}</span>
        </button>
        <div className="control actions">
          {!busy ? (
            <>
              <button type="button" className="btn primary big" onClick={start} data-testid="start">
                {t(mode === 'learn' ? 'startLearn' : mode === 'echo' ? 'startEcho' : 'startPlay')}
              </button>
              <button type="button" className="btn" onClick={startDemo} data-testid="demo">{t('demo')}</button>
            </>
          ) : (
            <button type="button" className="btn big" onClick={stop} data-testid="stop">
              {t(phase === 'demo' || phase === 'replay' || phase === 'sim' || phase === 'echo' ? 'stop' : 'cancel')}
            </button>
          )}
          <button type="button" className="btn focus-toggle" onClick={focus.toggle} aria-pressed={focus.active} data-testid="focus-toggle" aria-label={t(focus.active ? 'focusExit' : 'focus')} title={t(focus.active ? 'focusExit' : 'focusTitle')}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d={focus.active ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span>{t('focus')}</span>
          </button>
        </div>
      </section>

      {((!isFull && mode !== 'echo') || aidsOff || presets.fromTeacher || (stepBackOffer(progress) && !busy && mode !== 'echo')) && (
        <div className="hint-line hint-stack">
      {presets.fromTeacher && (
        <p
          className="practice-preset" role="status" data-testid="practice-preset"
          data-mode={presets.mode ?? ''} data-hands={presets.hands ?? ''} data-tempo={presets.tempoPct ?? ''} data-bars={presets.bars ? presets.bars.join('-') : ''}
        >
          {t('presetFromTeacher', {
            what: [
              presets.bars ? (presets.bars[0] === presets.bars[1] ? t('barOne', { a: presets.bars[0] }) : t('barRange', { a: presets.bars[0], b: presets.bars[1] })) : '',
              presets.hands ? t(presets.hands === 'L' ? 'presetLeftHand' : 'presetRightHand') : '',
              presets.mode ? t(presets.mode === 'learn' ? 'presetLearn' : 'presetPlay') : '',
              presets.tempoPct && presets.mode !== 'learn' ? t('pct', { n: presets.tempoPct }) : '',
            ].filter(Boolean).join(' · '),
          })}
        </p>
      )}
      {!isFull && mode !== 'echo' && (
        <p data-testid="passage-info" data-step={passageStep} data-streak={passage?.cleanStreak ?? 0} data-sits={String(!!progress && passageSits(progress, passage))}>
          {t('passageIntro', { label: loopLabel })}{' '}
          {passageDone ? t('passageDone') : t('passageStep', { step: passageStep, streak: passage?.cleanStreak ?? 0, runs: CLEAN_RUNS_PER_STEP })}{' '}
          {progress && passageSits(progress, passage) ? t('passageSits') : t(hands.length === 2 ? 'starsNeedBothHands' : 'starsNeedAllBars')}
        </p>
      )}
      {aidsOff && <p data-testid="aids-off">{t('aidsOff')}</p>}
      {stepBackOffer(progress) && !busy && mode !== 'echo' && (
        <p data-testid="step-back-offer">
          {t('stepBackOffer', { pct: step })}{' '}
          <button type="button" className="btn tiny" disabled={backBusy} onClick={() => void doStepBack()} data-testid="step-back">{t('stepBackButton', { pct: LADDER[Math.max(0, (progress?.ladderIdx ?? 1) - 1)] })}</button>
        </p>
      )}
        </div>
      )}

      {moreOpen && <button type="button" className="controls-backdrop" aria-label={t('closeOptions')} onClick={() => setMoreOpen(false)} />}

      {/* phones: the same sentence above the music, the dock stays small */}
      {!busy && <p className="practice-now above-score" data-testid="practice-now-top" data-key={now.key}>{nowText}</p>}

      {/* wide screens: where the hands go, right under the start button (the hands themselves are shown below) */}
      {hands3dAside && startCard}

      <section ref={scoreCardRef} className={`card score-card phase-${phase}${echoView ? ` echo-${echoView.turn}` : ''}`}>
        {count && <div className="countin" data-testid="countin" aria-live="assertive">{count}</div>}
        {echoView && (
          <div className={`echo-badge turn-${echoView.turn}`} data-testid="echo-badge" aria-hidden="true">
            {echoView.count !== null ? <span className="echo-count" data-testid="echo-count">{echoView.count}</span> : null}
            {te(echoView.turn === 'app' ? 'turnListen' : echoView.turn === 'user' ? 'turnYou' : echoView.turn === 'cue' ? 'turnCue' : 'turnCountin')}
          </div>
        )}
        {phase === 'running' && mode === 'learn' && (
          <div className="run-info" data-testid="learn-progress" data-index={learnPos.index} data-total={learnPos.total} data-wrong={learnPos.wrong}>
            {t('learnProgress', { index: learnPos.index, total: learnPos.total, wrong: learnPos.wrong })}
          </div>
        )}
        <ScoreView
          ref={viewRef} score={score} naming={naming} showNoteNames={showNames} showFingering hands={sel.hands} range={range} marks={marks}
          fitHeight={shortLandscape ? vh - 24 - keysH : undefined} maxScale={1.6} extras={phase === 'echo' || (phase === 'idle' && echoResult) ? echoExtras : phase === 'idle' ? result?.extras : undefined} showCounts={showCounts}
        />
        {result?.play && phase === 'idle' && <ScoreLegend wrong={result.play.wrongNotes > 0} />}
        {echoResult?.summary.final && phase === 'idle' && <ScoreLegend wrong={echoResult.summary.final.play.wrongNotes > 0} />}
        {score.license && <p className="license">{score.license}</p>}
      </section>

      {!hands3dAside && startCard}

      <RangeHint pitches={scorePitches} />
      {/* wide screens: the 3D hands with the line above them (what to do now, "Show me" and its controls) as one
          block, which sticks to the bottom of the window during a run (hands3d.css) */}
      {hands3dAside && hands3dView && (
        <div className="practice-dock" data-testid="practice-dock" data-docked={String(dock3d)}>
          {dock3d && handsBar}
          {hands3dView}
        </div>
      )}
      <Keyboard
        from={kbRange.from} to={kbRange.to} hints={hints} naming={naming} showNames={showNames}
        hands={hands3d ? undefined : sim.state ? simViews(handsCtx, sim.state) : handsOn && mode === 'learn' ? learnHands : handsOn && echoCtx ? startViews(echoCtx) : undefined}
        pressed={sim.state?.phase === 'press' ? sim.state.sounding : undefined} handsDots={shortLandscape}
        top={!dock3d && handsBar && (
          <>
          {!hands3dAside && hands3dView}
          {handsBar}
          </>
        )}
      />

      {echoResult && !result && phase === 'idle' && (
        <EchoResultCard
          state={echoResult} chunkLabel={echoChunkLabel} resultRef={resultRef}
          onAgain={() => setPendingStart(true)}
          onPractise={(c) => { setFrom(c.from); setTo(c.to); setPendingStart(true); }}
        />
      )}
      {result && (
        <section
          ref={resultRef} className="card result" data-testid="result" data-mode={result.mode} data-saved={outcome ? 'true' : 'false'}
          data-clean={String(play ? play.clean : !!learn?.lowError)}
          data-perfekt={play?.counts.perfekt ?? ''} data-gut={play?.counts.gut ?? ''} data-ok={play?.counts.ok ?? ''} data-verpasst={play?.counts.verpasst ?? ''}
          data-wrong={play ? play.wrongNotes : learn?.wrongNotes ?? ''} data-early={play?.early ?? ''} data-late={play?.late ?? ''} data-ghost={play?.ghostNotes ?? ''}
          data-stars={outcome?.progress.stars ?? ''} data-ladder-step={outcome ? ladderTempo(outcome.progress) : ''} data-streak={outcome?.progress.cleanStreak ?? ''}
          data-events={outcome ? outcome.events.join(' ') : ''} data-names={String(result.aids.noteNames)} data-key-help={String(result.aids.keyHighlight)}
          data-hints={learnOut ? learnOut.hintsShown : learn ? result.aids.hintsShown : ''} data-hint-limit={learnOut?.hintLimit ?? ''} data-lesson-completed={outcome?.lessonCompleted ?? ''}
        >
          {play && (
            <>
              <h2 className={play.clean ? 'good' : ''}>{t(play.clean ? 'cleanRun' : 'notCleanYet')}{result.full ? '' : t('excerpt')}</h2>
              <div className="chips">
                <span className="chip perfekt">{ts('countPerfect', { n: play.counts.perfekt })}</span>
                <span className="chip gut">{ts('countGood', { n: play.counts.gut })}</span>
                <span className="chip ok">{ts('countOk', { n: play.counts.ok })}</span>
                <span className="chip verpasst">{ts('countMissed', { n: play.counts.verpasst })}</span>
                <span className={`chip ${play.wrongNotes ? 'verpasst' : ''}`}>{ts('countWrongNotes', { n: play.wrongNotes })}</span>
              </div>
              {play.clean && result.full && outcome && (
                <p className="next-step" data-testid="next-step">
                  {outcome.events.includes('namesBlocked')
                    ? t('nextNamesBlocked', { pct: LADDER[NAMES_OFF_FROM_IDX] })
                    : outcome.events.includes('star3') ? t('nextStar3')
                    : outcome.events.includes('star3Pending') || (ladderComplete(outcome.progress) && outcome.progress.stars < 3) ? t('nextStar3Pending')
                    : outcome.events.includes('ladderUp') ? t('nextLadderUp', { pct: ladderTempo(outcome.progress) })
                    : result.tempoPct < ladderTempo(outcome.progress) ? t('nextBelowLadder', { pct: ladderTempo(outcome.progress) })
                    : outcome.progress.cleanStreak > 0 && outcome.progress.cleanStreak < CLEAN_RUNS_PER_STEP
                      ? `${t('nextRunsLeft', { n: CLEAN_RUNS_PER_STEP - outcome.progress.cleanStreak })}${result.tempoPct > ladderTempo(outcome.progress) ? t('nextFasterCounts', { pct: ladderTempo(outcome.progress) }) : ''}` : ''}
                </p>
              )}
              {!result.full && outcome && (
                <p className="next-step" data-testid="passage-result">
                  {t(outcome.events.includes('passageReady') ? 'passageReady' : outcome.events.includes('passageUp') ? 'passageUp' : play.clean ? 'passageClean' : 'passageSlower')}
                </p>
              )}
              {!play.clean && result.full && <p className="next-step">{t('cleanMeans', { pct: goodPct })}</p>}
              {resultButtons}
              {play.measures.some((m) => m.missed + m.wrong > 0) && (
                <div className="problem-measures">
                  <span className="label">{t('problemBars')}</span>
                  {play.measures.filter((m) => m.missed + m.wrong > 0).slice(0, 6).map((m) => (
                    <button key={m.measure} type="button" className="btn tiny" data-testid="problem-measure" data-measure={m.measure} onClick={() => { setFrom(m.measure); setTo(m.measure); setRepeat(true); }}>
                      {t('practiseBar', { bar: barLabel(m.measure) })}
                    </button>
                  ))}
                </div>
              )}
              {play.wrongNotes > 0 && (
                <p className="small">
                  {t('wrongNotesList', {
                    list: play.extras.filter((x) => !x.ghost).slice(0, 8)
                      .map((x) => t('wrongNoteAt', { note: noteName(x.pitch, naming, score.keySig, accIn(score, x.pitch)), where: x.beforeStart ? t('beforeEntry') : t('barOne', { a: barLabel(x.measure) }) }))
                      .join(', '),
                  })}{play.wrongNotes > 8 ? ' …' : ''}
                </p>
              )}
              {play.durationCounts && (
                <p className="small" data-testid="duration-note" data-failed={String(!!play.durationFailed)}>
                  {t(play.durationFailed ? 'durationFailed' : 'durationCounts')}
                </p>
              )}
              {play.pedal && <PedalNote pedal={play.pedal} barLabel={barLabel} />}
              {play.fermata && play.fermata.points.some((p) => p.played) && (
                <p className="small" data-testid="fermata-result" data-held={play.fermata.held} data-short={play.fermata.short} data-counts={String(play.fermata.counts)} data-failed={String(!!play.fermata.failed)} data-pause-ms={play.fermata.points.reduce((s, p) => s + p.pauseMs, 0)}>
                  {play.fermata.short > 0
                    ? <>{t('fermataShort', { n: play.fermata.short })}{play.fermata.counts && <> {t('fermataShortCounts')}</>}</>
                    : t(play.fermata.points.some((p) => p.pauseMs > 0) ? 'fermataHeld' : 'fermataHeldFinal')}
                </p>
              )}
              {outcome?.dynamics && outcome.dynamics.measurable === false && (
                <p className="small" data-testid="dynamics" data-measurable="false">
                  {t('dynUnmeasurable')} {t(state.settings.velocityMode === 'off' ? 'dynVelocityOff' : 'dynAllSame')}
                  {' '}{t('dynStillCounts')}
                </p>
              )}
              {outcome?.dynamics && outcome.dynamics.measurable !== false && outcome.dynamics.contrast !== null && (
                <p className="small" data-testid="dynamics" data-measurable="true" data-contrast={String(outcome.dynamics.contrast)}>
                  {t('dynMeasured', { loud: outcome.dynamics.loud?.toFixed(0) ?? '–', quiet: outcome.dynamics.quiet?.toFixed(0) ?? '–' })}{' '}
                  {t(outcome.dynamics.contrast ? 'dynContrastClear' : 'dynContrastSmall')}
                </p>
              )}
              {memorizedNudge}
              <details className="result-details" data-testid="result-details">
                <summary>{t('detailsSummary')}</summary>
                <dl className="facts">
                  <div><dt>{t('factNotesHit')}</dt><dd>{t('pct', { n: Math.round(play.accuracy * 100) })}</dd></div>
                  <div><dt>{t('factTiming')}</dt><dd>{t('pct', { n: Math.round(play.timingScore * 100) })}</dd></div>
                  <div><dt>{t('factTendency')}</dt><dd>{play.tendency === 'eilt' ? t('tendencyRushing', { ms: Math.abs(play.meanDelta ?? 0).toFixed(0) }) : play.tendency === 'schleppt' ? t('tendencyDragging', { ms: (play.meanDelta ?? 0).toFixed(0) }) : play.tendency ? t('tendencyBalanced') : '–'}</dd></div>
                  <div><dt>{t('factTempo')}</dt><dd>{t('pct', { n: result.tempoPct })}</dd></div>
                  {play.velocityStd !== null && !hasDynamics && !(play.byHand.R && play.byHand.L) && <div><dt>{t('factTouch')}</dt><dd>{evenness(play.velocityStd)}</dd></div>}
                  {!hasDynamics && play.byHand.R?.velocityStd != null && play.byHand.L?.velocityStd != null && (
                    <div><dt>{t('factTouch')}</dt><dd>{t('touchByHand', { right: evenness(play.byHand.R.velocityStd), left: evenness(play.byHand.L.velocityStd) })}</dd></div>
                  )}
                  {play.handBalance !== null && Math.abs(play.handBalance) >= 5 && <div><dt>{t('factBalance')}</dt><dd>{t(play.handBalance > 0 ? 'rightLouder' : 'leftLouder')}</dd></div>}
                  {play.chordSpread && <div data-testid="chord-spread" data-mean={play.chordSpread.mean}><dt>{t('factChords')}</dt><dd>{t(play.chordSpread.mean <= 30 ? 'chordsTogether' : play.chordSpread.mean <= 60 ? 'chordsAlmost' : 'chordsSpread')} <span className="muted">{t('chordsApart', { ms: play.chordSpread.mean.toFixed(0) })}</span></dd></div>}
                  {play.shortReleases > 0 && <div><dt>{t('factHeldShort')}</dt><dd>{t('nNotesWritten', { n: play.shortReleases })}</dd></div>}
                  {play.overHolds > 0 && <div><dt>{t('factHeldLong')}</dt><dd>{t('nNotesWritten', { n: play.overHolds })}</dd></div>}
                </dl>
                {(play.early > 0 || play.late > 0) && (
                  <p className="small">
                    {play.early > 0 && t('earlyTimes', { n: play.early })}
                    {play.late > 0 && t('lateTimes', { n: play.late })}
                    {t('earlyLateLegend')}
                  </p>
                )}
                {play.ghostNotes > 0 && <p className="small muted">{t('ghostNotes', { n: play.ghostNotes })}</p>}
              </details>
            </>
          )}
          {learn && (
            <>
              <h2 className={learn.lowError ? 'good' : ''}>{t(!learn.finished ? 'learnAborted' : learn.lowError ? 'learnLowError' : 'learnDone')}</h2>
              <div className="chips">
                <span className="chip perfekt">{t('nTones', { n: learn.totalNotes })}</span>
                <span className={`chip ${learn.wrongNotes ? 'ok' : ''}`}>{t('nOff', { n: learn.wrongNotes })}</span>
                {result.aids.keyHighlight && !guided && <span className={`chip ${learnOut && !learnOut.hintsOk ? 'ok' : ''}`}>{t('nKeyHints', { n: learnOut?.hintsShown ?? result.aids.hintsShown })}</span>}
                <span className="chip">{t('seconds', { n: Math.round(learn.durationMs / 1000) })}</span>
              </div>
              {learn.finished && learn.lowError && result.full && outcome?.events.includes('hintsBlocked') && learnOut && (
                <p className="next-step" data-testid="hints-blocked">
                  {t('hintsBlocked', { shown: learnOut.hintsShown, limit: learnOut.hintLimit })}
                </p>
              )}
              {learn.finished && learn.lowError && result.full && !outcome?.events.includes('hintsBlocked') && <p className="next-step">{isLearnModeGoal(score.id) ? t('learnGoalDone') : learn.wrongNotes > 0 ? t('learnAlmost', { n: learn.wrongNotes, pct: step }) : t('learnNowPlay', { pct: step })}</p>}
              {learn.finished && !learn.lowError && <p className="next-step">{t('firstStarNeeds', { keys: lowErrorLimit(learn.totalNotes), hints: hintLimit(learn.totalEvents), guided: guided ? 1 : 0 })}</p>}
              {resultButtons}
              {learn.finished && learn.pedal && learn.pedal.total > 0 && (
                <p className="small" data-testid="learn-pedal" data-ok={learn.pedal.ok} data-total={learn.pedal.total}>{t('learnPedal', { ok: learn.pedal.ok, total: learn.pedal.total })}</p>
              )}
              {learn.finished && Object.keys(learn.wrongByMeasure).length > 0 && (
                <div className="problem-measures">
                  <span className="label">{t('loopWorthwhile')}</span>
                  {Object.keys(learn.wrongByMeasure).slice(0, 6).map((m) => (
                    <button key={m} type="button" className="btn tiny" data-testid="problem-measure" data-measure={m} onClick={() => { setFrom(Number(m)); setTo(Number(m)); }}>{t('barCap', { a: barLabel(Number(m)) })}</button>
                  ))}
                </div>
              )}
              {memorizedNudge}
            </>
          )}
          {outcome?.lessonCompleted && <p className="next-step" data-testid="lesson-completed">{t('lessonCompleted')} <Link to="/lernpfad">{t('toPath')}</Link></p>}
        </section>
      )}

      <QuickGuide guided={guided} />

      <section className="card history">
        <h2>{t('history')}</h2>
        {history.length === 0 ? (
          <p className="muted">{t('historyEmpty')}</p>
        ) : (
          <table className="table" data-testid="history">
            <thead><tr><th>{t('colWhen')}</th><th>{t('colMode')}</th><th>{t('colTempo')}</th><th>{t('colResult')}</th><th /></tr></thead>
            <tbody>
              {history.map((a) => (
                <tr key={a.id}>
                  <td>{new Date(a.createdAt).toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{t(a.mode === 'learn' ? 'modeLearn' : 'modePlay')}{a.full ? '' : ` · ${a.hands === 'both' ? '' : t(a.hands === 'R' ? 'histRight' : 'histLeft')}${t('histBars', { from: barLabel(a.fromMeasure), to: barLabel(a.toMeasure) })}`}</td>
                  <td>{a.mode === 'play' ? t('pct', { n: a.tempoPct }) : '–'}{a.aids?.noteNames ? <span className="muted small" title={t('histNamesTitle')}>{t('histNames')}</span> : ''}</td>
                  <td>
                    {a.clean ? <span className="badge good">{t(a.mode === 'play' ? 'badgeClean' : 'badgeLowError')}</span> : <span className="badge">{a.mode === 'play' ? t('badgeTiming', { pct: Math.round((a.timingScore ?? 0) * 100) }) : t('badgePractised')}</span>}
                  </td>
                  <td className="right"><button type="button" className="btn tiny" disabled={busy} onClick={() => void replay(a)}>{t('listen')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
