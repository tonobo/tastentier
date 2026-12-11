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
  /** model chosen for this thread (null: the server's default); applies from the next message on */
  model: string | null;
  /** reasoning effort chosen for this thread (null: default) */
  effort: ChatEffort | null;
}

export type ChatEffort = 'low' | 'medium' | 'high';
export const CHAT_EFFORTS: readonly ChatEffort[] = ['low', 'medium', 'high'];

/** GET /teacher/models: what the learner can choose from. */
export interface ChatModelOption {
  id: string;
  label: string;
  /** one line, per UI language */
  description: { de: string; en: string };
}
export interface ChatModels {
  models: ChatModelOption[];
  /** id of the model used when a thread has none chosen */
  default: string;
  efforts: ChatEffort[];
}

/** What a learner message asks for: free chat or one of the built-in commands. */
export type ChatKind = 'chat' | 'evaluation' | 'weekly';

export type RunStatus = 'queued' | 'running' | 'done' | 'error' | 'stopped';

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

/** An image the learner sent with a message (screenshot, photo). Uploaded before sending: POST /teacher/attachments. */
export interface ChatAttachment {
  id: string;
  mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  name: string;
  width?: number;
  height?: number;
  bytes: number;
}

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
  /** assistant messages: id of the model that wrote it */
  model?: string;
  /** user messages: images sent with it (GET /teacher/attachments/:id) */
  attachments?: ChatAttachment[];
  /** user messages: set while waiting for an earlier run of the thread */
  queued?: boolean;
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
