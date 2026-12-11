// State of one open chat thread, built from the stored messages and the event streams of its runs.
// Pure functions only: `applyRunEvent` folds one RunEvent into the state and is safe against everything a
// reconnecting stream does – duplicates (seq already applied) are dropped, events that arrive ahead of a gap
// wait in `pending` until the gap is filled, and the final `run_done` (which carries the stored answer) wins
// over whatever was streamed before it.

import type { ChatBlock, ChatKind, ChatMessage, RunEvent, RunId, RunStatus } from '../../shared/teacherChat';

export interface RunView {
  id: RunId;
  status: RunStatus;
  /** highest seq applied; the stream is resumed with `after=lastSeq` */
  lastSeq: number;
  /** the learner message this run answers */
  userMessageId: string | null;
  /** blocks of the answer being written (index = block index of the events) */
  draft: ChatBlock[];
  /** events that came before an earlier one – applied once the gap is filled */
  pending: RunEvent[];
  error?: { code: string; message: string };
  /** what to send again for "try again" */
  request?: { kind: ChatKind; message?: string; attachmentIds?: string[] };
}

export interface ChatState {
  /** messages in display order: stored ones, then those the runs added */
  messages: ChatMessage[];
  runs: Record<RunId, RunView>;
}

export const emptyChat = (): ChatState => ({ messages: [], runs: {} });

export const isTerminal = (s: RunStatus) => s === 'done' || s === 'error' || s === 'stopped';

/** Old messages (before threads) have no blocks: their content is one text block. */
export function normalizeMessage(m: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'role' | 'content'>, threadId = ''): ChatMessage {
  const blocks = Array.isArray(m.blocks) ? m.blocks : m.role === 'assistant' && m.content ? [{ type: 'text' as const, text: m.content }] : [];
  return {
    id: String(m.id),
    threadId: m.threadId ?? threadId,
    role: m.role,
    kind: m.kind ?? 'chat',
    content: m.content,
    blocks,
    tools: m.tools ?? [],
    ...(m.attachments?.length ? { attachments: m.attachments } : {}),
    ...(m.model ? { model: m.model } : {}),
    ...(m.queued ? { queued: true } : {}),
    createdAt: m.createdAt ?? new Date().toISOString(),
  };
}

/** Stored messages of the thread arrived: they are the truth, messages only known locally stay behind them. */
export function loadMessages(state: ChatState, stored: ChatMessage[]): ChatState {
  const ids = new Set(stored.map((m) => m.id));
  const local = state.messages.filter((m) => !ids.has(m.id));
  return { ...state, messages: [...stored, ...local] };
}

/** A run this client started (POST answered): its learner message shows at once. */
export function registerRun(state: ChatState, runId: RunId, userMessage: ChatMessage, request?: RunView['request']): ChatState {
  const existing = state.runs[runId];
  const run: RunView = existing
    ? { ...existing, request: existing.request ?? request }
    : { id: runId, status: userMessage.queued ? 'queued' : 'running', lastSeq: 0, userMessageId: userMessage.id, draft: [], pending: [], request };
  const messages = state.messages.some((m) => m.id === userMessage.id) ? state.messages : [...state.messages, userMessage];
  return { messages, runs: { ...state.runs, [runId]: run } };
}

/** Follow a run known only by id (thread.activeRunId after a reload). */
export function watchRun(state: ChatState, runId: RunId): ChatState {
  if (state.runs[runId]) return state;
  return { ...state, runs: { ...state.runs, [runId]: { id: runId, status: 'running', lastSeq: 0, userMessageId: null, draft: [], pending: [] } } };
}

function upsert(messages: ChatMessage[], msg: ChatMessage, replaceId?: string | null): ChatMessage[] {
  const at = messages.findIndex((m) => m.id === msg.id);
  if (at >= 0) return messages.map((m, i) => (i === at ? msg : m));
  // the client showed a placeholder for this message under another id: take its place
  const old = replaceId ? messages.findIndex((m) => m.id === replaceId) : -1;
  if (old >= 0) return messages.map((m, i) => (i === old ? msg : m));
  return [...messages, msg];
}

/** Put the answer right after the question it answers (later questions may already be waiting below it). */
function insertAnswer(messages: ChatMessage[], answer: ChatMessage, userMessageId: string | null): ChatMessage[] {
  if (messages.some((m) => m.id === answer.id)) return messages.map((m) => (m.id === answer.id ? answer : m));
  const at = userMessageId ? messages.findIndex((m) => m.id === userMessageId) : -1;
  if (at < 0) return [...messages, answer];
  return [...messages.slice(0, at + 1), answer, ...messages.slice(at + 1)];
}

const blockText = (blocks: ChatBlock[]) =>
  blocks
    .filter((b): b is Extract<ChatBlock, { type: 'text' }> => !!b && b.type === 'text')
    .map((b) => b.text)
    .join('\n\n');

function setBlock(draft: ChatBlock[], index: number, block: ChatBlock): ChatBlock[] {
  const next = draft.slice();
  next[index] = block;
  return next;
}

/** Apply one event in order (seq checks are done by the caller). */
function applyInOrder(state: ChatState, run: RunView, e: RunEvent): ChatState {
  let messages = state.messages;
  let r: RunView = { ...run, lastSeq: Math.max(run.lastSeq, e.seq) };
  switch (e.type) {
    case 'run_queued': {
      const msg = { ...e.userMessage, queued: true };
      messages = upsert(messages, msg, run.userMessageId);
      r = { ...r, status: 'queued', userMessageId: msg.id };
      break;
    }
    case 'run_started': {
      const { queued: _q, ...msg } = e.userMessage;
      messages = upsert(messages, msg, run.userMessageId);
      r = { ...r, status: 'running', userMessageId: msg.id };
      break;
    }
    case 'block_start':
      r = { ...r, status: 'running', draft: setBlock(r.draft, e.index, e.block) };
      break;
    case 'text_delta':
    case 'thinking_delta': {
      const type = e.type === 'text_delta' ? 'text' : 'thinking';
      const b = r.draft[e.index];
      const text = (b && b.type === type ? b.text : '') + e.text;
      r = { ...r, draft: setBlock(r.draft, e.index, { type, text }) };
      break;
    }
    case 'tool_end': {
      const b = r.draft[e.index];
      if (b && b.type === 'tool') r = { ...r, draft: setBlock(r.draft, e.index, { ...b, status: e.status, ...(e.summary !== undefined ? { summary: e.summary } : {}) }) };
      break;
    }
    case 'run_done': {
      // a question stopped while it was still waiting is no longer waiting
      if (run.userMessageId) messages = messages.map((m) => (m.id === run.userMessageId && m.queued ? (({ queued: _q, ...rest }) => rest)(m) : m));
      if (e.message) messages = insertAnswer(messages, normalizeMessage(e.message), run.userMessageId);
      else {
        // nothing stored (stopped or failed early): keep what was already written, unfinished tools did not finish
        const blocks = r.draft.filter(Boolean).map((b) => (b.type === 'tool' && b.status === 'running' ? { ...b, status: 'error' as const } : b));
        if (blocks.length) {
          const partial: ChatMessage = {
            id: `partial:${run.id}`, threadId: '', role: 'assistant', kind: 'chat', content: blockText(blocks), blocks,
            tools: blocks.flatMap((b) => (b.type === 'tool' ? [b.name] : [])), createdAt: new Date().toISOString(),
          };
          messages = insertAnswer(messages, partial, run.userMessageId);
        }
      }
      r = { ...r, status: e.status, draft: [], pending: [], ...(e.error ? { error: e.error } : {}) };
      break;
    }
  }
  return { messages, runs: { ...state.runs, [r.id]: r } };
}

export function applyRunEvent(state: ChatState, e: RunEvent): ChatState {
  const run: RunView = state.runs[e.runId] ?? { id: e.runId, status: 'running', lastSeq: 0, userMessageId: null, draft: [], pending: [] };
  // finished runs take nothing more; events already applied are duplicates of a replay
  if (isTerminal(run.status) || e.seq <= run.lastSeq) return state;
  if (e.seq > run.lastSeq + 1 && e.type !== 'run_done') {
    // ahead of a gap: keep it until the missing events arrive (a reconnect replays them)
    if (run.pending.some((p) => p.seq === e.seq)) return state;
    const pending = [...run.pending, e].sort((a, b) => a.seq - b.seq);
    return { ...state, runs: { ...state.runs, [run.id]: { ...run, pending } } };
  }
  let next = applyInOrder(state, { ...run, pending: run.pending.filter((p) => p.seq > e.seq) }, e);
  // drain what waited for this event
  for (;;) {
    const r = next.runs[run.id]!;
    const head = r.pending[0];
    if (!head || head.seq !== r.lastSeq + 1 || isTerminal(r.status)) break;
    next = applyInOrder(next, { ...r, pending: r.pending.slice(1) }, head);
  }
  return next;
}

export function applyRunEvents(state: ChatState, events: RunEvent[]): ChatState {
  return events.reduce(applyRunEvent, state);
}

// ---- selectors

/** The run that is writing right now, if any. */
export function runningRun(state: ChatState): RunView | null {
  return Object.values(state.runs).find((r) => r.status === 'running') ?? null;
}

/** Runs that are not finished (running or waiting). */
export function openRuns(state: ChatState): RunView[] {
  return Object.values(state.runs).filter((r) => !isTerminal(r.status));
}

export function runOf(state: ChatState, userMessageId: string): RunView | null {
  let found: RunView | null = null;
  for (const r of Object.values(state.runs)) if (r.userMessageId === userMessageId) found = r;
  return found;
}

/** Events are waiting for a gap to be filled: the stream should reconnect from lastSeq. */
export function hasGap(state: ChatState, runId: RunId): boolean {
  return (state.runs[runId]?.pending.length ?? 0) > 0;
}

/** The last run that failed and has not been tried again: shown with a "try again" button. */
export function failedRun(state: ChatState): RunView | null {
  const runs = Object.values(state.runs);
  const last = runs[runs.length - 1];
  return last && last.status === 'error' ? last : null;
}

/** What "try again" sends for a run: the original request, or what its learner message says. */
export function retryRequest(state: ChatState, run: RunView): { kind: ChatKind; message?: string; attachmentIds?: string[] } | null {
  if (run.request) return run.request;
  const msg = state.messages.find((m) => m.id === run.userMessageId);
  if (!msg) return null;
  const ids = msg.attachments?.map((a) => a.id) ?? [];
  return msg.kind === 'chat' ? { kind: 'chat', message: msg.content, ...(ids.length ? { attachmentIds: ids } : {}) } : { kind: msg.kind };
}
