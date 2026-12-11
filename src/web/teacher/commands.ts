// Slash commands of the composer: which ones the popup offers for what is typed, and which one a sent text is.

import { CHAT_COMMANDS, type ChatCommand } from '../../shared/teacherChat';

/** Commands offered while the input is a slash and the start of a command name (nothing else typed yet). */
export function matchCommands(input: string): ChatCommand[] {
  const m = /^\/(\p{L}*)$/u.exec(input.trimStart());
  if (!m) return [];
  const typed = m[1]!.toLowerCase();
  return CHAT_COMMANDS.filter((c) => c.startsWith(typed));
}

/** The command a sent text is ("/weekly", " /Stop "), or null for an ordinary message. */
export function parseCommand(text: string): ChatCommand | null {
  const m = /^\/(\p{L}+)$/u.exec(text.trim());
  if (!m) return null;
  const name = m[1]!.toLowerCase();
  return (CHAT_COMMANDS as readonly string[]).includes(name) ? (name as ChatCommand) : null;
}

/** Arrow keys move through the popup and wrap around. */
export function moveSelection(current: number, count: number, key: 'ArrowUp' | 'ArrowDown'): number {
  if (count <= 0) return -1;
  if (current < 0) return key === 'ArrowDown' ? 0 : count - 1;
  return (current + (key === 'ArrowDown' ? 1 : count - 1)) % count;
}
