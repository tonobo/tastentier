// Message box: Enter sends, Shift+Enter makes a new line, "/" opens a small list of commands (arrow keys,
// Enter/Tab picks, Escape closes). Typing and sending stay possible while the teacher writes – the message waits.

import { forwardRef, useId, useState } from 'react';
import { CHAT_COMMANDS, type ChatCommand } from '../../shared/teacherChat';
import type { Translate } from '../../shared/i18n/core';
import type { teacherMsg } from '../pages/Teacher.i18n';
import { matchCommands, moveSelection, parseCommand } from './commands';

type T = Translate<typeof teacherMsg.de>;

const COMMAND_TEXT: Record<ChatCommand, keyof typeof teacherMsg.de> = {
  auswerten: 'cmdAuswerten', woche: 'cmdWoche', neu: 'cmdNeu', notizen: 'cmdNotizen', stopp: 'cmdStopp',
};

export interface ComposerProps {
  t: T;
  enabled: boolean;
  running: boolean;
  placeholder: string;
  /** the commands this server supports (default: all) */
  commands?: readonly ChatCommand[];
  onSend: (text: string) => Promise<boolean> | boolean;
  onCommand: (c: ChatCommand) => void;
  onStop: () => void;
}

export const Composer = forwardRef<HTMLTextAreaElement, ComposerProps>(function Composer({ t, enabled, running, placeholder, commands: available = CHAT_COMMANDS, onSend, onCommand, onStop }, ref) {
  const [input, setInput] = useState('');
  const [sel, setSel] = useState(0);
  const [closed, setClosed] = useState(false);
  const listId = useId();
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
    if (!text) return;
    const cmd = parseCommand(text);
    if (cmd && available.includes(cmd)) return run(cmd);
    setInput('');
    // a failed send is offered again with "try again" next to the error
    await onSend(text);
  };

  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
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
        <button type="submit" className="btn primary" disabled={!enabled || !input.trim()} data-testid="chat-send">{t('send')}</button>
      </div>
    </form>
  );
});
