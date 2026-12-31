import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type Directive, type Feedback, type TeacherNote } from '../api';
import { FeedbackCard } from '../components/Feedback';
import { formatDate, type Translate } from '../../shared/i18n/core';
import type { ChatCommand } from '../../shared/teacherChat';
import { openRuns } from '../teacher/chatState';
import { ChatConversation, type ChatConversationHandle } from '../teacher/ChatConversation';
import { ThreadHeader, ThreadList } from '../teacher/ThreadList';
import { useChatViewer, useSharedTeacherChat } from '../teacher/TeacherChatProvider';
import { useLang, useT } from '../i18n';
import { useApp, useDataLang } from '../state';
import { usePianoActions } from '../pianoNav/registry';
import { teacherMsg } from './Teacher.i18n';
import './teacher.css';

type T = Translate<typeof teacherMsg.de>;
type Key = keyof typeof teacherMsg.de;

const DIRECTIVE_TOOLS = ['set_focus', 'set_pace', 'set_tempo_target', 'set_learn_mode', 'prescribe_drill', 'pause_new', 'revoke_directive'];
const DIRECTIVE_LABEL: Record<Directive['kind'], Key> = { focus: 'directiveFocus', pace: 'directivePace', tempo: 'directiveTempo', learnOnly: 'directiveLearnOnly', drill: 'directiveDrill', pauseNew: 'directivePauseNew' };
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
    case 'learnOnly': return t('learnOnlySummary', { title });
    case 'pace': return t(p.pace === 'slower' ? 'paceSlower' : p.pace === 'faster' ? 'paceFaster' : 'paceNormal');
    case 'drill': return drill ? t(drill) : '';
    case 'pauseNew': return t('noNewLessons');
  }
}
const MODE_LABEL = { 'api-key': 'modeApiKey', abo: 'modeSubscription', lokal: 'modeLocal', aus: 'modeOff' } as const;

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
  const { teacher, refreshPlan, toast } = useApp();
  // piano navigation: no main action here, the chat is for the mouse and the computer keyboard
  usePianoActions({ main: null });
  const t = useT(teacherMsg);
  const lang = useLang();
  const dataLang = useDataLang();
  const [search] = useSearchParams();
  const [notes, setNotes] = useState<TeacherNote[]>([]);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [directives, setDirectives] = useState<Directive[]>([]);
  const [allFeedback, setAllFeedback] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const convRef = useRef<ChatConversationHandle>(null);
  const notesRef = useRef<HTMLElement>(null);

  const loadNotes = useCallback(() => {
    api.teacherNotes().then((r) => setNotes(r.notes), () => {});
    api.feedback().then((r) => setFeedback(r.feedback), () => {});
    api.directives().then((r) => setDirectives(r.directives), () => {});
    // directive titles come in the learner's language
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataLang]);
  useEffect(() => loadNotes(), [loadNotes]);

  // the same chat as the floating panel: threads and runs go on across pages
  const shared = useSharedTeacherChat();
  const { chat } = shared;
  const { onRunDone } = shared;
  useEffect(() => onRunDone(loadNotes), [onRunDone, loadNotes]);
  useChatViewer(true);
  const busy = openRuns(chat.chat).length > 0 || chat.sending;
  const threadsMode = chat.mode === 'threads';

  // "Reply to the teacher" on a feedback card leads here with the question in mind
  const answering = feedback.find((f) => f.id === search.get('antwort'));
  useEffect(() => {
    if (search.get('antwort')) convRef.current?.focus();
  }, [search]);

  const command = (c: ChatCommand) => {
    if (c !== 'notes') return false;
    notesRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    notesRef.current?.focus({ preventScroll: true });
    return true;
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
  const empty = chat.chat.messages.length === 0;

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
            onNew={() => { chat.newThread(); convRef.current?.focus(); }}
            onRestore={(id) => void threadAction(() => chat.setArchived(id, false))}
          />
        )}
        <ChatConversation
          ref={convRef} chat={chat} t={t} lang={lang} enabled={enabled} ariaLabel={t('chatAria')} suggestions foot
          placeholder={!enabled ? t('placeholderDisabled') : answering?.question ? t('placeholderAnswer', { question: answering.question }) : t('placeholder')}
          onCommand={command} answerFooter={(m) => <MetaLinks tools={m.tools} t={t} />}
          top={(
            <>
              {threadsMode && (
                <ThreadHeader
                  t={t} thread={chat.current} showThreads onOpenThreads={() => setDrawer(true)}
                  onRename={(title) => threadAction(() => chat.rename(chat.currentId!, title))}
                  onArchive={() => void threadAction(() => chat.setArchived(chat.currentId!, true), t('threadArchived'))}
                  onDelete={() => void threadAction(() => chat.deleteThread(chat.currentId!), t('threadDeleted'))}
                />
              )}
              <div className="quick-actions">
                <button type="button" className="btn primary" disabled={!enabled} onClick={() => void convRef.current?.send('evaluation')} data-testid="evaluate">{t('evaluate')}</button>
                <button type="button" className="btn" disabled={!enabled} onClick={() => void convRef.current?.send('weekly')} data-testid="weekly">{t('weekly')}</button>
                {empty && <p className="muted small quick-help">{t('quickHelp')}</p>}
              </div>
            </>
          )}
        />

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
