// Runs the Claude teacher with the Agent SDK: the in-process MCP tools from tools.ts and, in chat runs, the built-in
// WebSearch/WebFetch (TEACHER_WEB=0 turns them off) – nothing else; see sdkOptions.ts for the options and the check.
//
// Background jobs are stateless (persistSession: false). A chat run belongs to a thread whose SDK session is kept
// in Postgres (PgSessionStore): the first run starts the session with a fixed id, later runs resume it. The CLI
// subprocess writes its transcript under /tmp only; the copy for a new session is removed after the run (a resumed
// session lives in a temporary config dir that the SDK removes itself).

import { mkdir, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SDKUserMessage, SessionStore } from '@anthropic-ai/claude-agent-sdk';
import type { ChatEffort, PageContext } from '../../shared/teacherChat.js';
import { DEFAULT_LANG, type Lang } from '../../shared/i18n/core.js';
import type { TeacherMode } from '../../shared/settings.js';
import type { Config } from '../config.js';
import type { Sql } from '../db.js';
import { serverText, type ServerMsgKey } from '../messages.js';
import * as store from '../store.js';
import { BlockWriter } from './blocks.js';
import { teacherSystemPrompt } from './prompt.js';
import { SdkEventMapper, type ToolDescriber } from './sdkEvents.js';
import { assertToolSurface, COMPACTION_KILL_SWITCHES, TEACHER_MCP_SERVER, teacherQueryOptions } from './sdkOptions.js';
import { TEACHER_TOOLS, ToolInputError, type TeacherTool, type ToolContext } from './tools.js';
import { toolText } from './tools.i18n.js';
import { webToolLabel, webToolSummary } from './webTools.js';

/** Plain progress of runners that do not write blocks (scripted runners in tests): text deltas and tool names. */
export type TeacherEvent = { type: 'delta'; text: string } | { type: 'tool'; name: string };

/** The SDK session of a chat thread. */
export interface TeacherSession {
  store: SessionStore;
  /** UUID of the session */
  sessionId: string;
  /** the store holds the session already: resume it (else start it with this id) */
  resume: boolean;
}

export interface TeacherRunInput {
  userId: string;
  day: string;
  prompt: string;
  onEvent?: (e: TeacherEvent) => void;
  signal?: AbortSignal;
  /** background jobs get fewer turns than a chat */
  maxTurns?: number;
  /** background job this run belongs to; feedback written by give_feedback is linked to it */
  jobId?: string;
  /** what give_feedback writes in this run (default: session) */
  feedbackKind?: 'session' | 'week' | 'checkpoint';
  /** the learner's language: selects the system prompt and the language of everything written for the learner (default: the settings) */
  lang?: Lang;
  /** chat runs: where the answer streams into (text, thinking, tool cards, widgets) */
  blocks?: BlockWriter;
  /** chat runs: the SDK session of the thread */
  session?: TeacherSession;
  /** chat runs: the learner's own message (the prompt wraps it with context) */
  request?: string;
  /** chat runs: the model of the thread (default: TEACHER_MODEL / TEACHER_MODEL_DEEP by kind) */
  model?: string;
  /** chat runs: the effort chosen for the thread (default: the model's) */
  effort?: ChatEffort;
  /** chat runs: images the learner attached to the message; they go to the model with the prompt */
  images?: { mime: string; name: string; data: Buffer }[];
  /** chat runs: the page the learner was on (already in the prompt as <page_context>; the stub names it) */
  pageContext?: PageContext;
}

/** The prompt as the SDK takes it: plain text, or one user message with the images in front of the text. */
export function sdkPrompt(text: string, images: TeacherRunInput['images']): string | AsyncIterable<SDKUserMessage> {
  if (!images?.length) return text;
  const message: SDKUserMessage = {
    type: 'user',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [
        ...images.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.mime as 'image/png', data: i.data.toString('base64') } })),
        { type: 'text' as const, text },
      ],
    },
  };
  return (async function* () {
    yield message;
  })();
}

/** The tool context of a run – also what a scripted runner in tests passes to callTeacherTool. */
export function toolContext(sql: Sql, input: Pick<TeacherRunInput, 'userId' | 'day' | 'jobId' | 'feedbackKind' | 'lang'>): ToolContext {
  return { sql, userId: input.userId, today: input.day, ...(input.jobId ? { jobId: input.jobId } : {}), ...(input.feedbackKind ? { feedbackKind: input.feedbackKind } : {}), ...(input.lang ? { lang: input.lang } : {}) };
}

export interface TeacherRunResult {
  text: string;
  tools: string[];
  turns?: number;
  costUsd?: number;
  /** the SDK session the run wrote to (chat runs) */
  sessionId?: string;
}

/** Label and outcome of the tool cards, in the learner's language. */
export function toolDescriber(lang: Lang): ToolDescriber {
  const find = (name: string) => TEACHER_TOOLS.find((t) => t.name === name) as TeacherTool | undefined;
  return {
    label: (name, input) => webToolLabel(name, input, lang) ?? find(name)?.label?.[lang] ?? toolText(lang, 'working'),
    summary: (name, result, input) => webToolSummary(name, result, input, lang) ?? find(name)?.summarize?.(result, lang),
    failed: () => toolText(lang, 'failed'),
  };
}

/** Where the CLI keeps its own copy of a transcript (HOME=/tmp in the container). */
function localConfigDir(child: Record<string, string | undefined>): string {
  return child.CLAUDE_CONFIG_DIR || path.join(child.HOME || os.tmpdir(), '.claude');
}

/** Remove the CLI's local copy of a session (the store has it); best effort. */
async function removeLocalTranscript(configDir: string, sessionId: string): Promise<void> {
  const projects = path.join(configDir, 'projects');
  const dirs = await readdir(projects).catch(() => [] as string[]);
  for (const d of dirs) {
    await rm(path.join(projects, d, `${sessionId}.jsonl`), { force: true }).catch(() => {});
    await rm(path.join(projects, d, sessionId), { recursive: true, force: true }).catch(() => {});
  }
}


export interface TeacherRunner {
  readonly mode: TeacherMode;
  readonly model: string;
  run(input: TeacherRunInput): Promise<TeacherRunResult>;
}

export type TeacherErrorCode = 'disabled' | 'rate_limit' | 'auth' | 'billing' | 'timeout' | 'unavailable' | 'busy';

const MESSAGE_KEYS: Record<TeacherErrorCode, ServerMsgKey> = {
  disabled: 'teacherDisabled', rate_limit: 'teacherRateLimit', auth: 'teacherAuth', billing: 'teacherBilling', timeout: 'teacherTimeout', unavailable: 'teacherUnavailable', busy: 'teacherBusy',
};

/** The failure categories (keys: every TeacherErrorCode). */
export const TEACHER_ERROR_CODES: Readonly<Record<TeacherErrorCode, ServerMsgKey>> = MESSAGE_KEYS;

/** The friendly message for a failure category, in `lang`. */
export function teacherErrorMessage(code: TeacherErrorCode, lang: Lang = DEFAULT_LANG): string {
  return serverText(lang, MESSAGE_KEYS[code]);
}

export class TeacherError extends Error {
  /** `userMessage` is the friendly text in the default language; `localized(lang)` gives it in the learner's. */
  constructor(public code: TeacherErrorCode, public userMessage: string, detail?: string) {
    super(detail ?? userMessage);
  }

  localized(lang: Lang): string {
    return teacherErrorMessage(this.code, lang);
  }
}

export function teacherError(code: TeacherErrorCode, detail?: string): TeacherError {
  return new TeacherError(code, teacherErrorMessage(code), detail);
}

/** Map SDK / CLI error signals to a friendly category. */
export function classifyTeacherFailure(signal: string): TeacherErrorCode {
  const s = signal.toLowerCase();
  if (/rate.?limit|usage limit|429|quota|limit reached/.test(s)) return 'rate_limit';
  if (/authentication|unauthori[sz]ed|401|invalid api key|oauth|login|token.*expired|expired.*token|not logged in/.test(s)) return 'auth';
  if (/billing|credit balance|payment|account_on_hold/.test(s)) return 'billing';
  if (/abort|timed? ?out/.test(s)) return 'timeout';
  return 'unavailable';
}

const SERVER = TEACHER_MCP_SERVER;

export function childEnv(): Record<string, string | undefined> {
  const pass = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CONFIG_DIR',
    'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE'];
  const env: Record<string, string | undefined> = {};
  for (const k of pass) if (process.env[k] !== undefined) env[k] = process.env[k];
  // The database password never reaches the CLI subprocess. HOME must be writable (/tmp in the container).
  env.HOME ??= os.tmpdir();
  env.DISABLE_AUTOUPDATER = '1';
  env.DISABLE_TELEMETRY = '1';
  env.DISABLE_ERROR_REPORTING = '1';
  env.CLAUDE_AGENT_SDK_CLIENT_APP = 'tastentier/1.0.0';
  // compaction keeps a long chat's context bounded: nothing may switch it off
  for (const k of COMPACTION_KILL_SWITCHES) delete env[k];
  return env;
}

/** Session reviews and chat use the everyday model; the weekly letter and the checkpoint the deep one. */
export function modelFor(config: Pick<Config, 'teacherModel'> & Partial<Pick<Config, 'teacherModelDeep'>>, kind?: TeacherRunInput['feedbackKind']): string {
  return (kind === 'week' || kind === 'checkpoint') && config.teacherModelDeep ? config.teacherModelDeep : config.teacherModel;
}

export function createTeacherRunner(sql: Sql, config: Pick<Config, 'teacherMode' | 'teacherModel' | 'teacherMaxTurns' | 'teacherTimeoutMs'> & Partial<Pick<Config, 'teacherModelDeep' | 'teacherThinking' | 'teacherWeb'>>): TeacherRunner {
  return {
    mode: config.teacherMode,
    model: config.teacherModel,
    async run(input) {
      if (config.teacherMode === 'aus') throw teacherError('disabled');
      const sdk = await import('@anthropic-ai/claude-agent-sdk');
      const lang = await store.userLang(sql, input.userId, input.lang);
      const ctx = toolContext(sql, { ...input, lang });
      const out = input.blocks ?? new BlockWriter();
      if (input.blocks) ctx.emitWidget = (w) => out.widget(w);
      const mapper = new SdkEventMapper(out, toolDescriber(lang));
      const called: string[] = [];

      const tools = TEACHER_TOOLS.map((t) =>
        sdk.tool(
          t.name,
          t.description,
          t.shape,
          async (args: unknown) => {
            called.push(t.name);
            try {
              const result = await (t.run as (a: unknown, c: ToolContext) => Promise<unknown>)(args, ctx);
              return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
            } catch (err) {
              const text = err instanceof ToolInputError ? err.message : 'Internal error in the tool. Please carry on without this tool.';
              return { content: [{ type: 'text' as const, text }], isError: true };
            }
          },
          { annotations: { readOnlyHint: t.readOnly, destructiveHint: false, openWorldHint: false }, alwaysLoad: true },
        ),
      );
      const server = sdk.createSdkMcpServer({ name: SERVER, version: '1.0.0', tools });

      const abort = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        abort.abort();
      }, config.teacherTimeoutMs);
      const onOuterAbort = () => abort.abort();
      input.signal?.addEventListener('abort', onOuterAbort);

      let failure: string | null = null;
      let turns: number | undefined;
      let costUsd: number | undefined;
      let stderrTail = '';

      const env = childEnv();
      const session = input.session;
      // web search only in the chat (the learner is there to read the sources); background jobs work on app data
      const webOn = config.teacherWeb !== false && !!input.blocks;
      // a fixed working directory: the SDK derives the session's project key from it
      const cwd = path.join(os.tmpdir(), 'tastentier-teacher');
      await mkdir(cwd, { recursive: true }).catch(() => {});
      try {
        const options = teacherQueryOptions({
          model: input.model ?? modelFor(config, input.feedbackKind),
          ...(input.effort ? { effort: input.effort } : {}),
          systemPrompt: teacherSystemPrompt(lang, { web: webOn }),
          mcpServer: server,
          ...(session ? { session } : {}),
          thinking: !!input.blocks && config.teacherThinking !== false,
          web: webOn,
          maxTurns: input.maxTurns ?? config.teacherMaxTurns,
          abortController: abort,
          cwd,
          env,
          stderr: (data: string) => {
            stderrTail = (stderrTail + data).slice(-2000);
          },
        });
        // exactly the MCP tools of tools.ts (+ WebSearch/WebFetch): refuse to start with anything else
        assertToolSurface(options, TEACHER_TOOLS.map((t) => t.name));
        const q = sdk.query({ prompt: sdkPrompt(input.prompt, input.images), options });
        for await (const msg of q) {
          mapper.handle(msg);
          if (msg.type === 'assistant') {
            if (msg.error) failure = msg.error;
          } else if (msg.type === 'result') {
            turns = msg.num_turns;
            costUsd = msg.total_cost_usd;
            if (msg.subtype !== 'success') failure ??= msg.subtype;
            else if (msg.is_error) failure ??= msg.result || 'error';
          }
        }
      } catch (err) {
        failure ??= String((err as Error)?.message ?? err);
      } finally {
        clearTimeout(timer);
        input.signal?.removeEventListener('abort', onOuterAbort);
        if (session && !session.resume) await removeLocalTranscript(localConfigDir(env), session.sessionId);
      }

      const sessionId = session ? (mapper.sessionId ?? session.sessionId) : undefined;
      const text = out.plainText();
      if (timedOut) throw teacherError('timeout');
      if (failure === 'error_max_turns' && text) {
        out.text(serverText(lang, 'teacherStepLimit'));
        return { text: out.plainText(), tools: called, turns, costUsd, sessionId };
      }
      // the detail is logged and stored: the answer's length only, never the learner-facing text itself
      if (failure) throw teacherError(classifyTeacherFailure(`${failure} ${text} ${stderrTail}`), `${failure} | answer: ${text.length} chars | ${stderrTail.slice(-500)}`);
      if (!text) throw teacherError('unavailable', `empty answer | ${stderrTail.slice(-500)}`);
      return { text, tools: called, turns, costUsd, sessionId };
    },
  };
}
