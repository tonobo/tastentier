import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { localDay } from '../../shared/dates';
import { formatDate } from '../../shared/i18n/core';
import { mascotLine, planKindLabel, type PlanItem } from '../../shared/plan';
import { api, type CheckpointState, type Feedback } from '../api';
import { Ladder, Stars } from '../components/bits';
import { FeedbackCard } from '../components/Feedback';
import { AnimatedMascot } from '../mascot/AnimatedMascot';
import { useTodayMascot } from '../mascot/hooks';
import { useMidi } from '../midi/provider';
import { useLang, useT } from '../i18n';
import { rich } from '../lib/rich';
import { useApp, useDataLang } from '../state';
import { todayMsg } from './Today.i18n';
import { NextSongs, Welcome } from './TodayParts';

/**
 * Where a plan block leads. The block says how the practice page should open, so plan and page agree:
 * mode, tempo, passage (1-based measures), hand and "without aids" for reviews.
 */
export function planLink(item: PlanItem, learnDone: boolean): string {
  if (item.ref.type === 'lesson') return `/lernpfad/${item.ref.id}`;
  if (item.ref.type === 'drill') return `/trainer/${item.ref.id}`;
  const q = new URLSearchParams();
  const mode = item.mode ?? (item.kind === 'review' || (item.kind === 'piece' && learnDone) ? 'play' : undefined);
  if (mode) q.set('modus', mode === 'play' ? 'spiel' : 'lern');
  if (item.tempoPct && mode !== 'learn') q.set('tempo', String(item.tempoPct));
  if (item.fromMeasure !== undefined) q.set('von', String(item.fromMeasure + 1));
  if (item.toMeasure !== undefined) q.set('bis', String(item.toMeasure + 1));
  if (item.hands && item.hands !== 'both') q.set('haende', item.hands);
  if (item.aidsOff) q.set('hilfen', 'aus');
  const s = q.toString();
  return `/ueben/${item.ref.id}${s ? `?${s}` : ''}`;
}

type ReviewState = 'idle' | 'waiting' | 'nothing' | 'limit' | 'late';

/**
 * The newest unread feedback (session review, weekly letter, checkpoint) and "Done for today": ask for the
 * review of the running session and wait for it. The feedback is written in the background – by the teacher,
 * or from the practice data alone when there is none.
 */
function useFeedback() {
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [review, setReview] = useState<ReviewState>('idle');
  const timer = useRef(0);
  const load = useCallback(async () => {
    try {
      const r = await api.latestFeedback();
      setFeedback(r.feedback);
      return r;
    } catch {
      return null;
    }
  }, []);
  const poll = useCallback((tries: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      const r = await load();
      if (r?.feedback || tries <= 0) setReview((s) => (s === 'waiting' ? (r?.feedback ? 'idle' : 'late') : s));
      else poll(tries - 1);
    }, 1500);
  }, [load]);
  useEffect(() => {
    // a weekly letter or a review may be on its way when the page opens
    void load().then((r) => r && !r.feedback && r.pending && poll(40));
    return () => window.clearTimeout(timer.current);
  }, [load, poll]);
  const endSession = useCallback(async () => {
    setReview('waiting');
    try {
      const r = await api.endSession();
      if (r.status === 'nothing' || r.status === 'limit') return setReview(r.status);
      if (r.status === 'exists' && r.feedback) {
        setFeedback(r.feedback);
        return setReview('idle');
      }
      poll(80);
    } catch {
      setReview('late');
    }
  }, [poll]);
  const seen = useCallback(async () => {
    if (!feedback) return;
    await api.feedbackSeen(feedback.id).catch(() => {});
    setReview('idle');
    void load();
  }, [feedback, load]);
  return { feedback, review, endSession, seen };
}

const CHECKPOINT_LINK = { blattspiel: '/trainer/blattspiel', noten: '/trainer/noten' } as const;

export function TodayPage() {
  const { state, plan, setPlan, teacher, toast, scoreTitle } = useApp();
  const midi = useMidi();
  const t = useT(todayMsg);
  const lang = useLang();
  const dataLang = useDataLang();
  const weekdays = t('weekdays').split(',');
  const teacherLink = { a: (c: string) => <Link to="/lehrer">{c}</Link> };
  const { streak, mascot } = state;
  const today = localDay();
  const items = plan?.items ?? [];
  const doneCount = items.filter((i) => i.done).length;
  const planDone = items.length > 0 && doneCount === items.length;
  const next = items.find((i) => !i.done);
  // "yesterday" comes from the day records (not from the running week), and the first day gets its own greeting
  const firstDay = streak.firstPractice === null || streak.firstPractice === today;
  const line = mascotLine({
    day: today, firstVisit: state.firstVisit, firstDay, planDone, weekMet: streak.thisWeekMet, goalReachedToday: streak.goalReachedToday,
    practisedYesterday: streak.practisedYesterday, practisedToday: streak.practisedToday,
  }, lang);
  const totalMin = items.reduce((s, i) => s + i.minutes, 0);
  const boss = state.settings.bossId;
  const { feedback, review, endSession, seen } = useFeedback();
  const [checkpoint, setCheckpoint] = useState<CheckpointState | null>(null);
  useEffect(() => {
    api.checkpoint().then(setCheckpoint, () => {});
  }, [dataLang]);
  const checkpointAction = async (action: 'start' | 'finish') => {
    try {
      setCheckpoint(await (action === 'start' ? api.startCheckpoint() : api.finishCheckpoint()));
      if (action === 'finish') toast({ kind: 'success', title: t('checkpointDone'), text: t('checkpointDoneText') });
    } catch (e) {
      toast({ kind: 'error', title: t('failed'), text: e instanceof Error ? e.message : undefined });
    }
  };
  // the mascot passes on the teacher's most important tip while it is unread
  const mascotSays = feedback?.tips[0]?.text ?? line;
  useTodayMascot({
    today, lastPracticeBefore: streak.lastPracticeBefore ?? null, practisedToday: streak.practisedToday, planDone, goalReachedToday: streak.goalReachedToday,
    waiting: review === 'waiting', tip: feedback?.tips[0]?.text ?? null,
  });

  // first visit: a short welcome instead of the instrument tile, until it is finished or practice has begun
  const showWelcome = state.firstVisit && !state.settings.welcomeDone;
  const linkFor = (item: PlanItem) => planLink(item, !!(item.ref.type === 'score' && state.pieces[item.ref.id]?.learnDone));
  // two "new" blocks of the same lesson carry the same title: then the piece names tell them apart
  const titleCount = new Map<string, number>();
  for (const i of items) titleCount.set(i.title, (titleCount.get(i.title) ?? 0) + 1);
  const connected = midi.activeInputs.length > 0;
  const showInstrument = !showWelcome && !(connected && state.settings.calibratedAt);

  const toggle = async (item: PlanItem) => {
    try {
      setPlan(await api.setPlanItem(item.id, !item.done));
    } catch (e) {
      toast({ kind: 'error', title: t('notSaved'), text: e instanceof Error ? e.message : undefined });
    }
  };
  const regenerate = async () => {
    try {
      setPlan(await api.regeneratePlan());
    } catch (e) {
      toast({ kind: 'error', title: t('planFailed'), text: e instanceof Error ? e.message : undefined });
    }
  };

  return (
    <div className="page today" data-testid="today">
      <section className="hero card">
        <AnimatedMascot
          stage={mascot.stage} size={132} mood={planDone || streak.goalReachedToday ? 'happy' : 'neutral'} title={mascot.name} testId="today-mascot"
          listen="primary" idleLife keysFromMidi followPointer interactive bubble quietEvents={['greet']}
        />
        <div className="hero-text">
          <p className="kicker">{formatDate(lang, new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>{state.user.name ? t('helloName', { name: state.user.name.split(/[\s@]/)[0]! }) : t('hello')}</h1>
          {!state.user.name && <p className="muted small"><Link to="/einstellungen">{t('askName')}</Link></p>}
          <p className="mascot-line" data-testid="mascot-line" data-from={feedback?.tips[0] ? 'feedback' : 'template'}>{t('quoted', { text: mascotSays })}</p>
          <p className="muted small mascot-meta">{mascot.name}{mascot.nextAt !== null ? ` · ${t('toNextStage', { n: mascot.toNext })}` : ''}</p>
        </div>
        <div className="hero-streak" data-testid="streak" data-week-days={streak.thisWeek} data-total-days={streak.totalDays} data-total-minutes={streak.totalMinutes} data-practised-today={String(streak.practisedToday)} data-goal-today={String(streak.goalReachedToday)}>
          <div className="week">
            {streak.week.map((d, i) => (
              <div key={d.day} className={`day${d.practised ? ' on' : ''}${d.day === today ? ' today' : ''}${d.future ? ' future' : ''}`} title={t('dayTitle', { weekday: weekdays[i]!, min: Math.round(d.seconds / 60) })} data-min={d.practised ? Math.round(d.seconds / 60) : undefined}>
                <i />
                <span>{weekdays[i]}</span>
              </div>
            ))}
          </div>
          <p className="small">
            {rich(t('weekProgress', { done: streak.thisWeek, goal: streak.weeklyGoal }))}{streak.thisWeekMet && !streak.goalReachedToday ? t('weekGoalMet') : ''}
            {streak.weekStreak > 0 && <> · {t('weeksInRow', { n: streak.weekStreak })}</>}
          </p>
          {streak.goalReachedToday && <p className="small week-goal-banner good" data-testid="week-goal">{t('weekGoalBanner', { n: streak.weeklyGoal })}</p>}
          {streak.totalDays > 0 && <p className="muted small">{t('practiceDays', { n: streak.totalDays })} · {t('activeMinutes', { n: streak.totalMinutes })}</p>}
        </div>
      </section>

      {showWelcome && <Welcome firstLink={next ? linkFor(next) : '/lernpfad'} />}

      {(feedback || review !== 'idle') && (
        <section className="card feedback-card" data-testid="today-feedback" data-review={review} aria-live="polite">
          {feedback && <FeedbackCard feedback={feedback} teacherEnabled={!!teacher?.enabled} onSeen={() => void seen()} />}
          {!feedback && review === 'waiting' && <p className="activity"><i className="pulse" /> {t(teacher?.enabled ? 'reviewWaitingTeacher' : 'reviewWaiting')}</p>}
          {!feedback && review === 'nothing' && <p className="muted">{t('reviewNothing')}</p>}
          {!feedback && review === 'limit' && <p className="muted">{rich(t('reviewLimit'), teacherLink)}</p>}
          {!feedback && review === 'late' && <p className="muted">{rich(t('reviewLate'), teacherLink)}</p>}
          {feedback && <p className="muted small"><Link to="/lehrer">{t('allFeedback')}</Link></p>}
        </section>
      )}

      {checkpoint && (checkpoint.due || checkpoint.open) && (
        <section className="card checkpoint" data-testid="checkpoint" data-open={String(!!checkpoint.open)}>
          <span className="tile-kicker">{t('checkpoint')}</span>
          {checkpoint.open ? (
            <>
              <h2>{t('checkpointOpenTitle')}</h2>
              <p className="small muted">{t('checkpointOpenText')}</p>
              <ul className="checkpoint-tasks">
                {checkpoint.open.tasks.map((task, i) => (
                  <li key={i} className={task.done ? 'done' : ''} data-done={String(task.done)}>
                    <span aria-hidden="true">{task.done ? '✓' : '○'}</span>
                    <span>{task.kind === 'piece' ? t('checkpointPieceTask', { title: task.title }) : task.title}</span>
                    {!task.done && <Link className="btn tiny" to={task.kind === 'piece' ? `/ueben/${task.scoreId}?modus=spiel&hilfen=aus` : CHECKPOINT_LINK[task.kind]}>{t('start')}</Link>}
                  </li>
                ))}
              </ul>
              {checkpoint.open.tasks.some((task) => task.done) && <button type="button" className="btn tiny" onClick={() => void checkpointAction('finish')} data-testid="checkpoint-finish">{t('checkpointFinish')}</button>}
            </>
          ) : (
            <>
              <h2>{t('checkpointDueTitle')}</h2>
              <p className="small muted">{checkpoint.last ? t('checkpointLast', { date: formatDate(lang, checkpoint.last.day, {}) }) : t('checkpointFirst')} {t('checkpointDueText')}</p>
              <button type="button" className="btn" onClick={() => void checkpointAction('start')} data-testid="checkpoint-start">{t('checkpointShow')}</button>
            </>
          )}
        </section>
      )}

      <section className="card plan" data-testid="plan" data-source={plan?.source ?? ''} data-done={doneCount} data-total={items.length}>
        <div className="section-head">
          <div>
            <h2>{t('planTitle')}</h2>
            <p className="muted small">
              {plan ? <>{t('planMinutes', { n: totalMin })} · {t(plan.source === 'teacher' ? 'planByTeacher' : 'planAuto')}</> : t('planLoading')}
            </p>
          </div>
          {next && <Link className={`btn${showWelcome ? '' : ' primary'}`} to={linkFor(next)} data-testid="continue" data-piano-main={showWelcome ? undefined : ''}>{t(doneCount ? 'continuePractice' : 'letsGo')}</Link>}
        </div>
        {plan?.message && <p className="plan-message">{plan.message}</p>}
        {plan?.notes && plan.notes.length > 0 && (
          <ul className="plan-notes small" data-testid="plan-notes">{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        )}
        <ol className="plan-items">
          {items.map((item, idx) => {
            const p = item.ref.type === 'score' ? state.pieces[item.ref.id] : undefined;
            const byPiece = item.targetScoreId && (titleCount.get(item.title) ?? 0) > 1;
            const sameReason = idx > 0 && item.reason === items[idx - 1]!.reason;
            return (
              <li key={item.id} className={item.done ? 'done' : ''} data-testid="plan-item" data-kind={item.kind} data-done={String(item.done)} data-ref={`${item.ref.type}:${item.ref.id}`} data-minutes={item.minutes} data-link={planLink(item, !!p?.learnDone)}>
                <label className="check">
                  <input type="checkbox" checked={item.done} onChange={() => void toggle(item)} aria-label={t('itemDone', { title: item.title })} />
                </label>
                <div className="plan-body">
                  <div className="plan-title">
                    <span className={`tag kind-${item.kind}`}>{planKindLabel(item.kind, lang)}</span>
                    <strong>{byPiece ? scoreTitle(item.targetScoreId!) : item.title}</strong>
                    {p && <Stars n={p.stars} size={14} />}
                    <span className="muted small">{item.minutes} min{item.tempoPct ? ` · ${item.tempoPct} %` : ''}</span>
                  </div>
                  {byPiece && <p className="small muted plan-from">{t('pieceFromLesson', { lesson: item.title })}</p>}
                  <p className="small">{item.instruction}</p>
                  {item.reason && !sameReason && <p className="small muted plan-reason" data-testid="plan-reason" data-why={t('why')}>{item.reason}</p>}
                </div>
                <Link className={`btn tiny${item === next ? ' primary-soft' : ''}`} to={planLink(item, !!p?.learnDone)}>{t(item.done ? 'again' : 'start')}</Link>
              </li>
            );
          })}
        </ol>
        {planDone && <p className="next-step">{t('allDone')}</p>}
        {streak.practisedToday && !feedback && review === 'idle' && (
          <div className="row end-session">
            <button type="button" className="btn" onClick={() => void endSession()} data-testid="end-session">{t('endSession')}</button>
            <span className="muted small">{t(teacher?.enabled ? 'endSessionTeacher' : 'endSessionAuto')}</span>
          </div>
        )}
        {!planDone && items.length > 3 && doneCount === 3 && <p className="muted small">{t('threeDone')}</p>}
        {plan && (
          <p className="plan-foot muted small">
            {t('planRegenerateHint')}
            <button type="button" className="btn tiny ghost" onClick={() => void regenerate()} title={t('regenerateTitle')} data-testid="plan-regenerate">{t('regenerate')}</button>
          </p>
        )}
      </section>

      <NextSongs />

      <div className="grid two">
        {boss && (
          <section className="card">
            <span className="tile-kicker">{t('challenge')}</span>
            <h2>{scoreTitle(boss)}</h2>
            <div className="row between">
              <Stars n={state.pieces[boss]?.stars ?? 0} />
              <Ladder progress={state.pieces[boss]} compact />
            </div>
            <p className="small muted">{t('challengeText')}</p>
            <Link className="btn tiny" to={`/ueben/${boss}`}>{t('open')}</Link>
          </section>
        )}
        {showInstrument && <section className="card" data-testid="today-instrument">
          <span className="tile-kicker">{t('instrument')}</span>
          {connected ? (
            <>
              <h2>{midi.activeInputs.map((p) => p.name).join(', ')}</h2>
              <p className="small muted">{state.settings.calibratedAt ? t('connectedCalibrated', { ms: Math.round(state.settings.latencyMs) }) : t('connectedUncalibrated')}</p>
              {!state.settings.calibratedAt && <Link className="btn tiny" to="/einstellungen">{t('calibrateNow')}</Link>}
            </>
          ) : (
            <>
              <h2>{t('noInstrument')}</h2>
              <p className="small muted">
                {t(midi.status === 'unsupported' ? 'midiUnsupported' : midi.status === 'denied' ? 'midiDenied' : 'midiConnectHint')} {t('untilThen')}
              </p>
              <Link className="btn tiny" to="/einstellungen">{t('settings')}</Link>
            </>
          )}
        </section>}
        {teacher && (
          <section className="card">
            <span className="tile-kicker">{t('teacher')}</span>
            <h2>{t(teacher.enabled ? 'teacherOnTitle' : 'teacherOffTitle')}</h2>
            <p className="small muted">{t(teacher.enabled ? 'teacherOnText' : 'teacherOffText')}</p>
            <Link className="btn tiny" to="/lehrer">{t(teacher.enabled ? 'toTeacher' : 'viewFeedback')}</Link>
          </section>
        )}
      </div>
    </div>
  );
}
