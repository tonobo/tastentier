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
}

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
