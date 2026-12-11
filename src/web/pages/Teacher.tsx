import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type Directive, type Feedback, type TeacherNote } from '../api';
import { FeedbackCard } from '../components/Feedback';
import { capitalize } from '../../shared/format';
import { formatDate, type Translate } from '../../shared/i18n/core';
import { CHAT_COMMANDS, type ChatCommand, type ChatMessage } from '../../shared/teacherChat';
import { failedRun, openRuns, retryRequest, runOf, runningRun, type RunView } from '../teacher/chatState';
import { Composer } from '../teacher/Composer';
import { ModelPicker, type ModelPickerHandle } from '../teacher/ModelPicker';
import { hasChoice, modelLabel } from '../teacher/models';
import { imageFiles, useAttachmentDrafts } from '../teacher/useAttachmentDrafts';
import { Blocks, MessageView } from '../teacher/MessageView';
import { ThreadHeader, ThreadList } from '../teacher/ThreadList';
import { detectTransport } from '../teacher/transport';
import { useStickToBottom } from '../teacher/useStickToBottom';
import { useTeacherChat } from '../teacher/useTeacherChat';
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
/** Commands that need threads (a server without them has one conversation). */
const THREAD_COMMANDS: ChatCommand[] = ['new', 'model'];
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

/** Where to see what the teacher changed with its tools. */
function MetaLinks({ tools, t }: { tools: string[]; t: T }) {
  const links = [
    tools.includes('set_daily_plan') && <Link key="plan" to="/">{t('metaPlan')}</Link>,
    tools.includes('give_feedback') && <Link key="fb" to="/">{t('metaFeedback')}</Link>,
    tools.some((x) => DIRECTIVE_TOOLS.includes(x)) && <span key="dir">{t('metaDirectives')}</span>,
    tools.includes('assign_exercise') && <Link key="ex" to="/stuecke">{t('metaExercise')}</Link>,
    (tools.includes('add_teacher_note') || tools.includes('update_teacher_note')) && <span key="notes">{t('metaNotes')}</span>,
  ].filter(Boolean);
  return links.length ? <p className="msg-meta">{links}</p> : null;
}

export function TeacherPage() {
  const { teacher, refresh, refreshPlan, toast } = useApp();
  const t = useT(teacherMsg);
  const lang = useLang();
  const dataLang = useDataLang();
  const [search] = useSearchParams();
  const [notes, setNotes] = useState<TeacherNote[]>([]);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [directives, setDirectives] = useState<Directive[]>([]);
  const [allFeedback, setAllFeedback] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [dragging, setDragging] = useState(false);
  const pickerRef = useRef<ModelPickerHandle>(null);
  const drafts = useAttachmentDrafts();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const notesRef = useRef<HTMLElement>(null);
  const tRef = useRef(t);
  tRef.current = t;

  const loadNotes = useCallback(() => {
    api.teacherNotes().then((r) => setNotes(r.notes), () => {});
    api.feedback().then((r) => setFeedback(r.feedback), () => {});
    api.directives().then((r) => setDirectives(r.directives), () => {});
    // directive titles come in the learner's language
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataLang]);
  useEffect(() => loadNotes(), [loadNotes]);

  const chat = useTeacherChat({
    // an older server without threads: its tool events carry only names, labelled here
    transport: () => detectTransport({ toolLabel: (name) => capitalize(tRef.current(TOOL_LABEL[name] ?? 'working')) }),
    onRunDone: () => {
      loadNotes();
      void refresh();
      void refreshPlan();
    },
  });
  const { chat: state } = chat;
  const running = runningRun(state);
  const open = openRuns(state);
  const busy = open.length > 0 || chat.sending;
  const threadsMode = chat.mode === 'threads';
  const failed = failedRun(state);
  const { listRef, endRef, hasNew, scrollToEnd } = useStickToBottom();

  // "Reply to the teacher" on a feedback card leads here with the question in mind
  const answering = feedback.find((f) => f.id === search.get('antwort'));
  useEffect(() => {
    if (search.get('antwort')) inputRef.current?.focus();
  }, [search]);

  const send = useCallback(
    (kind: ChatMessage['kind'], message?: string, attachmentIds?: string[]) => {
      scrollToEnd();
      return chat.send(kind, message, attachmentIds);
    },
    [chat, scrollToEnd],
  );
  const command = (c: ChatCommand) => {
    if (c === 'review') void send('evaluation');
    else if (c === 'weekly') void send('weekly');
    else if (c === 'stop') void chat.stop();
    else if (c === 'new') {
      chat.newThread();
      inputRef.current?.focus();
    } else if (c === 'notes') {
      notesRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      notesRef.current?.focus({ preventScroll: true });
    } else if (c === 'model') pickerRef.current?.open();
  };
  const retry = (run: RunView) => {
    const req = retryRequest(state, run);
    if (req) void send(req.kind, req.message, req.attachmentIds);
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
  const threadAction = async (fn: () => Promise<void>, done?: string) => {
    try {
      await fn();
      if (done) toast({ kind: 'info', title: done });
    } catch (e) {
      toast({ kind: 'error', title: t('threadActionFailed'), text: e instanceof Error ? e.message : undefined });
    }
  };

  const enabled = !!teacher?.enabled;
  const shownFeedback = allFeedback ? feedback : feedback.slice(0, FEEDBACK_SHOWN);
  const choosable = hasChoice(chat.models) ? chat.models : null;
  const commands = useMemo(
    () => CHAT_COMMANDS.filter((c) => (threadsMode || !THREAD_COMMANDS.includes(c)) && (c !== 'model' || !!choosable)),
    [threadsMode, choosable],
  );
  const canAttach = chat.canAttach && enabled;
  const nameOf = useCallback((id: string) => modelLabel(chat.models, id), [chat.models]);
  const messages = state.messages;
  // a run whose question is not known yet (picked up after a reload, before its first event)
  const orphanDraft = Object.values(state.runs).find((r) => r.status === 'running' && !r.userMessageId);

  const draftView = (r: RunView) => {
    const blocks = r.draft.filter(Boolean);
    const last = blocks[blocks.length - 1];
    const writing = !!last && last.type === 'text' && !!last.text;
    return (
      <div className="msg assistant pending" data-testid="teacher-pending" data-run={r.id}>
        <Blocks blocks={r.draft} t={t} streaming />
        {!writing && !(last && last.type === 'thinking') && <p className="activity"><i className="pulse" /> {t('teacherActivity', { activity: t('thinking') })}</p>}
      </div>
    );
  };
  const afterUser = (m: ChatMessage) => {
    const r = runOf(state, m.id);
    if (!r) return null;
    if (r.status === 'running') return draftView(r);
    if (r.status === 'stopped') return <p className="muted small run-note" data-testid="teacher-stopped">{t('stopped')}</p>;
    if (r.status === 'error' && r === failed)
      return (
        <div className="error-box teacher-problem" role="alert" data-testid="teacher-error">
          <span>{r.error?.message || t('runFailed')}</span>
          <button type="button" className="btn tiny" onClick={() => retry(r)} data-testid="teacher-retry">{t('retry')}</button>
        </div>
      );
    return null;
  };

  return (
    <div className="page teacher" data-testid="teacher" data-busy={String(busy)} data-enabled={String(enabled)} data-mode={chat.mode}>
      <h1>{t('title')}</h1>
      <p className="lead">{t('lead')}</p>

      {!enabled && (
        <section className="card notice">
          <h2>{t('notSetUpTitle')}</h2>
          <p>{t('notSetUpText')}</p>
          <Link className="btn tiny" to="/einstellungen">{t('toSettings')}</Link>
        </section>
      )}

      <div className={`teacher-layout${threadsMode ? ' with-threads' : ''}`}>
        {threadsMode && (
          <ThreadList
            t={t} lang={lang} threads={chat.threads} currentId={chat.currentId} open={drawer} enabled={enabled}
            onClose={() => setDrawer(false)} onSelect={chat.selectThread}
            onNew={() => { chat.newThread(); inputRef.current?.focus(); }}
            onRestore={(id) => void threadAction(() => chat.setArchived(id, false))}
          />
        )}
        <section
          className={`card chat${dragging ? ' dragging' : ''}`} aria-label={t('chatAria')}
          // images dropped anywhere on the chat go into the message box
          onDragOver={(e) => {
            if (!canAttach || !e.dataTransfer.types.includes('Files')) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={(e) => {
            if (!canAttach) return;
            e.preventDefault();
            setDragging(false);
            drafts.add(imageFiles(e.dataTransfer));
            inputRef.current?.focus();
          }}
        >
          {dragging && <div className="drop-overlay" aria-hidden="true">{t('dropHere')}</div>}
          <a className="skip-link inline-skip" href="#teacher-input" onClick={(e) => { e.preventDefault(); inputRef.current?.focus(); }}>{t('skipToInput')}</a>
          {threadsMode && (
            <ThreadHeader
              t={t} thread={chat.current} showThreads onOpenThreads={() => setDrawer(true)}
              onRename={(title) => threadAction(() => chat.rename(chat.currentId!, title))}
              onArchive={() => void threadAction(() => chat.setArchived(chat.currentId!, true), t('threadArchived'))}
            />
          )}
          <div className="quick-actions">
            <button type="button" className="btn primary" disabled={!enabled} onClick={() => void send('evaluation')} data-testid="evaluate">{t('evaluate')}</button>
            <button type="button" className="btn" disabled={!enabled} onClick={() => void send('weekly')} data-testid="weekly">{t('weekly')}</button>
            <p className="muted small quick-help">{t('quickHelp')}</p>
          </div>
          <div className="messages-wrap">
            <div className="messages" data-testid="messages" ref={listRef} aria-live="polite" aria-busy={!!running} data-thread={chat.currentId ?? ''} data-loading={String(chat.loadingMessages)}>
              {messages.length === 0 && !busy && !chat.loadingMessages && (
                <p className="muted empty">{t(enabled ? 'emptyEnabled' : 'emptyDisabled')}</p>
              )}
              {messages.map((m) => (
                <Fragment key={m.id}>
                  <MessageView m={m} t={t} modelName={nameOf}>
                    {m.role === 'user' && m.queued && (
                      <span className="queued-note" data-testid="queued-note">
                        {t('queued')}
                        {runOf(state, m.id) && (
                          <button type="button" className="link-btn small" onClick={() => void chat.stop(runOf(state, m.id)!.id)} data-testid="queued-cancel">{t('queuedCancel')}</button>
                        )}
                      </span>
                    )}
                    {m.role === 'assistant' && <MetaLinks tools={m.tools} t={t} />}
                  </MessageView>
                  {m.role === 'user' && afterUser(m)}
                </Fragment>
              ))}
              {orphanDraft && draftView(orphanDraft)}
              {chat.sending && !running && open.length === 0 && (
                <div className="msg assistant pending" data-testid="teacher-pending">
                  <p className="activity"><i className="pulse" /> {t('teacherActivity', { activity: t('thinking') })}</p>
                </div>
              )}
              {chat.sendError && (
                <div className="error-box teacher-problem" role="alert" data-testid="teacher-error">
                  <span>{chat.sendError.message || t('unreachable')}</span>
                  <button type="button" className="btn tiny" onClick={() => { const r = chat.sendError!.request; chat.dismissError(); void send(r.kind, r.message, r.attachmentIds); }} data-testid="teacher-retry">{t('retry')}</button>
                </div>
              )}
              <div className="messages-end" ref={endRef} aria-hidden="true" />
            </div>
            {hasNew && (
              <button type="button" className="new-pill" onClick={() => scrollToEnd(true)} data-testid="new-messages">{t('newMessages')}</button>
            )}
          </div>
          {running && open.some((r) => r.status === 'queued') && <p className="muted small queue-hint" data-testid="queue-hint">{t('queueHint')}</p>}
          {enabled && !busy && (
            <div className="suggestions" data-testid="suggestions">
              <span className="muted small">{t(messages.length ? 'suggestMore' : 'suggestTitle')}</span>
              {SUGGESTIONS.map((k) => (
                <button key={k} type="button" className="suggestion" onClick={() => void send('chat', t(k))} data-suggestion={k}>{t(k)}</button>
              ))}
            </div>
          )}
          <Composer
            ref={inputRef} t={t} enabled={enabled} running={!!running || open.length > 0} commands={commands}
            placeholder={!enabled ? t('placeholderDisabled') : answering?.question ? t('placeholderAnswer', { question: answering.question }) : t('placeholder')}
            onSend={(text, ids) => send('chat', text || undefined, ids)} onCommand={command} onStop={() => void chat.stop()}
            drafts={canAttach ? drafts : undefined}
            bar={choosable && threadsMode ? <ModelPicker ref={pickerRef} models={choosable} choice={chat.choice} onChange={(c) => void threadAction(() => chat.setChoice(c))} t={t} lang={lang} /> : undefined}
          />
          <div className="chat-foot">
            <span className="muted small">{t('enterHint')} {t('commandHint')}</span>
          </div>
          <p className="visually-hidden" role="status">{running ? t('answering') : ''}</p>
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
          <section className="card notes" data-testid="notes" ref={notesRef} tabIndex={-1}>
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
