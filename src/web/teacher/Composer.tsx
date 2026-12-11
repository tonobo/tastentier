// Message box: Enter sends, Shift+Enter makes a new line, "/" opens a small list of commands (arrow keys,
// Enter/Tab picks, Escape closes). Typing and sending stay possible while the teacher writes – the message waits.

import { forwardRef, useId, useRef, useState, type ReactNode } from 'react';
import { CHAT_COMMANDS, type ChatCommand } from '../../shared/teacherChat';
import type { Translate } from '../../shared/i18n/core';
import type { teacherMsg } from '../pages/Teacher.i18n';
import { AttachmentTray } from './Attachments';
import { matchCommands, moveSelection, parseCommand } from './commands';
import { imageFiles, type AttachmentDrafts } from './useAttachmentDrafts';

type T = Translate<typeof teacherMsg.de>;

const COMMAND_TEXT: Record<ChatCommand, keyof typeof teacherMsg.de> = {
  review: 'cmdReview', weekly: 'cmdWeekly', new: 'cmdNew', notes: 'cmdNotes', stop: 'cmdStop', model: 'cmdModel',
};

export interface ComposerProps {
  t: T;
  enabled: boolean;
  running: boolean;
  placeholder: string;
  /** the commands this server supports (default: all) */
  commands?: readonly ChatCommand[];
  /** text (may be empty when images go along) and the ids of the uploaded images */
  onSend: (text: string, attachmentIds: string[]) => Promise<boolean> | boolean;
  /** images waiting to be sent; absent: the server takes no images */
  drafts?: AttachmentDrafts;
  /** more controls in the bar under the text box (model choice) */
  bar?: ReactNode;
  onCommand: (c: ChatCommand) => void;
  onStop: () => void;
}

export const Composer = forwardRef<HTMLTextAreaElement, ComposerProps>(function Composer({ t, enabled, running, placeholder, commands: available = CHAT_COMMANDS, onSend, onCommand, onStop, drafts, bar }, ref) {
  const [input, setInput] = useState('');
  const [sel, setSel] = useState(0);
  const [closed, setClosed] = useState(false);
  const listId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const images = drafts?.ready ?? [];
  const uploading = !!drafts?.busy;
  const canSend = enabled && !uploading && (!!input.trim() || images.length > 0);
  const commands = closed ? [] : matchCommands(input).filter((c) => available.includes(c));
  const open = commands.length > 0;
  const active = open ? Math.min(Math.max(sel, 0), commands.length - 1) : -1;

  const run = (c: ChatCommand) => {
    setInput('');
    setSel(0);
    onCommand(c);
  };
  const submit = async () => {
    const text = input.trim();
    if (!text && !images.length) return;
    const cmd = images.length ? null : parseCommand(text);
    if (cmd && available.includes(cmd)) return run(cmd);
    if (uploading) return;
    setInput('');
    drafts?.clear();
    // a failed send is offered again with "try again" next to the error
    await onSend(text, images);
  };

  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      {drafts && <AttachmentTray drafts={drafts} t={t} />}
      <div className="composer-row">
      <div className="composer-field">
        {open && (
          <ul className="command-popup" id={listId} role="listbox" aria-label={t('commandsAria')} data-testid="command-popup">
            {commands.map((c, i) => (
              <li
                key={c} id={`${listId}-${c}`} role="option" aria-selected={i === active} data-command={c} className={i === active ? 'active' : ''}
                // keep the focus in the text box
                onMouseDown={(e) => e.preventDefault()} onClick={() => run(c)}
              >
                <code>/{c}</code> <span>{t(COMMAND_TEXT[c])}</span>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={ref} value={input} rows={2} placeholder={placeholder} disabled={!enabled} maxLength={4000}
          aria-label={t('inputAria')} enterKeyHint="send" id="teacher-input"
          role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? listId : undefined}
          aria-activedescendant={open && active >= 0 ? `${listId}-${commands[active]}` : undefined}
          onChange={(e) => { setInput(e.target.value); setClosed(false); setSel(0); }}
          onPaste={(e) => {
            // a pasted screenshot arrives as a file
            const files = drafts ? imageFiles(e.clipboardData) : [];
            if (!files.length) return;
            if (!e.clipboardData.getData('text/plain')) e.preventDefault();
            drafts!.add(files);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              setSel(moveSelection(active, commands.length, e.key));
            } else if (open && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) {
              e.preventDefault();
              run(commands[active]!);
            } else if (open && e.key === 'Escape') {
              e.preventDefault();
              setClosed(true);
            } else if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          data-testid="chat-input"
        />
      </div>
      <div className="composer-buttons">
        {running && (
          <button type="button" className="btn" onClick={onStop} aria-label={t('stopAria')} data-testid="chat-stop">
            <i className="stop-square" aria-hidden="true" /> {t('stop')}
          </button>
        )}
        <button type="submit" className="btn primary" disabled={!canSend} data-testid="chat-send">{t('send')}</button>
      </div>
      </div>
      {(drafts || bar) && (
        <div className="composer-bar">
          {drafts && (
            <>
              <button type="button" className="btn tiny attach-button" disabled={!enabled} onClick={() => fileInput.current?.click()} data-testid="attach-button">
                <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16"><path d="M21 12.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l9.2-9.2a3.7 3.7 0 015.2 5.2l-9.2 9.2a1.8 1.8 0 01-2.6-2.6l8.5-8.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                {t('attach')}
              </button>
              <input
                ref={fileInput} type="file" accept="image/*" multiple hidden data-testid="attach-input"
                onChange={(e) => { drafts.add(Array.from(e.target.files ?? [])); e.target.value = ''; }}
              />
            </>
          )}
          {bar}
        </div>
      )}
    </form>
  );
});
