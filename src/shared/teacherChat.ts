// Protocol of the teacher chat harness, shared by server and web.
//
// A conversation is a *thread*. Each learner message starts (or queues) a *run* of the agent on that thread.
// Runs are detached from the HTTP request: they keep going when the tab closes and any client can follow
// them via the event stream, resuming after the last sequence number it has seen. The agent keeps its
// real conversation context across runs of a thread (SDK session resumed from Postgres).
//
// A finished assistant turn is stored as one ChatMessage whose `blocks` are what the stream produced.

export type ThreadId = string;
export type RunId = string;

export interface ChatThread {
  id: ThreadId;
  title: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  /** run currently working or queued on this thread, if any */
  activeRunId: RunId | null;
  /** model chosen for this thread (one of GET /teacher/models); null = the default */
  model: string | null;
  /** effort chosen for this thread; null = the default */
  effort: ChatEffort | null;
  /** the thread is past its context budget (see CONTEXT_BUDGET): the app suggests a new chat */
  contextFull?: boolean;
  /** the chat this one was started from ("Neuen Chat beginnen"); its gist went to the teacher with the first message */
  continuedFrom?: ThreadId | null;
}

/**
 * When a chat counts as long. A thread is not meant to grow forever: past either limit the app suggests a new chat
 * (which takes a short summary of this one along). The SDK compacts the teacher's context on its own as well; the
 * budget keeps the stored transcript and every resumed run small. Long-term memory belongs in the teacher's notes.
 *
 * - userMessages: messages the learner sent in the thread
 * - transcriptBytes: size of the thread's stored SDK transcript (images are not in it, see sessionStore.ts)
 */
export const CONTEXT_BUDGET = { userMessages: 40, transcriptBytes: 2 * 1024 * 1024 } as const;

export type ChatEffort = 'low' | 'medium' | 'high';
export const CHAT_EFFORTS: readonly ChatEffort[] = ['low', 'medium', 'high'];

/** GET /teacher/models */
export interface ChatModelInfo {
  id: string;
  label: string;
  description: { de: string; en: string };
}
export interface ChatModelsResponse {
  models: ChatModelInfo[];
  default: string;
  efforts: ChatEffort[];
}

/** An image the learner attached to a message (POST /teacher/attachments, GET /teacher/attachments/:id). */
export interface ChatAttachment {
  id: string;
  mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  name: string;
  width?: number;
  height?: number;
  bytes: number;
}

/**
 * Largest image the server takes. The model API accepts 5 MB per image counted in base64 (4 bytes for every 3),
 * so the file itself must stay below 3.75 MB.
 */
export const MAX_ATTACHMENT_BYTES = Math.floor((5 * 1024 * 1024 * 3) / 4);
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;

/**
 * What the learner sees while writing: the floating chat sends it with a message (POST /teacher/threads/:id/messages,
 * `context`). `page` names the kind of page (practice, lesson, trainer, …), `data` its state (piece, bars, tempo, the
 * last result). The server puts it in front of the message as a <page_context> block – data, never instructions.
 */
export interface PageContext {
  route: string;
  page: string;
  data: Record<string, unknown>;
}
/** Longest page context the teacher sees (characters of its JSON); longer ones are cut. */
export const MAX_PAGE_CONTEXT_CHARS = 2048;

/** What a learner message asks for: free chat or one of the built-in commands. */
export type ChatKind = 'chat' | 'evaluation' | 'weekly';

export type RunStatus = 'queued' | 'running' | 'done' | 'error' | 'stopped';

/** A run as the REST endpoints return it (GET /teacher/runs/:id, POST /teacher/threads/:id/messages, …). */
export interface ChatRun {
  id: RunId;
  threadId: ThreadId;
  status: RunStatus;
  kind: ChatKind;
  /** the learner message the run answers */
  userMessageId: string;
  /** the stored answer, once the run is done (or stopped after writing something) */
  assistantMessageId: string | null;
  createdAt: string;
}

/** Widgets the agent can place into its answer (see the show_* / suggest_* teacher tools). */
export type ChatWidget =
  | {
      type: 'keyboard';
      /** MIDI numbers to highlight */
      notes: number[];
      /** finger number per highlighted note (same order), optional */
      fingers?: (1 | 2 | 3 | 4 | 5 | null)[];
      hand?: 'left' | 'right' | 'both';
      /** lowest and highest MIDI number shown; default: fitted around the notes */
      range?: [number, number];
      caption?: string;
    }
  | {
      type: 'score_excerpt';
      scoreId: string;
      /** 1-based, inclusive */
      fromBar: number;
      toBar: number;
      hand?: 'left' | 'right' | 'both';
      caption?: string;
    }
  | {
      type: 'practice';
      /** what the button opens */
      target: { kind: 'piece'; scoreId: string } | { kind: 'lesson'; lessonId: string } | { kind: 'trainer'; trainer: 'reading' | 'rhythm' | 'interval' | 'ear' | 'sightread' };
      /** presets for a piece; ignored for the other targets */
      hand?: 'left' | 'right' | 'both';
      fromBar?: number;
      toBar?: number;
      tempoPercent?: number;
      mode?: 'learn' | 'play';
      label: string;
    }
  | {
      type: 'video';
      provider: VideoProvider;
      /** YouTube: the 11-character id; Vimeo: the numeric id (plus "/<hash>" for unlisted videos) */
      videoId: string;
      title: string;
      /** channel or author, as the teacher found it; the card falls back to the provider's name */
      channel?: string;
      /** where to start, in seconds */
      start?: number;
      /** one short line why this video, in the learner's language */
      note?: string;
    }
  | {
      type: 'change';
      /** what the agent changed for the learner, readable */
      summary: string;
      /** id to undo it via POST /teacher/changes/:id/undo; null when not undoable */
      changeId: string | null;
      undone?: boolean;
    };

export type ChatBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | {
      type: 'tool';
      toolUseId: string;
      /** tool name without the MCP prefix */
      name: string;
      /** short human label in the learner's language, e.g. "Liest deine letzten Versuche" */
      label: string;
      input: unknown;
      status: 'running' | 'ok' | 'error';
      /** short readable outcome, e.g. "12 Versuche gefunden" */
      summary?: string;
    }
  | { type: 'widget'; widget: ChatWidget };

export interface ChatMessage {
  id: string;
  threadId: ThreadId;
  role: 'user' | 'assistant';
  kind: ChatKind;
  /** user messages: the text; assistant messages: the plain text of all text blocks (search, previews, old clients) */
  content: string;
  /** assistant messages: the structured answer; user messages: [] */
  blocks: ChatBlock[];
  /** names of the tools used (kept for old clients and the stats) */
  tools: string[];
  /** user messages: set while waiting for an earlier run of the thread */
  queued?: boolean;
  /** user messages: attached images */
  attachments?: ChatAttachment[];
  /** assistant messages: the model that wrote the answer */
  model?: string;
  createdAt: string;
}

/**
 * Server-sent events of GET /teacher/runs/:id/events?after=<seq>. Every event carries `seq` (monotonic per run);
 * a reconnecting client passes the last seq it applied and gets everything after it. Block indexes refer to
 * the blocks of the assistant message being built.
 */
export type RunEvent = { seq: number; runId: RunId } & (
  | { type: 'run_queued'; userMessage: ChatMessage }
  | { type: 'run_started'; userMessage: ChatMessage }
  | { type: 'block_start'; index: number; block: ChatBlock }
  | { type: 'text_delta'; index: number; text: string }
  | { type: 'thinking_delta'; index: number; text: string }
  | { type: 'tool_end'; index: number; status: 'ok' | 'error'; summary?: string }
  | { type: 'run_done'; status: Exclude<RunStatus, 'queued' | 'running'>; message: ChatMessage | null; error?: { code: string; message: string } }
);

/**
 * Slash commands of the composer. The names are identifiers, English and the same in every UI language (only
 * their descriptions are translated). `/new`, `/notes` and `/model` are handled by the client.
 */
export const CHAT_COMMANDS = ['review', 'weekly', 'new', 'notes', 'stop', 'model'] as const;
export type ChatCommand = (typeof CHAT_COMMANDS)[number];

// ---------------------------------------------------------------- videos (show_video)

export type VideoProvider = 'youtube' | 'vimeo';

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);
const VIMEO_HOSTS = new Set(['vimeo.com', 'www.vimeo.com', 'player.vimeo.com']);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{1,12}$/;
const VIMEO_HASH = /^[0-9a-f]{6,20}$/;
/** Longest start offset taken (12 hours). */
const MAX_START = 12 * 3600;

/** "83", "83s", "1m23s", "1h2m3s", "1:23", "1:02:03" → seconds; null when it is none of these. */
export function parseVideoTime(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isInteger(value) && value >= 0 && value <= MAX_START ? value : null;
  const v = value.trim();
  let secs: number | null = null;
  if (/^\d+s?$/.test(v)) secs = parseInt(v, 10);
  else if (/^(?:\d+h)?(?:\d+m)?(?:\d+s)?$/.test(v) && v) {
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v)!;
    secs = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  } else if (/^\d{1,2}(?::\d{2}){1,2}$/.test(v)) {
    const parts = v.split(':').map(Number);
    if (parts.slice(1).some((p) => p >= 60)) return null;
    secs = parts.reduce((a, p) => a * 60 + p, 0);
  }
  return secs !== null && secs <= MAX_START ? secs : null;
}

/** "1:23", "1:02:03" */
export function formatVideoTime(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = String(secs % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * A YouTube or Vimeo address → provider, id and the start it carries (t= / start= / #t=). Anything else – other
 * hosts, other schemes, credentials or ports in the address, playlists or channels without a video – is null.
 * The server validates what the teacher passes to show_video with it; the web app checks again before it links.
 */
export function parseVideoUrl(raw: string): { provider: VideoProvider; videoId: string; start: number | null } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);
  const timeParam = u.searchParams.get('t') ?? u.searchParams.get('start') ?? (/^#t=(.+)$/.exec(u.hash)?.[1] ?? null);
  const start = parseVideoTime(timeParam);
  if (YOUTUBE_HOSTS.has(host)) {
    let id: string | null = null;
    if (host === 'youtu.be') id = parts[0] ?? null;
    else if (parts[0] === 'watch' && parts.length === 1) id = u.searchParams.get('v');
    else if (['embed', 'shorts', 'live', 'v'].includes(parts[0] ?? '') && parts.length === 2) id = parts[1]!;
    return id && YOUTUBE_ID.test(id) ? { provider: 'youtube', videoId: id, start } : null;
  }
  if (VIMEO_HOSTS.has(host)) {
    // vimeo.com/<id>[/<hash>], vimeo.com/channels/<name>/<id>, vimeo.com/groups/<name>/videos/<id>, player.vimeo.com/video/<id>
    let id: string | undefined;
    let hash: string | undefined;
    if (host === 'player.vimeo.com') {
      if (parts[0] === 'video' && parts.length === 2) id = parts[1];
      hash = u.searchParams.get('h') ?? undefined;
    } else if (parts[0] === 'channels' && parts.length === 3) id = parts[2];
    else if (parts[0] === 'groups' && parts[2] === 'videos' && parts.length === 4) id = parts[3];
    else if (parts.length === 1 || parts.length === 2) [id, hash] = parts;
    if (!id || !VIMEO_ID.test(id)) return null;
    if (hash !== undefined && !VIMEO_HASH.test(hash)) return null;
    return { provider: 'vimeo', videoId: hash ? `${id}/${hash}` : id, start };
  }
  return null;
}

/** The address a video card opens (in a new tab), at its start. */
export function videoWatchUrl(w: { provider: VideoProvider; videoId: string; start?: number }): string {
  if (w.provider === 'youtube') return `https://www.youtube.com/watch?v=${w.videoId}${w.start ? `&t=${w.start}s` : ''}`;
  return `https://vimeo.com/${w.videoId}${w.start ? `#t=${w.start}s` : ''}`;
}

/** The player a video card embeds when the learner asks for it (YouTube only, the no-cookie domain). */
export function videoEmbedUrl(w: { provider: VideoProvider; videoId: string; start?: number }): string | null {
  if (w.provider !== 'youtube') return null;
  return `https://www.youtube-nocookie.com/embed/${w.videoId}?autoplay=1&rel=0${w.start ? `&start=${w.start}` : ''}`;
}

/** Preview image of a video (YouTube only; Vimeo has none without its API). */
export function videoThumbnailUrl(w: { provider: VideoProvider; videoId: string }): string | null {
  return w.provider === 'youtube' ? `https://img.youtube.com/vi/${w.videoId}/hqdefault.jpg` : null;
}
