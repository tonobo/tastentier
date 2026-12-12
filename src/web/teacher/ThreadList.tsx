// The learner's chats: a column next to the conversation on wide screens, a drawer on phones and narrow tablets.
// The open chat's own actions (rename, archive, delete) sit in its header (ThreadHeader).

import { useEffect, useRef, useState } from 'react';
import type { ChatThread, ThreadId } from '../../shared/teacherChat';
import { formatDate, type Lang, type Translate } from '../../shared/i18n/core';
import type { teacherMsg } from '../pages/Teacher.i18n';

type T = Translate<typeof teacherMsg.de>;

export function threadTitle(th: ChatThread | null, t: T): string {
  return th?.title?.trim() || t('threadUntitled');
}

export function ThreadList({
  t, lang, threads, currentId, open, onClose, onSelect, onNew, onRestore, enabled,
}: {
  t: T; lang: Lang; threads: ChatThread[]; currentId: ThreadId | null; open: boolean; enabled: boolean;
  onClose: () => void; onSelect: (id: ThreadId) => void; onNew: () => void; onRestore: (id: ThreadId) => void;
}) {
  const [showArchive, setShowArchive] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const live = threads.filter((th) => !th.archived);
  const archived = threads.filter((th) => th.archived);

  // drawer: focus goes in, Escape closes
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const item = (th: ChatThread) => (
    <li key={th.id}>
      <button
        type="button" className={`thread-item${th.id === currentId ? ' current' : ''}`} aria-current={th.id === currentId ? 'true' : undefined}
        onClick={() => { onSelect(th.id); onClose(); }} data-testid="thread-item" data-id={th.id} data-archived={String(th.archived)}
      >
        <span className="thread-name">{threadTitle(th, t)}</span>
        <span className="thread-meta">
          {th.activeRunId ? <><i className="pulse" aria-hidden="true" /> {t('threadRunning')}</> : th.updatedAt ? formatDate(lang, new Date(th.updatedAt), { day: 'numeric', month: 'short' }) : ''}
        </span>
      </button>
      {th.archived && (
        <button type="button" className="btn tiny" onClick={() => onRestore(th.id)} data-testid="thread-restore">{t('threadUnarchive')}</button>
      )}
    </li>
  );

  return (
    <>
      {open && <div className="threads-backdrop" onClick={onClose} aria-hidden="true" />}
      <nav ref={panel} className={`threads${open ? ' open' : ''}`} aria-label={t('threadsAria')} data-testid="threads" data-open={String(open)}>
        <div className="threads-head">
          <span className="threads-title">{t('threadsTitle')}</span>
          <button type="button" className="btn tiny threads-close" onClick={onClose}>{t('threadsClose')}</button>
        </div>
        <button type="button" className="btn thread-new" disabled={!enabled} onClick={() => { onNew(); onClose(); }} data-testid="thread-new">+ {t('threadNew')}</button>
        {live.length === 0 ? <p className="muted small">{t('threadsEmpty')}</p> : <ul className="thread-list">{live.map(item)}</ul>}
        {archived.length > 0 && (
          <>
            <button type="button" className="link-btn small" aria-expanded={showArchive} onClick={() => setShowArchive((v) => !v)} data-testid="thread-archive-toggle">
              {showArchive ? t('threadArchiveHide') : t('threadArchiveShow', { n: archived.length })}
            </button>
            {showArchive && <ul className="thread-list archived">{archived.map(item)}</ul>}
          </>
        )}
      </nav>
    </>
  );
}

/** Title of the open chat with its actions; on narrow screens also the button that opens the chat list. */
export function ThreadHeader({
  t, thread, showThreads, onOpenThreads, onRename, onArchive, onDelete,
}: {
  t: T; thread: ChatThread | null; showThreads: boolean; onOpenThreads: () => void;
  onRename: (title: string) => Promise<void>; onArchive: () => void;
  /** delete the chat for good (asked once more first); not offered while the teacher answers in it */
  onDelete?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => setConfirming(false), [thread?.id]);
  const [title, setTitle] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  return (
    <div className="thread-header" data-testid="thread-header">
      {showThreads && (
        <button type="button" className="btn tiny threads-toggle" onClick={onOpenThreads} data-testid="threads-toggle" aria-haspopup="true">
          <span aria-hidden="true">☰</span> {t('threadsOpen')}
        </button>
      )}
      {editing && thread ? (
        <form
          className="thread-rename"
          onSubmit={(e) => {
            e.preventDefault();
            const v = title.trim();
            setEditing(false);
            if (v && v !== thread.title) void onRename(v);
          }}
        >
          <input ref={input} value={title} maxLength={120} aria-label={t('threadTitleAria')} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} data-testid="thread-title-input" />
          <button type="submit" className="btn tiny primary">{t('threadSave')}</button>
          <button type="button" className="btn tiny" onClick={() => setEditing(false)}>{t('cancel')}</button>
        </form>
      ) : (
        <>
          <p className="thread-current" data-testid="thread-title">{threadTitle(thread, t)}</p>
          {thread && (
            <span className="thread-actions">
              <button type="button" className="link-btn small" onClick={() => { setTitle(thread.title); setEditing(true); }} data-testid="thread-rename">{t('threadRename')}</button>
              <button type="button" className="link-btn small" onClick={onArchive} data-testid="thread-archive">{t('threadArchive')}</button>
              {onDelete && (
                <button type="button" className="link-btn small danger" disabled={!!thread.activeRunId} aria-expanded={confirming} onClick={() => setConfirming(true)} data-testid="thread-delete">{t('threadDelete')}</button>
              )}
            </span>
          )}
          {confirming && thread && onDelete && (
            <div className="thread-delete-confirm" role="alertdialog" aria-label={t('threadDelete')} data-testid="thread-delete-confirm">
              <span className="small">{t('threadDeleteConfirm')}</span>
              <button type="button" className="btn tiny danger" onClick={() => { setConfirming(false); onDelete(); }} data-testid="thread-delete-yes">{t('threadDeleteYes')}</button>
              <button type="button" className="btn tiny" onClick={() => setConfirming(false)}>{t('cancel')}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
