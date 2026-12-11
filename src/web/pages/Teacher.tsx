import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError, type ChatMessage, type Directive, type Feedback, type TeacherKind, type TeacherNote } from '../api';
import { SafeMarkdown } from '../components/bits';
import { FeedbackCard } from '../components/Feedback';
import { formatDate, type Translate } from '../../shared/i18n/core';
import { useLang, useT } from '../i18n';
import { useApp, useDataLang } from '../state';
import { teacherMsg } from './Teacher.i18n';
import './teacher.css';

type T = Translate<typeof teacherMsg.de>;
type Key = keyof typeof teacherMsg.de;

const TOOL_LABEL: Record<string, Key> = {
  get_profile: 'toolGetProfile',
  get_progress_overview: 'toolGetProgressOverview',
  get_recent_attempts: 'toolGetRecentAttempts',
  get_reading_stats: 'toolGetReadingStats',
  get_curriculum: 'toolGetCurriculum',
  set_daily_plan: 'toolSetDailyPlan',
  add_teacher_note: 'toolAddTeacherNote',
  update_teacher_note: 'toolUpdateTeacherNote',
  award_milestone: 'toolAwardMilestone',
  assign_exercise: 'toolAssignExercise',
  get_learner_profile: 'toolGetLearnerProfile',
  set_focus: 'toolSetFocus',
  set_pace: 'toolSetPace',
  set_tempo_target: 'toolSetTempoTarget',
  prescribe_drill: 'toolPrescribeDrill',
  pause_new: 'toolPauseNew',
  revoke_directive: 'toolRevokeDirective',
  give_feedback: 'toolGiveFeedback',
};
const DIRECTIVE_TOOLS = ['set_focus', 'set_pace', 'set_tempo_target', 'prescribe_drill', 'pause_new', 'revoke_directive'];
const DIRECTIVE_LABEL: Record<Directive['kind'], Key> = { focus: 'directiveFocus', pace: 'directivePace', tempo: 'directiveTempo', drill: 'directiveDrill', pauseNew: 'directivePauseNew' };
const DRILL_LABEL: Record<string, Key> = { noten: 'drillNoten', rhythmus: 'drillRhythmus', intervalle: 'drillIntervalle', blattspiel: 'drillBlattspiel', gehoer: 'drillGehoer' };

/** What a directive does, in a few words. */
function directiveSummary(d: Directive, t: T): string {
  const p = d.payload;
  const where = p.measureLabel ?? (p.measures ? (p.measures[0] === p.measures[1] ? t('bar', { n: p.measures[0] + 1 }) : t('bars', { from: p.measures[0] + 1, to: p.measures[1] + 1 })) : '');
  const hand = p.hands === 'L' ? t('leftHand') : p.hands === 'R' ? t('rightHand') : '';
  const title = d.title ?? p.scoreId ?? '';
  const drill = DRILL_LABEL[p.drill ?? ''];
  switch (d.kind) {
    case 'focus': return [t('quotedTitle', { title }), where, hand].filter(Boolean).join(', ');
    case 'tempo': return t('tempoSummary', { title, pct: p.tempoPct ?? '' });
    case 'pace': return t(p.pace === 'slower' ? 'paceSlower' : p.pace === 'faster' ? 'paceFaster' : 'paceNormal');
    case 'drill': return drill ? t(drill) : '';
    case 'pauseNew': return t('noNewLessons');
  }
}
const MODE_LABEL = { 'api-key': 'modeApiKey', abo: 'modeSubscription', lokal: 'modeLocal', aus: 'modeOff' } as const;

const SUGGESTIONS = ['suggestToday', 'suggestSpot', 'suggestReading', 'suggestSongs'] as const;
const FEEDBACK_SHOWN = 3;

export function TeacherPage() {
  const { teacher, refresh, refreshPlan, toast } = useApp();
  const t = useT(teacherMsg);
  const lang = useLang();
  const dataLang = useDataLang();
  const [search] = useSearchParams();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [notes, setNotes] = useState<TeacherNote[]>([]);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [directives, setDirectives] = useState<Directive[]>([]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [activity, setActivity] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [allFeedback, setAllFeedback] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastRequest = useRef<{ kind: TeacherKind; message?: string } | null>(null);
  // follow the stream only while the learner is at the bottom of the list – reading further up is never interrupted
  const atBottom = useRef(true);
  const [jumpTo, setJumpTo] = useState<string | null>(null);

  const loadNotes = useCallback(() => {
    api.teacherNotes().then((r) => setNotes(r.notes), () => {});
    api.feedback().then((r) => setFeedback(r.feedback), () => {});
    api.directives().then((r) => setDirectives(r.directives), () => {});
    // directive titles come in the learner's language
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataLang]);
  useEffect(() => {
    // merge, don't replace: a run started while this request was on its way has already added its messages
    api.teacherMessages().then(
      (r) =>
        setMessages((prev) => {
          const byId = new Map(r.messages.map((m) => [m.id, m] as const));
          for (const m of prev) if (!byId.has(m.id)) byId.set(m.id, m);
          return [...byId.values()].sort((a, b) => Number(a.id) - Number(b.id));
        }),
      () => {},
    );
    loadNotes();
    return () => abortRef.current?.abort();
  }, [loadNotes]);
  useEffect(() => {
    // scroll only the message list, never the page (on phones the list is not a scroll box: nothing to do)
    const list = listRef.current;
    if (list && atBottom.current) list.scrollTop = list.scrollHeight;
  }, [messages, draft, activity, error]);
  useEffect(() => {
    // a new request: show its message at the top, so a long answer is read from its beginning
    if (!jumpTo) return;
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>(`[data-id="${jumpTo}"]`);
    if (list && el) {
      if (list.scrollHeight > list.clientHeight + 2) list.scrollTop = list.scrollHeight;
      else el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    setJumpTo(null);
  }, [jumpTo]);

  const run = useCallback(
    async (kind: TeacherKind, message?: string) => {
      if (busy) return;
      lastRequest.current = { kind, message };
      setBusy(true);
      setError(null);
      setStopped(false);
      setDraft('');
      setActivity(t('thinking'));
      atBottom.current = true;
      const abort = new AbortController();
      abortRef.current = abort;
      let text = '';
      try {
        await api.teacherRun(
          kind,
          message,
          (e) => {
            if (e.event === 'start') {
              // a retry answers the question that is already in the list
              setMessages((m) => (m.some((x) => x.id === e.data.userMessage.id) ? m : [...m, e.data.userMessage]));
              setJumpTo(e.data.userMessage.id);
            } else if (e.event === 'delta') {
              text += e.data.text;
              setDraft(text);
              setActivity(null);
            } else if (e.event === 'tool') setActivity(t(TOOL_LABEL[e.data.name] ?? 'working'));
            else if (e.event === 'done') {
              setMessages((m) => [...m, e.data.message]);
              setDraft('');
              lastRequest.current = null;
            } else if (e.event === 'error') setError(e.data.message);
          },
          abort.signal,
        );
      } catch (e) {
        if (abort.signal.aborted) setStopped(true);
        else setError(e instanceof ApiError ? e.message : t('unreachable'));
      } finally {
        setBusy(false);
        setActivity(null);
        setDraft('');
        abortRef.current = null;
        loadNotes();
        void refresh();
        void refreshPlan();
      }
    },
    [busy, loadNotes, refresh, refreshPlan, t],
  );

  // "Reply to the teacher" on a feedback card leads here with the question in mind
  const answering = feedback.find((f) => f.id === search.get('antwort'));
  useEffect(() => {
    if (search.get('antwort')) inputRef.current?.focus();
  }, [search]);

  const send = (text = input) => {
    const msg = text.trim();
    if (!msg) return;
    setInput('');
    void run('chat', msg);
  };
  const retry = () => {
    const last = lastRequest.current;
    if (last) void run(last.kind, last.message);
  };
  const removeNote = async (id: string) => {
    try {
      await api.deleteTeacherNote(id);
      loadNotes();
    } catch (e) {
      toast({ kind: 'error', title: t('noteNotDeleted'), text: e instanceof Error ? e.message : undefined });
    }
  };
  const revoke = async (d: Directive) => {
    try {
      await api.revokeDirective(d.id);
      loadNotes();
      void refreshPlan();
      toast({ kind: 'info', title: t('directiveRevoked'), text: t('directiveRevokedText') });
    } catch (e) {
      toast({ kind: 'error', title: t('directiveNotRevoked'), text: e instanceof Error ? e.message : undefined });
    }
  };
  const markSeen = async (f: Feedback) => {
    await api.feedbackSeen(f.id).catch(() => {});
    loadNotes();
  };
  const clearChat = async () => {
    if (!window.confirm(t('confirmClear'))) return;
    await api.clearTeacherMessages().catch(() => {});
    setMessages([]);
    setError(null);
    setStopped(false);
  };

  const enabled = !!teacher?.enabled;
  const shownFeedback = allFeedback ? feedback : feedback.slice(0, FEEDBACK_SHOWN);

  return (
    <div className="page teacher" data-testid="teacher" data-busy={String(busy)} data-enabled={String(enabled)}>
      <h1>{t('title')}</h1>
      <p className="lead">{t('lead')}</p>

      {!enabled && (
        <section className="card notice">
          <h2>{t('notSetUpTitle')}</h2>
          <p>{t('notSetUpText')}</p>
          <Link className="btn tiny" to="/einstellungen">{t('toSettings')}</Link>
        </section>
      )}

      <div className="teacher-layout">
        <section className="card chat" aria-label={t('chatAria')}>
          <div className="quick-actions">
            <button type="button" className="btn primary" disabled={!enabled || busy} onClick={() => void run('evaluation')} data-testid="evaluate">{t('evaluate')}</button>
            <button type="button" className="btn" disabled={!enabled || busy} onClick={() => void run('weekly')} data-testid="weekly">{t('weekly')}</button>
            <p className="muted small quick-help">{t('quickHelp')}</p>
          </div>
          <div
            className="messages" data-testid="messages" ref={listRef} aria-live="polite" aria-busy={busy}
            onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}
          >
            {messages.length === 0 && !busy && (
              <p className="muted empty">
                {t(enabled ? 'emptyEnabled' : 'emptyDisabled')}
              </p>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`msg ${m.role}`} data-id={m.id} data-role={m.role} data-kind={m.kind} data-tools={m.tools.join(',')}>
                {m.role === 'assistant' ? <SafeMarkdown text={m.content} /> : <p>{m.content}</p>}
                {m.role === 'assistant' && m.tools.length > 0 && (
                  <p className="msg-meta">
                    {m.tools.includes('set_daily_plan') && <Link to="/">{t('metaPlan')}</Link>}
                    {m.tools.includes('give_feedback') && <Link to="/">{t('metaFeedback')}</Link>}
                    {m.tools.some((t) => DIRECTIVE_TOOLS.includes(t)) && <span>{t('metaDirectives')}</span>}
                    {m.tools.includes('assign_exercise') && <Link to="/stuecke">{t('metaExercise')}</Link>}
                    {(m.tools.includes('add_teacher_note') || m.tools.includes('update_teacher_note')) && <span>{t('metaNotes')}</span>}
                  </p>
                )}
              </div>
            ))}
            {busy && (
              <div className="msg assistant pending" data-testid="teacher-pending">
                {draft && <SafeMarkdown text={draft} />}
                {activity && <p className="activity"><i className="pulse" /> {t('teacherActivity', { activity })}</p>}
              </div>
            )}
            {error && (
              <div className="error-box teacher-problem" role="alert" data-testid="teacher-error">
                <span>{error}</span>
                {lastRequest.current && <button type="button" className="btn tiny" onClick={retry} data-testid="teacher-retry">{t('retry')}</button>}
              </div>
            )}
            {stopped && !error && (
              <p className="muted small teacher-problem" data-testid="teacher-stopped">
                <span>{t('stopped')}</span>
                {lastRequest.current && <button type="button" className="btn tiny" onClick={retry} data-testid="teacher-retry">{t('retry')}</button>}
              </p>
            )}
          </div>
          {enabled && !busy && (
            <div className="suggestions" data-testid="suggestions">
              <span className="muted small">{t(messages.length ? 'suggestMore' : 'suggestTitle')}</span>
              {SUGGESTIONS.map((k) => (
                <button key={k} type="button" className="suggestion" onClick={() => send(t(k))} data-suggestion={k}>{t(k)}</button>
              ))}
            </div>
          )}
          <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <textarea
              ref={inputRef} value={input} rows={2} placeholder={!enabled ? t('placeholderDisabled') : answering?.question ? t('placeholderAnswer', { question: answering.question }) : t('placeholder')} disabled={!enabled || busy} maxLength={4000}
              aria-label={t('inputAria')} enterKeyHint="send"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
              data-testid="chat-input"
            />
            {busy ? (
              <button type="button" className="btn" onClick={() => abortRef.current?.abort()} data-testid="chat-stop">{t('cancel')}</button>
            ) : (
              <button type="submit" className="btn primary" disabled={!enabled || !input.trim()} data-testid="chat-send">{t('send')}</button>
            )}
          </form>
          <div className="chat-foot">
            <span className="muted small">{t('enterHint')}</span>
            {messages.length > 0 && <button type="button" className="link-btn small" disabled={busy} onClick={() => void clearChat()} data-testid="clear-chat">{t('clearChat')}</button>}
          </div>
        </section>

        <aside className="teacher-side">
          <section className="card directives" data-testid="directives" data-count={directives.length}>
            <h2>{t('directivesTitle')}</h2>
            <p className="muted small">{t('directivesIntro')}</p>
            {directives.length === 0 ? <p className="muted small">{t('directivesEmpty')}</p> : (
              <ul>
                {directives.map((d) => (
                  <li key={d.id} data-testid="directive" data-kind={d.kind} data-source={d.source}>
                    <div className="row between">
                      <span><span className="tag">{t(DIRECTIVE_LABEL[d.kind])}</span> <strong>{directiveSummary(d, t)}</strong></span>
                      <button type="button" className="btn tiny" onClick={() => void revoke(d)} aria-label={t('revokeAria', { label: t(DIRECTIVE_LABEL[d.kind]), summary: directiveSummary(d, t) })}>{t('revoke')}</button>
                    </div>
                    <p className="small">{d.reason}</p>
                    <p className="muted small">{t(d.source === 'teacher' ? 'byTeacher' : 'fromData')} · {t('validUntil', { date: formatDate(lang, d.expiresOn, { day: 'numeric', month: 'short' }) })}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card notes" data-testid="notes">
            <h2>{t('notesTitle')}</h2>
            <p className="muted small">{t('notesIntro')}</p>
            {notes.length === 0 ? <p className="muted small">{t('notesEmpty')}</p> : (
              <ul>
                {notes.map((n) => (
                  <li key={n.id}>
                    <div className="row between">
                      <strong>{n.topic}</strong>
                      <button type="button" className="btn tiny" onClick={() => void removeNote(n.id)} aria-label={t('deleteNoteAria', { topic: n.topic })}>{t('delete')}</button>
                    </div>
                    <p className="small">{n.content}</p>
                    <p className="muted small">{formatDate(lang, new Date(n.updatedAt), {})}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <section className="card feedback-history" data-testid="feedback-history" data-count={feedback.length}>
        <h2>{t('feedbackTitle')}</h2>
        <p className="muted small">{t('feedbackIntro', { source: t(enabled ? 'feedbackSourceTeacher' : 'feedbackSourceAuto') })}</p>
        {feedback.length === 0 ? <p className="muted small">{t('feedbackEmpty')}</p> : (
          <div className="feedback-list">
            {shownFeedback.map((f) => <FeedbackCard key={f.id} feedback={f} teacherEnabled={enabled} onSeen={() => void markSeen(f)} compact />)}
          </div>
        )}
        {feedback.length > FEEDBACK_SHOWN && (
          <button type="button" className="btn tiny" onClick={() => setAllFeedback((v) => !v)} data-testid="feedback-more">
            {allFeedback ? t('feedbackLess') : t('feedbackAll', { n: feedback.length })}
          </button>
        )}
      </section>

      {teacher && <p className={`muted small teacher-tech${enabled ? '' : ' off'}`} data-testid="teacher-mode">{t('runsOn', { mode: t(MODE_LABEL[teacher.mode]) })}</p>}
    </div>
  );
}
