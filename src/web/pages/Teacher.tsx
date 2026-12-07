import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError, type ChatMessage, type Directive, type Feedback, type TeacherKind, type TeacherNote } from '../api';
import { SafeMarkdown } from '../components/bits';
import { FeedbackCard } from '../components/Feedback';
import { formatDate, type Translate } from '../../shared/i18n/core';
import { useLang, useT } from '../i18n';
import { useApp, useDataLang } from '../state';
import { teacherMsg } from './Teacher.i18n';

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
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadNotes = useCallback(() => {
    api.teacherNotes().then((r) => setNotes(r.notes), () => {});
    api.feedback().then((r) => setFeedback(r.feedback), () => {});
    api.directives().then((r) => setDirectives(r.directives), () => {});
    // directive titles come in the learner's language
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataLang]);
  useEffect(() => {
    api.teacherMessages().then((r) => setMessages(r.messages), () => {});
    loadNotes();
    return () => abortRef.current?.abort();
  }, [loadNotes]);
  useEffect(() => {
    // scroll only the message list, never the page
    const list = endRef.current?.parentElement;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, draft, activity]);

  const run = useCallback(
    async (kind: TeacherKind, message?: string) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      setDraft('');
      setActivity(t('thinking'));
      const abort = new AbortController();
      abortRef.current = abort;
      let text = '';
      try {
        await api.teacherRun(
          kind,
          message,
          (e) => {
            if (e.event === 'start') setMessages((m) => [...m, e.data.userMessage]);
            else if (e.event === 'delta') {
              text += e.data.text;
              setDraft(text);
              setActivity(null);
            } else if (e.event === 'tool') setActivity(t(TOOL_LABEL[e.data.name] ?? 'working'));
            else if (e.event === 'done') {
              setMessages((m) => [...m, e.data.message]);
              setDraft('');
            } else if (e.event === 'error') setError(e.data.message);
          },
          abort.signal,
        );
      } catch (e) {
        if (!abort.signal.aborted) setError(e instanceof ApiError ? e.message : t('unreachable'));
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

  const send = () => {
    const msg = input.trim();
    if (!msg) return;
    setInput('');
    void run('chat', msg);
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
  };

  const enabled = !!teacher?.enabled;

  return (
    <div className="page teacher" data-testid="teacher" data-busy={String(busy)} data-enabled={String(enabled)}>
      <div className="section-head">
        <div>
          <h1>{t('title')}</h1>
          <p className="lead">{t('lead')}</p>
        </div>
        {teacher && <span className={`badge ${enabled ? 'good' : ''}`} data-testid="teacher-mode">{t('runsOn', { mode: t(MODE_LABEL[teacher.mode]) })}</span>}
      </div>

      {!enabled && (
        <section className="card notice">
          <h2>{t('notSetUpTitle')}</h2>
          <p>{t('notSetUpText')}</p>
          <Link className="btn tiny" to="/einstellungen">{t('toSettings')}</Link>
        </section>
      )}

      <div className="teacher-layout">
        <section className="card chat">
          <div className="row between">
            <div className="row">
              <button type="button" className="btn primary" disabled={!enabled || busy} onClick={() => void run('evaluation')} data-testid="evaluate">{t('evaluate')}</button>
              <button type="button" className="btn" disabled={!enabled || busy} onClick={() => void run('weekly')} data-testid="weekly">{t('weekly')}</button>
            </div>
            {messages.length > 0 && <button type="button" className="btn tiny" disabled={busy} onClick={() => void clearChat()}>{t('clearChat')}</button>}
          </div>
          <div className="messages" data-testid="messages">
            {messages.length === 0 && !busy && (
              <p className="muted empty">
                {t(enabled ? 'emptyEnabled' : 'emptyDisabled')}
              </p>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`msg ${m.role}`} data-role={m.role} data-kind={m.kind} data-tools={m.tools.join(',')}>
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
              <div className="msg assistant pending">
                {draft && <SafeMarkdown text={draft} />}
                {activity && <p className="activity"><i className="pulse" /> {t('teacherActivity', { activity })}</p>}
              </div>
            )}
            {error && <div className="error-box" role="alert" data-testid="teacher-error">{error}</div>}
            <div ref={endRef} />
          </div>
          <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <textarea
              ref={inputRef} value={input} rows={2} placeholder={!enabled ? t('placeholderDisabled') : answering?.question ? t('placeholderAnswer', { question: answering.question }) : t('placeholder')} disabled={!enabled || busy} maxLength={4000}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              data-testid="chat-input"
            />
            {busy ? (
              <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>{t('cancel')}</button>
            ) : (
              <button type="submit" className="btn primary" disabled={!enabled || !input.trim()} data-testid="chat-send">{t('send')}</button>
            )}
          </form>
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
            {feedback.map((f) => <FeedbackCard key={f.id} feedback={f} teacherEnabled={enabled} onSeen={() => void markSeen(f)} compact />)}
          </div>
        )}
      </section>
    </div>
  );
}