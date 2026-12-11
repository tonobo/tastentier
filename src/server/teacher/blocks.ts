// The writer a teacher run streams its answer into: every change becomes a block event (persisted and pushed by
// the run engine) and the blocks of the finished message are what the events produced.

import { applyBlockEvent, blocksText, type BlockEvent } from '../../shared/chatBlocks.js';
import type { ChatBlock, ChatWidget } from '../../shared/teacherChat.js';

export class BlockWriter {
  readonly blocks: ChatBlock[] = [];

  constructor(private readonly emit: (e: BlockEvent) => void = () => {}) {}

  private push(e: BlockEvent): void {
    applyBlockEvent(this.blocks, e);
    this.emit(e);
  }

  /** Append a block; returns its index. */
  start(block: ChatBlock): number {
    const index = this.blocks.length;
    this.push({ type: 'block_start', index, block });
    return index;
  }

  appendText(index: number, text: string): void {
    if (!text) return;
    this.push({ type: 'text_delta', index, text });
  }

  appendThinking(index: number, text: string): void {
    if (!text) return;
    this.push({ type: 'thinking_delta', index, text });
  }

  /** A whole text block at once. */
  text(text: string): number {
    return this.start({ type: 'text', text });
  }

  /** Continue the last block when it is text, else start a text block (streams of old runners: plain deltas). */
  delta(text: string): void {
    if (!text) return;
    const last = this.blocks.length - 1;
    if (this.blocks[last]?.type === 'text') this.appendText(last, text);
    else this.text(text);
  }

  tool(toolUseId: string, name: string, label: string, input: unknown): number {
    return this.start({ type: 'tool', toolUseId, name, label, input, status: 'running' });
  }

  endTool(index: number, status: 'ok' | 'error', summary?: string): void {
    const b = this.blocks[index];
    if (b?.type !== 'tool' || b.status !== 'running') return;
    this.push({ type: 'tool_end', index, status, ...(summary !== undefined ? { summary } : {}) });
  }

  /** Close every tool card that is still running (the run ended under it). */
  failOpenTools(summary?: string): void {
    this.blocks.forEach((b, i) => {
      if (b.type === 'tool' && b.status === 'running') this.endTool(i, 'error', summary);
    });
  }

  widget(widget: ChatWidget): number {
    return this.start({ type: 'widget', widget });
  }

  /** The plain text of the answer so far. */
  plainText(): string {
    return blocksText(this.blocks);
  }

  /** Whether anything a learner can see was written. */
  hasContent(): boolean {
    return this.blocks.some((b) => b.type !== 'thinking' || b.text.trim() !== '');
  }
}
