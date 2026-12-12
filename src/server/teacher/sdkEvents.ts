// Agent SDK messages → blocks of the answer. Pure (no SDK import, no database): the real runner feeds it every
// message of the query, the unit tests feed it recorded messages.
//
// - text and thinking stream in from the partial messages (`stream_event`, includePartialMessages); when a message
//   was not streamed, its complete text/thinking blocks arrive with the `assistant` message instead
// - tool calls become a tool card when the `assistant` message with the tool_use block arrives (the input is
//   complete then); the `user` message with the tool_result closes it with a one-line summary
// - messages of subagents (parent_tool_use_id set) are ignored

import type { BlockWriter } from './blocks.js';

/** What the mapper needs to know about the tools: labels and summaries in the learner's language. */
export interface ToolDescriber {
  /** `input`: what the tool was called with (the web tools name the query or the address) */
  label(name: string, input?: unknown): string;
  /** one-line outcome of a successful call; `result` is the parsed JSON the tool returned (or its text) */
  summary(name: string, result: unknown, input?: unknown): string | undefined;
  /** the outcome of a failed call */
  failed(name: string): string | undefined;
}

/** MCP tools reach the model as mcp__<server>__<tool>; the app knows them by <tool>. */
export function plainToolName(name: string): string {
  const m = /^mcp__.+?__(.+)$/.exec(name);
  return m ? m[1] : name;
}

type Block = { type: string; [k: string]: unknown };
type AnyMsg = { type: string; [k: string]: unknown };

export class SdkEventMapper {
  /** API message ids whose content arrived as stream events */
  private streamed = new Set<string>();
  private currentMessage: string | null = null;
  /** `${messageId}:${contentIndex}` → index of the block in the answer */
  private streamBlocks = new Map<string, number>();
  /** tool_use id → index of its card */
  private toolBlocks = new Map<string, number>();
  private toolNames = new Map<string, string>();
  private toolInputs = new Map<string, unknown>();
  /** names of all tools called, in order (with repeats) */
  readonly tools: string[] = [];
  sessionId: string | null = null;

  constructor(private readonly out: BlockWriter, private readonly describe: ToolDescriber) {}

  handle(msg: AnyMsg): void {
    if (typeof msg.session_id === 'string' && msg.session_id) this.sessionId = msg.session_id;
    if ('parent_tool_use_id' in msg && msg.parent_tool_use_id !== null && msg.parent_tool_use_id !== undefined) return;
    if (msg.type === 'stream_event') this.streamEvent(msg.event as AnyMsg);
    else if (msg.type === 'assistant') this.assistant(msg.message as { id?: string; content?: Block[] });
    else if (msg.type === 'user') this.user(msg.message as { content?: unknown });
  }

  private streamEvent(ev: AnyMsg): void {
    switch (ev.type) {
      case 'message_start': {
        const id = (ev.message as { id?: string } | undefined)?.id ?? null;
        this.currentMessage = id;
        if (id) this.streamed.add(id);
        break;
      }
      case 'content_block_start': {
        const block = ev.content_block as Block;
        // text blocks start lazily with their first delta (no empty blocks); thinking shows at once
        if (block?.type === 'thinking') this.streamBlock(ev.index as number, 'thinking', String(block.thinking ?? ''));
        else if (block?.type === 'text' && block.text) this.streamBlock(ev.index as number, 'text', String(block.text));
        break;
      }
      case 'content_block_delta': {
        const d = ev.delta as { type: string; text?: string; thinking?: string };
        if (d?.type === 'text_delta' && d.text) this.streamBlock(ev.index as number, 'text', d.text);
        else if (d?.type === 'thinking_delta' && d.thinking) this.streamBlock(ev.index as number, 'thinking', d.thinking);
        break;
      }
    }
  }

  private streamBlock(contentIndex: number, type: 'text' | 'thinking', text: string): void {
    const key = `${this.currentMessage ?? '?'}:${contentIndex}`;
    const index = this.streamBlocks.get(key);
    if (index === undefined) {
      this.streamBlocks.set(key, this.out.start({ type, text }));
    } else if (type === 'text') this.out.appendText(index, text);
    else this.out.appendThinking(index, text);
  }

  private assistant(message: { id?: string; content?: Block[] }): void {
    const wasStreamed = !!message?.id && this.streamed.has(message.id);
    for (const block of message?.content ?? []) {
      if (block.type === 'text' && !wasStreamed && String(block.text ?? '').trim()) this.out.text(String(block.text));
      else if (block.type === 'thinking' && !wasStreamed && String(block.thinking ?? '').trim()) this.out.start({ type: 'thinking', text: String(block.thinking) });
      else if (block.type === 'tool_use') {
        const id = String(block.id);
        if (this.toolBlocks.has(id)) continue;
        const name = plainToolName(String(block.name));
        this.tools.push(name);
        this.toolNames.set(id, name);
        this.toolInputs.set(id, block.input ?? {});
        this.toolBlocks.set(id, this.out.tool(id, name, this.describe.label(name, block.input ?? {}), block.input ?? {}));
      }
    }
  }

  private user(message: { content?: unknown }): void {
    if (!Array.isArray(message?.content)) return;
    for (const block of message.content as Block[]) {
      if (block.type !== 'tool_result') continue;
      const id = String(block.tool_use_id);
      const index = this.toolBlocks.get(id);
      if (index === undefined) continue;
      const name = this.toolNames.get(id)!;
      if (block.is_error) {
        this.out.endTool(index, 'error', this.describe.failed(name));
        continue;
      }
      let summary: string | undefined;
      try {
        summary = this.describe.summary(name, parseToolResult(block.content), this.toolInputs.get(id));
      } catch {
        summary = undefined;
      }
      this.out.endTool(index, 'ok', summary);
    }
  }
}

/** The tools answer with JSON text; give the summary the object back (or the text when it is not JSON). */
export function parseToolResult(content: unknown): unknown {
  const text = typeof content === 'string'
    ? content
    : Array.isArray(content) ? (content as Block[]).filter((c) => c.type === 'text').map((c) => String(c.text ?? '')).join('') : '';
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
