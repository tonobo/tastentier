// How the chat talks to the server. `threadTransport` speaks the harness protocol (threads, detached runs,
// event streams). `legacyTransport` serves the same interface from the older single-conversation endpoints
// (POST /teacher/run streaming in the request, GET /teacher/messages) for a server that has no threads yet:
// it turns that stream into RunEvents and keeps them in memory, so the UI has one code path.

import { api, ApiError, type TeacherStreamEvent } from '../api';
import type { ChatBlock, ChatEffort, ChatKind, ChatMessage, ChatModels, ChatThread, RunEvent, RunId, ThreadId } from '../../shared/teacherChat';
import { normalizeMessage } from './chatState';

export type ThreadPatch = { title?: string; archived?: boolean; model?: string | null; effort?: ChatEffort | null };

export interface ChatTransport {
  kind: 'threads' | 'legacy';
  listThreads(): Promise<ChatThread[]>;
  createThread(): Promise<ChatThread>;
  updateThread(id: ThreadId, patch: ThreadPatch): Promise<ChatThread>;
  messages(threadId: ThreadId): Promise<ChatMessage[]>;
  send(threadId: ThreadId, kind: ChatKind, message?: string, attachmentIds?: string[]): Promise<{ runId: RunId; userMessage: ChatMessage }>;
  /** models the learner can pick; null: the server offers no choice */
  models(): Promise<ChatModels | null>;
  /** images can be sent with a message */
  attachments: boolean;
  /** replay after `after`, then live; resolves when the stream closes, rejects on errors (ApiError) */
  events(runId: RunId, after: number, onEvent: (e: RunEvent) => void, signal: AbortSignal): Promise<void>;
  stop(runId: RunId): Promise<void>;
}

export const threadTransport: ChatTransport = {
  kind: 'threads',
  listThreads: async () => (await api.teacherThreads()).threads,
  createThread: async () => (await api.createTeacherThread()).thread,
  updateThread: async (id, patch) => (await api.updateTeacherThread(id, patch)).thread,
  messages: async (id) => (await api.threadMessages(id)).messages.map((m) => normalizeMessage(m, id)),
  send: async (id, kind, message, attachmentIds) => {
    const r = await api.sendThreadMessage(id, kind, message, attachmentIds);
    return { runId: r.runId, userMessage: normalizeMessage(r.userMessage, id) };
  },
  events: (runId, after, onEvent, signal) => api.runEvents(runId, after, onEvent, signal),
  stop: (runId) => api.stopRun(runId),
  models: () => api.teacherModels().catch(() => null),
  attachments: true,
};

/** Is the harness there? A server without it answers 404 for the thread list. */
export async function detectTransport(legacy: Parameters<typeof createLegacyTransport>[0] = {}): Promise<ChatTransport> {
  try {
    await api.teacherThreads();
    return threadTransport;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return createLegacyTransport(legacy);
    throw e;
  }
}

export const LEGACY_THREAD = 'legacy';

/** A RunEvent without seq and runId (distributed over the union). */
type EventBody = RunEvent extends infer E ? (E extends RunEvent ? Omit<E, 'seq' | 'runId'> : never) : never;

interface LegacyRun {
  events: RunEvent[];
  listeners: Set<(e: RunEvent) => void>;
  done: boolean;
  abort: AbortController;
  start?: () => void;
}

/**
 * The older endpoints, shaped like the harness: one thread, one run at a time on the server – a message sent
 * while a run is going waits here and starts when it ends. `toolLabel` names a tool in the learner's language
 * (the old stream only carries the name).
 */
export function createLegacyTransport(opts: { toolLabel?: (name: string) => string; run?: typeof api.teacherRun; list?: () => Promise<{ messages: Parameters<typeof normalizeMessage>[0][] }> } = {}): ChatTransport {
  const runTeacher = opts.run ?? api.teacherRun.bind(api);
  const list = opts.list ?? api.teacherMessages;
  const label = opts.toolLabel ?? ((n: string) => n);
  const runs = new Map<RunId, LegacyRun>();
  const queue: RunId[] = [];
  let counter = 0;
  let busy = false;

  const emit = (id: RunId, e: EventBody) => {
    const r = runs.get(id)!;
    if (r.done) return;
    const ev = { ...e, seq: r.events.length + 1, runId: id } as RunEvent;
    r.events.push(ev);
    if (ev.type === 'run_done') r.done = true;
    for (const l of r.listeners) l(ev);
  };

  const next = () => {
    const id = queue.shift();
    if (id) runs.get(id)!.start!();
  };

  /** Start the request; resolves with the learner message once the server has stored it. */
  const execute = (id: RunId, kind: ChatKind, message: string | undefined): Promise<ChatMessage> =>
    new Promise((resolve, reject) => {
      const r = runs.get(id)!;
      busy = true;
      const blocks: ChatBlock[] = [];
      let text = -1;
      let tool = -1;
      let user: ChatMessage | null = null;
      const closeTool = () => {
        if (tool >= 0) {
          blocks[tool] = { ...(blocks[tool] as Extract<ChatBlock, { type: 'tool' }>), status: 'ok' };
          emit(id, { type: 'tool_end', index: tool, status: 'ok' });
        }
        tool = -1;
      };
      const onEvent = (e: TeacherStreamEvent) => {
        if (e.event === 'start') {
          user = normalizeMessage(e.data.userMessage, LEGACY_THREAD);
          emit(id, { type: 'run_started', userMessage: user });
          resolve(user);
        } else if (e.event === 'delta') {
          closeTool();
          if (text < 0) {
            text = blocks.length;
            blocks.push({ type: 'text', text: '' });
            emit(id, { type: 'block_start', index: text, block: { type: 'text', text: '' } });
          }
          blocks[text] = { type: 'text', text: (blocks[text] as { text: string }).text + e.data.text };
          emit(id, { type: 'text_delta', index: text, text: e.data.text });
        } else if (e.event === 'tool') {
          closeTool();
          text = -1;
          tool = blocks.length;
          const block: ChatBlock = { type: 'tool', toolUseId: `${id}-${tool}`, name: e.data.name, label: label(e.data.name), input: null, status: 'running' };
          blocks.push(block);
          emit(id, { type: 'block_start', index: tool, block });
        } else if (e.event === 'done') {
          closeTool();
          // the stored message has no blocks; this one keeps what the learner saw stream in
          const stored = normalizeMessage(e.data.message, LEGACY_THREAD);
          emit(id, { type: 'run_done', status: 'done', message: blocks.length ? { ...stored, blocks: blocks.slice() } : stored });
        } else if (e.event === 'error') {
          closeTool();
          emit(id, { type: 'run_done', status: 'error', message: null, error: e.data });
        }
      };
      runTeacher(kind, message, onEvent, r.abort.signal)
        .then(
          () => {
            if (!user) reject(new ApiError(0, 'error', 'no answer'));
            closeTool();
            if (!r.done) emit(id, { type: 'run_done', status: r.abort.signal.aborted ? 'stopped' : 'error', message: null, ...(r.abort.signal.aborted ? {} : { error: { code: 'closed', message: '' } }) });
          },
          (err) => {
            if (!user) reject(err);
            else if (!r.done) emit(id, { type: 'run_done', status: r.abort.signal.aborted ? 'stopped' : 'error', message: null, ...(r.abort.signal.aborted ? {} : { error: { code: err?.code ?? 'error', message: err?.message ?? '' } }) });
          },
        )
        .finally(() => {
          busy = false;
          next();
        });
    });

  return {
    kind: 'legacy',
    attachments: false,
    models: async () => null,
    listThreads: async () => [{ id: LEGACY_THREAD, title: '', createdAt: '', updatedAt: '', archived: false, activeRunId: null, model: null, effort: null }],
    createThread: async () => {
      throw new ApiError(404, 'not_found', '');
    },
    updateThread: async () => {
      throw new ApiError(404, 'not_found', '');
    },
    messages: async () => (await list()).messages.map((m) => normalizeMessage(m, LEGACY_THREAD)),
    send: async (_thread, kind, message) => {
      const id = `legacy-${++counter}`;
      const r: LegacyRun = { events: [], listeners: new Set(), done: false, abort: new AbortController() };
      runs.set(id, r);
      if (!busy) {
        try {
          return { runId: id, userMessage: await execute(id, kind, message) };
        } catch (e) {
          runs.delete(id);
          throw e;
        }
      }
      // waits for the run before it, shown with a stand-in message until the server has stored the real one
      const userMessage = normalizeMessage({ id: `local-${id}`, role: 'user', kind, content: message ?? '', queued: true }, LEGACY_THREAD);
      emit(id, { type: 'run_queued', userMessage });
      r.start = () => {
        if (r.done) return next();
        execute(id, kind, message).catch((err) => emit(id, { type: 'run_done', status: 'error', message: null, error: { code: err?.code ?? 'error', message: err?.message ?? '' } }));
      };
      queue.push(id);
      return { runId: id, userMessage };
    },
    events: (runId, after, onEvent, signal) =>
      new Promise<void>((resolve, reject) => {
        const r = runs.get(runId);
        if (!r) return reject(new ApiError(404, 'not_found', ''));
        for (const e of r.events) if (e.seq > after) onEvent(e);
        if (r.done) return resolve();
        const l = (e: RunEvent) => {
          onEvent(e);
          if (e.type === 'run_done') finish();
        };
        const finish = () => {
          r.listeners.delete(l);
          signal.removeEventListener('abort', finish);
          resolve();
        };
        r.listeners.add(l);
        signal.addEventListener('abort', finish);
      }),
    stop: async (runId) => {
      const r = runs.get(runId);
      if (!r || r.done) return;
      const waiting = queue.indexOf(runId);
      if (waiting >= 0) {
        queue.splice(waiting, 1);
        emit(runId, { type: 'run_done', status: 'stopped', message: null });
      } else r.abort.abort();
    },
  };
}
