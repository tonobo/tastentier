// The conversation itself – messages, the answer being written, errors with "try again", the queue, example
// questions and the message box – shared by the /lehrer page and the floating panel. Images dropped anywhere on it
// go into the message box.

import { Fragment, forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react';
import { CHAT_COMMANDS, type ChatCommand, type ChatMessage, type PageContext } from '../../shared/teacherChat';
import type { Lang, Translate } from '../../shared/i18n/core';
import type { teacherMsg } from '../pages/Teacher.i18n';
import { failedRun, openRuns, retryRequest, runOf, runningRun, type RunView, type SendRequest } from './chatState';
import { Composer } from './Composer';
import { threadTitle } from './ThreadList';
import { Blocks, MessageView } from './MessageView';
import { ModelPicker, type ModelPickerHandle } from './ModelPicker';
import { hasChoice, modelLabel } from './models';
import { imageFiles, useAttachmentDrafts } from './useAttachmentDrafts';
import { useStickToBottom } from './useStickToBottom';
import type { TeacherChat } from './useTeacherChat';

type T = Translate<typeof teacherMsg.de>;

const SUGGESTIONS = ['suggestToday', 'suggestSpot', 'suggestReading', 'suggestSongs'] as const;

export interface ChatConversationHandle {
  send: (kind: ChatMessage['kind'], message?: string, attachmentIds?: string[]) => Promise<boolean>;
  focus: () => void;
}

export interface ChatConversationProps {
  chat: TeacherChat;
  t: T;
  lang: Lang;
  enabled: boolean;
  className?: string;
  ariaLabel: string;
  placeholder: string;
  /** inside the card, above the messages (header, quick actions) */
  top?: ReactNode;
  /** shown instead of the default sentence while the chat is empty */
  empty?: ReactNode;
  /** example questions while the chat is empty */
  suggestions?: boolean;
  /** "Enter sends" line under the box */
  foot?: boolean;
  /** the page the learner is on: sent with chat messages (not with /review or /weekly) */
  context?: PageContext | null;
  /** above the message box (the chip naming that page) */
  aboveInput?: ReactNode;
  /** commands the host handles itself (/notes on the page); return true when handled */
  onCommand?: (c: ChatCommand) => boolean;
  /** commands offered (default: all the chat supports) */
  commands?: readonly ChatCommand[];
  /** a link inside an answer was followed (the panel closes) */
  onNavigate?: () => void;
  /** id of the text box */
  inputId?: string;
  /** more than the messages: the "MetaLinks" under an answer */
  answerFooter?: (m: ChatMessage) => ReactNode;
}

export const ChatConversation = forwardRef<ChatConversationHandle, ChatConversationProps>(function ChatConversation(
  { chat, t, lang, enabled, className = '', ariaLabel, placeholder, top, empty, suggestions = false, foot = false, context, aboveInput, onCommand, commands: offered, onNavigate, inputId, answerFooter },
  ref,
) {
  const { chat: state } = chat;
  const [dragging, setDragging] = useState(false);
  const pickerRef = useRef<ModelPickerHandle>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const drafts = useAttachmentDrafts();
  const running = runningRun(state);
  const open = openRuns(state);
  const busy = open.length > 0 || chat.sending;
  const failed = failedRun(state);
  const { listRef, endRef, hasNew, scrollToEnd } = useStickToBottom();
  const threadsMode = chat.mode === 'threads';

  const send = useCallback(
    (kind: ChatMessage['kind'], message?: string, attachmentIds?: string[], ctx: PageContext | null | undefined = context) => {
      scrollToEnd();
      return chat.send(kind, message, attachmentIds, kind === 'chat' && ctx ? ctx : undefined);
    },
    [chat, scrollToEnd, context],
  );
  const resend = (req: SendRequest) => void send(req.kind, req.message, req.attachmentIds, req.context ?? null);
  useImperativeHandle(ref, () => ({ send: (k, m, a) => send(k, m, a), focus: () => inputRef.current?.focus() }), [send]);

  const choosable = hasChoice(chat.models) ? chat.models : null;
  const commands = useMemo(
    () => (offered ?? CHAT_COMMANDS).filter((c) => (threadsMode || (c !== 'new' && c !== 'model')) && (c !== 'model' || !!choosable)),
    [offered, threadsMode, choosable],
  );
  const command = (c: ChatCommand) => {
    if (onCommand?.(c)) return;
    if (c === 'review') void send('evaluation');
    else if (c === 'weekly') void send('weekly');
    else if (c === 'stop') void chat.stop();
    else if (c === 'new') {
      // "/new" from a chat takes the gist of that chat along (a long chat is not meant to grow forever)
      chat.newThread({ continueFrom: true });
      inputRef.current?.focus();
    } else if (c === 'model') pickerRef.current?.open();
  };
  const threadAction = (fn: () => Promise<void>) => void fn().catch(() => {});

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
          <button type="button" className="btn tiny" onClick={() => { const req = retryRequest(state, r); if (req) resend(req); }} data-testid="teacher-retry">{t('retry')}</button>
        </div>
      );
    return null;
  };

  return (
    <section
      className={`card chat${dragging ? ' dragging' : ''} ${className}`} aria-label={ariaLabel}
      onDragOver={(e) => {
        if (!enabled || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!enabled) return;
        e.preventDefault();
        setDragging(false);
        drafts.add(imageFiles(e.dataTransfer));
        inputRef.current?.focus();
      }}
      onClick={(e) => {
        // a link in an answer or a widget leads somewhere else in the app
        if (onNavigate && (e.target as HTMLElement).closest('a[href]')) onNavigate();
      }}
    >
      {dragging && <div className="drop-overlay" aria-hidden="true">{t('dropHere')}</div>}
      <a className="skip-link inline-skip" href={`#${inputId ?? 'teacher-input'}`} onClick={(e) => { e.preventDefault(); inputRef.current?.focus(); }}>{t('skipToInput')}</a>
      {top}
      <div className="messages-wrap">
        <div className="messages" data-testid="messages" ref={listRef} aria-live="polite" aria-busy={!!running} data-thread={chat.currentId ?? ''} data-loading={String(chat.loadingMessages)}>
          {messages.length === 0 && !busy && !chat.loadingMessages && chat.continuing && (
            <p className="muted small continuing-note" data-testid="continuing-note">{t('continuing', { title: threadTitle(chat.continuing, t) })}</p>
          )}
          {messages.length === 0 && !busy && !chat.loadingMessages && (empty ?? <p className="muted empty">{t(enabled ? 'emptyEnabled' : 'emptyDisabled')}</p>)}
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
                {m.role === 'assistant' && answerFooter?.(m)}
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
              <button type="button" className="btn tiny" onClick={() => { const r = chat.sendError!.request; chat.dismissError(); resend(r); }} data-testid="teacher-retry">{t('retry')}</button>
            </div>
          )}
          <div className="messages-end" ref={endRef} aria-hidden="true" />
        </div>
        {hasNew && (
          <button type="button" className="new-pill" onClick={() => scrollToEnd(true)} data-testid="new-messages">{t('newMessages')}</button>
        )}
      </div>
      {running && open.some((r) => r.status === 'queued') && <p className="muted small queue-hint" data-testid="queue-hint">{t('queueHint')}</p>}
      {threadsMode && chat.current?.contextFull && !busy && (
        <div className="context-full" role="note" data-testid="context-full">
          <span className="small">{t('contextFull')}</span>
          <button type="button" className="btn tiny primary" onClick={() => { chat.newThread({ continueFrom: true }); inputRef.current?.focus(); }} data-testid="context-full-new">{t('contextFullAction')}</button>
        </div>
      )}
      {/* example questions start a chat; once it runs, the room belongs to the conversation */}
      {suggestions && enabled && !busy && messages.length === 0 && !chat.loadingMessages && (
        <div className="suggestions" data-testid="suggestions">
          <span className="muted small">{t('suggestTitle')}</span>
          {SUGGESTIONS.map((k) => (
            <button key={k} type="button" className="suggestion" onClick={() => void send('chat', t(k))} data-suggestion={k}>{t(k)}</button>
          ))}
        </div>
      )}
      <Composer
        ref={inputRef} t={t} enabled={enabled} running={!!running || open.length > 0} commands={commands} placeholder={placeholder} inputId={inputId}
        onSend={(text, ids) => send('chat', text || undefined, ids)} onCommand={command} onStop={() => void chat.stop()}
        drafts={enabled ? drafts : undefined} above={aboveInput}
        bar={choosable && threadsMode ? <ModelPicker ref={pickerRef} models={choosable} choice={chat.choice} onChange={(c) => threadAction(() => chat.setChoice(c))} t={t} lang={lang} /> : undefined}
      />
      {foot && (
        <div className="chat-foot">
          <span className="muted small">{t('enterHint')} {t('commandHint')}</span>
        </div>
      )}
      <p className="visually-hidden" role="status">{running ? t('answering') : ''}</p>
    </section>
  );
});
