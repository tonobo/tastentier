// How the chat talks to the server (threads, detached runs, event streams). An interface, so the hook can be
// driven by a fake in tests.

import { api } from '../api';
import type { ChatEffort, ChatKind, ChatMessage, ChatModelsResponse, ChatThread, PageContext, RunEvent, RunId, ThreadId } from '../../shared/teacherChat';
import { normalizeMessage } from './chatState';

export type ThreadPatch = { title?: string; archived?: boolean; model?: string | null; effort?: ChatEffort | null };

export interface ChatTransport {
  listThreads(): Promise<ChatThread[]>;
  /** `continuedFrom`: the chat the new one continues (its gist goes to the teacher with the first message) */
  createThread(continuedFrom?: ThreadId): Promise<ChatThread>;
  /** delete a chat for good (messages, images, the teacher's transcript of it) */
  deleteThread(id: ThreadId): Promise<void>;
  updateThread(id: ThreadId, patch: ThreadPatch): Promise<ChatThread>;
  /** the thread's messages and the runs still working or waiting on it (oldest first) */
  open(threadId: ThreadId): Promise<{ messages: ChatMessage[]; runIds: RunId[] }>;
  send(threadId: ThreadId, kind: ChatKind, message?: string, attachmentIds?: string[], context?: PageContext): Promise<{ runId: RunId; userMessage: ChatMessage }>;
  /** replay after `after`, then live; resolves when the stream closes, rejects on errors (ApiError) */
  events(runId: RunId, after: number, onEvent: (e: RunEvent) => void, signal: AbortSignal): Promise<void>;
  stop(runId: RunId): Promise<void>;
  /** models the learner can pick; null: the server offers no choice */
  models(): Promise<ChatModelsResponse | null>;
}

export const threadTransport: ChatTransport = {
  listThreads: async () => {
    const [live, archived] = await Promise.all([api.teacherThreads(), api.teacherThreads(true).catch(() => ({ threads: [] }))]);
    return [...live.threads, ...archived.threads];
  },
  createThread: async (continuedFrom) => (await api.createTeacherThread(undefined, continuedFrom)).thread,
  deleteThread: async (id) => {
    await api.deleteTeacherThread(id);
  },
  updateThread: async (id, patch) => (await api.updateTeacherThread(id, patch)).thread,
  open: async (id) => {
    const r = await api.teacherThread(id);
    const runs = r.runs.filter((x) => x.status === 'queued' || x.status === 'running').sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    return { messages: r.messages.map((m) => normalizeMessage(m, id)), runIds: runs.map((x) => x.id) };
  },
  send: async (id, kind, message, attachmentIds, context) => {
    const r = await api.sendThreadMessage(id, kind, message, attachmentIds, context);
    return { runId: r.run.id, userMessage: normalizeMessage(r.userMessage, id) };
  },
  events: (runId, after, onEvent, signal) => api.runEvents(runId, after, onEvent, signal),
  stop: async (runId) => {
    await api.stopRun(runId);
  },
  models: () => api.teacherModels().catch(() => null),
};
