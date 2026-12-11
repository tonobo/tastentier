// Building the blocks of an assistant message from the run's event stream – the same reducer on the server (which
// stores the finished message) and on the client (which renders the message while it is being built).

import type { ChatBlock, RunEvent } from './teacherChat.js';

/** The events of a run that change the blocks of the assistant message. */
export type BlockEvent = WithoutSeq<Extract<RunEvent, { type: 'block_start' | 'text_delta' | 'thinking_delta' | 'tool_end' }>>;

/** A run event before the engine numbered it. */
export type WithoutSeq<E> = E extends unknown ? Omit<E, 'seq' | 'runId'> : never;

/** Apply one block event to `blocks` (mutates and returns it). Unknown indexes are ignored. */
export function applyBlockEvent(blocks: ChatBlock[], ev: BlockEvent): ChatBlock[] {
  switch (ev.type) {
    case 'block_start':
      blocks[ev.index] = structuredClone(ev.block);
      break;
    case 'text_delta': {
      const b = blocks[ev.index];
      if (b?.type === 'text') b.text += ev.text;
      break;
    }
    case 'thinking_delta': {
      const b = blocks[ev.index];
      if (b?.type === 'thinking') b.text += ev.text;
      break;
    }
    case 'tool_end': {
      const b = blocks[ev.index];
      if (b?.type === 'tool') {
        b.status = ev.status;
        if (ev.summary !== undefined) b.summary = ev.summary;
      }
      break;
    }
  }
  return blocks;
}

/** The plain text of an answer: its text blocks, separated by a blank line. */
export function blocksText(blocks: readonly ChatBlock[]): string {
  return blocks.filter((b): b is Extract<ChatBlock, { type: 'text' }> => b.type === 'text').map((b) => b.text.trim()).filter(Boolean).join('\n\n');
}
