import { localDay } from '../shared/dates';
import type { DailyPlan } from '../shared/plan';
import type { Settings, TeacherMode } from '../shared/settings';
import type { CardState } from '../shared/srs';
import type { PieceProgress } from '../shared/progress';
import type { AppState, AttemptInput, AttemptListItem, AttemptOutcome, CustomScore, DrillInput, DrillOutcome, EchoRunInput, EchoRunItem, EchoRunOutcome, LearnResult, LessonState, MilestoneRow, Statistics, TrainerInsights } from '../server/store';
import { consumeReported } from './lib/activeTime';
import { createUploader, QueuedError, type UploadPath } from './lib/reliableUpload';
import type { RawEvent } from '../shared/midi';
import type { ChatAttachment, ChatEffort, ChatKind, ChatMessage, ChatModelsResponse, ChatRun, ChatThread, PageContext, RunEvent, RunId, ThreadId } from '../shared/teacherChat';
import { createSseParser } from './teacher/sse';
import type { Coach, ProfileHistoryPoint } from '../server/adaptive';
import type { TeacherChange } from '../server/teacher/changes';
import type { CheckpointState } from '../server/teacher/checkpoint';
import type { Directive } from '../server/teacher/directives';
import type { Feedback } from '../server/teacher/feedback';
import type { AutoStatus, EndSessionStatus } from '../server/teacher/jobs';
import type { LearnerProfile } from '../shared/learner/types';
import type { AuthInfo } from '../server/authRoutes';
import type { LocalUser } from '../server/localAuth';
import { translator } from '../shared/i18n/core';
import { currentLang } from './i18n';
import { shellMsg } from './shell.i18n';

export type { AuthInfo, LocalUser };

/** fired when the server answers 401 outside the login endpoints – the session has ended */
export const UNAUTHORIZED_EVENT = 'tastentier:unauthorized';
/** Marks requests as coming from this app; with cookie logins the server refuses state changes without it (CSRF). */
const APP_HEADERS = { 'x-requested-with': 'tastentier' };
/** Headers of every request: the app marker, the learner's day and the UI language (for the server's messages). */
const baseHeaders = () => ({ ...APP_HEADERS, 'x-local-day': localDay(), 'accept-language': currentLang() });
const t = (key: keyof typeof shellMsg.de, p?: Record<string, string | number>) => translator(shellMsg, currentLang())(key, p);

export type { TeacherChange };
export type { AutoStatus, CheckpointState, Coach, Directive, Feedback, LearnerProfile, ProfileHistoryPoint };

export type { AppState, AttemptOutcome, AttemptListItem, CustomScore, DrillInput, DrillOutcome, EchoRunInput, EchoRunItem, EchoRunOutcome, LearnResult, TrainerInsights, MilestoneRow, Statistics };

export type { ChatAttachment, ChatEffort, ChatKind, ChatMessage, ChatModelsResponse, ChatRun, ChatThread, RunEvent, RunId, ThreadId };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { ...baseHeaders(), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', t('noConnection'));
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON (e.g. gateway login page) */
  }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: string; message?: string };
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(res.status, d.error ?? 'error', d.message ?? (res.status === 401 ? t('notLoggedIn') : t('httpError', { status: res.status })));
  }
  return data as T;
}

/** worth another try: no connection, a timeout, the server or the gateway briefly away */
function uploadFailure(e: unknown): 'retry' | 'keep' | 'drop' {
  if (!(e instanceof ApiError)) return 'retry';
  if (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500) return 'retry';
  // the login has expired: kept, and sent after signing in again
  if (e.status === 401) return 'keep';
  return 'drop';
}

/** Wait `ms`, or less when the browser reports the connection back. */
function pauseOrOnline(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', done);
      resolve();
    };
    const timer = window.setTimeout(done, ms);
    window.addEventListener('online', done);
  });
}

/** Attempts and drills: retried with their clientId, kept on the device when the server cannot be reached (see lib/reliableUpload). */
export const uploads = createUploader({
  send: (path, body) => request('POST', path, body),
  classify: uploadFailure,
  storage: typeof localStorage === 'undefined' ? null : localStorage,
  wait: pauseOrOnline,
});

/** A run that could not be sent yet: kept on this device, the message says so. */
async function reliably<T>(path: UploadPath, body: { clientId: string } & Record<string, unknown>): Promise<T> {
  try {
    return await uploads.send<T>(path, body);
  } catch (e) {
    if (e instanceof QueuedError) {
      const cause = e.cause instanceof ApiError ? e.cause : null;
      throw new ApiError(cause?.status ?? 0, 'queued', t('savedForLater'));
    }
    throw e;
  }
}

export interface TeacherStatus {
  mode: TeacherMode;
  enabled: boolean;
  model: string;
  /** what the automatic teacher did last and how much of today's budget is used */
  auto?: AutoStatus;
}

export interface TeacherNote {
  id: string;
  topic: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

type SessionUser = { user: NonNullable<AuthInfo['user']> };

/** Login, logout and – in local mode – account management (`/api/auth/*`). */
export const authApi = {
  info: () => request<AuthInfo>('GET', '/auth/info'),
  login: (username: string, password: string) => request<SessionUser>('POST', '/auth/login', { username, password }),
  setup: (username: string, password: string) => request<SessionUser>('POST', '/auth/setup', { username, password }),
  signup: (username: string, password: string) => request<SessionUser>('POST', '/auth/signup', { username, password }),
  logout: () => request<void>('POST', '/auth/logout'),
  changePassword: (currentPassword: string, newPassword: string) => request<void>('PUT', '/auth/password', { currentPassword, newPassword }),
  users: () => request<{ users: LocalUser[] }>('GET', '/auth/users'),
  createUser: (username: string, password: string, isAdmin: boolean) => request<LocalUser>('POST', '/auth/users', { username, password, isAdmin }),
  setAdmin: (id: string, isAdmin: boolean) => request<LocalUser>('PUT', `/auth/users/${id}`, { isAdmin }),
  resetPassword: (id: string, password: string) => request<void>('PUT', `/auth/users/${id}/password`, { password }),
  deleteUser: (id: string) => request<void>('DELETE', `/auth/users/${id}`),
};

export const api = {
  state: () => request<AppState>('GET', '/state'),
  saveSettings: (patch: Partial<Settings>) => request<{ settings: Settings; newMilestones: MilestoneRow[] }>('PUT', '/settings', patch),
  /** The clientId is the run's: retries and a later upload send the same one, and the server records it once. */
  postAttempt: (a: Omit<AttemptInput, 'day'>) => {
    consumeReported(a.durationMs);
    return reliably<AttemptOutcome>('/attempts', { ...a, day: localDay() });
  },
  stepBack: (scoreId: string) => request<{ progress: PieceProgress }>('POST', `/pieces/${encodeURIComponent(scoreId)}/step-back`),
  practiceTime: (seconds: number) => request<void>('POST', '/practice-time', { seconds }),
  attempts: (scoreId?: string, limit = 20) => request<{ attempts: AttemptListItem[] }>('GET', `/attempts?limit=${limit}${scoreId ? `&scoreId=${encodeURIComponent(scoreId)}` : ''}`),
  attempt: (id: string) => request<AttemptListItem & { result: unknown; events: RawEvent[] }>('GET', `/attempts/${id}`),
  srs: () => request<{ cards: CardState[] }>('GET', '/srs'),
  postDrill: (d: Omit<DrillInput, 'day'>) =>
    (consumeReported(d.durationMs), reliably<DrillOutcome>('/drills', { ...d, day: localDay() })),
  /** An echo run ("Vor- und Nachspielen"): reliable like attempts, but its own record that no progress reads. */
  postEchoRun: (r: Omit<EchoRunInput, 'day' | 'lang'>) =>
    (consumeReported(r.durationMs), reliably<EchoRunOutcome>('/echo-runs', { ...r, day: localDay() })),
  echoRuns: (scoreId?: string, limit = 20) => request<{ runs: EchoRunItem[] }>('GET', `/echo-runs?limit=${limit}${scoreId ? `&scoreId=${encodeURIComponent(scoreId)}` : ''}`),
  trainerInsights: (days = 28) => request<TrainerInsights>('GET', `/trainer/insights?days=${days}`),
  plan: () => request<DailyPlan>('GET', '/plan'),
  regeneratePlan: () => request<DailyPlan>('POST', '/plan/regenerate'),
  setPlanItem: (id: string, done: boolean) => request<DailyPlan>('PUT', `/plan/items/${encodeURIComponent(id)}`, { done }),
  setLesson: (id: string, patch: { completed?: boolean; opened?: boolean; checklist?: number[] }) => request<LessonState>('PUT', `/lessons/${encodeURIComponent(id)}`, patch),
  createScore: (title: string, source: string) => request<CustomScore>('POST', '/scores', { title, source }),
  deleteScore: (id: string) => request<void>('DELETE', `/scores/${encodeURIComponent(id)}`),
  stats: () => request<Statistics>('GET', '/stats'),
  teacherStatus: () => request<TeacherStatus>('GET', '/teacher/status'),
  teacherNotes: () => request<{ notes: TeacherNote[] }>('GET', '/teacher/notes'),
  deleteTeacherNote: (id: string) => request<void>('DELETE', `/teacher/notes/${id}`),
  /** a change the teacher made (state of the change card) and its undo */
  teacherChange: (id: string) => request<{ change: TeacherChange }>('GET', `/teacher/changes/${encodeURIComponent(id)}`),
  undoTeacherChange: (id: string) => request<{ change: TeacherChange }>('POST', `/teacher/changes/${encodeURIComponent(id)}/undo`),
  feedback: (limit = 30) => request<{ feedback: Feedback[] }>('GET', `/feedback?limit=${limit}`),
  latestFeedback: () => request<{ feedback: Feedback | null; pending: boolean }>('GET', '/feedback/latest'),
  feedbackSeen: (id: string) => request<void>('POST', `/feedback/${id}/seen`),
  deleteFeedback: (id: string) => request<void>('DELETE', `/feedback/${id}`),
  endSession: () => request<{ status: EndSessionStatus; feedback?: Feedback | null }>('POST', '/session/end'),
  directives: () => request<{ directives: Directive[]; ended: Directive[] }>('GET', '/directives'),
  revokeDirective: (id: string) => request<void>('DELETE', `/directives/${id}`),
  learnerProfile: () => request<{ profile: LearnerProfile; history: ProfileHistoryPoint[] }>('GET', '/learner/profile'),
  coach: () => request<Coach>('GET', '/learner/coach'),
  checkpoint: () => request<CheckpointState>('GET', '/checkpoint'),
  startCheckpoint: () => request<CheckpointState>('POST', '/checkpoint/start'),
  finishCheckpoint: () => request<CheckpointState>('POST', '/checkpoint/finish'),

  // ---- teacher chat harness: threads and detached runs (protocol in src/shared/teacherChat.ts)
  /** the learner's chats; archived ones are listed separately */
  teacherThreads: (archived = false) => request<{ threads: ChatThread[] }>('GET', `/teacher/threads${archived ? '?archived=1' : ''}`),
  createTeacherThread: (title?: string, continuedFrom?: ThreadId) => request<{ thread: ChatThread }>('POST', '/teacher/threads', { ...(title ? { title } : {}), ...(continuedFrom ? { continuedFrom } : {}) }),
  deleteTeacherThread: (id: ThreadId) => request<void>('DELETE', `/teacher/threads/${encodeURIComponent(id)}`),
  updateTeacherThread: (id: ThreadId, patch: { title?: string; archived?: boolean; model?: string | null; effort?: ChatEffort | null }) => request<{ thread: ChatThread }>('PATCH', `/teacher/threads/${encodeURIComponent(id)}`, patch),
  /** a thread with its messages and the runs still working or waiting on it */
  teacherThread: (id: ThreadId) => request<{ thread: ChatThread; messages: ChatMessage[]; runs: ChatRun[] }>('GET', `/teacher/threads/${encodeURIComponent(id)}`),
  sendThreadMessage: (id: ThreadId, kind: ChatKind, message?: string, attachmentIds?: string[], context?: PageContext) =>
    request<{ run: ChatRun; userMessage: ChatMessage }>('POST', `/teacher/threads/${encodeURIComponent(id)}/messages`, {
      kind,
      ...(message !== undefined ? { message } : {}),
      ...(attachmentIds?.length ? { attachmentIds } : {}),
      ...(context ? { context } : {}),
    }),
  teacherModels: () => request<ChatModelsResponse>('GET', '/teacher/models'),
  attachmentUrl: (id: string) => `/api/teacher/attachments/${encodeURIComponent(id)}`,

  /** Upload one image (raw body), reporting progress 0..1. XHR because fetch cannot report upload progress. */
  uploadAttachment(blob: Blob, mime: string, name: string, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<ChatAttachment> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/teacher/attachments?name=${encodeURIComponent(name)}`);
      for (const [k, v] of Object.entries(baseHeaders())) xhr.setRequestHeader(k, v);
      xhr.setRequestHeader('content-type', mime);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
      xhr.onload = () => {
        let data: { error?: string; message?: string } & Partial<ChatAttachment> = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {
          /* not JSON */
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data as ChatAttachment);
        else {
          if (xhr.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
          reject(new ApiError(xhr.status, data.error ?? 'error', data.message ?? t('httpError', { status: xhr.status })));
        }
      };
      xhr.onerror = () => reject(new ApiError(0, 'network', t('noConnection')));
      xhr.onabort = () => reject(new ApiError(0, 'aborted', ''));
      signal?.addEventListener('abort', () => xhr.abort());
      xhr.send(blob);
    });
  },
  stopRun: (id: RunId) => request<void>('POST', `/teacher/runs/${encodeURIComponent(id)}/stop`),

  /**
   * Follow the events of a run (server-sent events over fetch, so the app headers go along). Replays everything
   * after `after`, then live; resolves when the server closes the stream.
   */
  async runEvents(id: RunId, after: number, onEvent: (e: RunEvent) => void, signal?: AbortSignal): Promise<void> {
    let res: Response;
    try {
      res = await fetch(`/api/teacher/runs/${encodeURIComponent(id)}/events?after=${after}`, { headers: { ...baseHeaders(), accept: 'text/event-stream' }, signal });
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new ApiError(0, 'network', t('noConnection'));
    }
    if (!res.ok || !res.body) {
      const d = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      throw new ApiError(res.status, d.error ?? 'error', d.message ?? t('httpError', { status: res.status }));
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const parser = createSseParser((ev) => {
      try {
        const data = JSON.parse(ev.data) as RunEvent;
        onEvent({ ...data, type: (data.type ?? ev.event) as RunEvent['type'] } as RunEvent);
      } catch {
        /* a keep-alive or a line we do not understand */
      }
    });
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
    }
  },
};

