// Runs the Claude teacher with the Agent SDK: no built-in tools, only the in-process MCP tools
// from tools.ts. Stateless – memory lives in the database, nothing depends on SDK session files.

import os from 'node:os';
import { DEFAULT_LANG, type Lang } from '../../shared/i18n/core.js';
import type { TeacherMode } from '../../shared/settings.js';
import type { Config } from '../config.js';
import type { Sql } from '../db.js';
import { serverText, type ServerMsgKey } from '../messages.js';
import * as store from '../store.js';
import { teacherSystemPrompt } from './prompt.js';
import { TEACHER_TOOLS, ToolInputError, type ToolContext } from './tools.js';

export type TeacherEvent = { type: 'delta'; text: string } | { type: 'tool'; name: string };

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

const SERVER = 'tastentier';

function childEnv(): Record<string, string | undefined> {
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
  return env;
}

/** Session reviews and chat use the everyday model; the weekly letter and the checkpoint the deep one. */
export function modelFor(config: Pick<Config, 'teacherModel'> & Partial<Pick<Config, 'teacherModelDeep'>>, kind?: TeacherRunInput['feedbackKind']): string {
  return (kind === 'week' || kind === 'checkpoint') && config.teacherModelDeep ? config.teacherModelDeep : config.teacherModel;
}

export function createTeacherRunner(sql: Sql, config: Pick<Config, 'teacherMode' | 'teacherModel' | 'teacherMaxTurns' | 'teacherTimeoutMs'> & Partial<Pick<Config, 'teacherModelDeep'>>): TeacherRunner {
  return {
    mode: config.teacherMode,
    model: config.teacherModel,
    async run(input) {
      if (config.teacherMode === 'aus') throw teacherError('disabled');
      const sdk = await import('@anthropic-ai/claude-agent-sdk');
      const lang = await store.userLang(sql, input.userId, input.lang);
      const ctx = toolContext(sql, { ...input, lang });
      const called: string[] = [];

      const tools = TEACHER_TOOLS.map((t) =>
        sdk.tool(
          t.name,
          t.description,
          t.shape,
          async (args: unknown) => {
            called.push(t.name);
            input.onEvent?.({ type: 'tool', name: t.name });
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

      const parts: string[] = [];
      let streamed = '';
      let failure: string | null = null;
      let turns: number | undefined;
      let costUsd: number | undefined;
      let stderrTail = '';

      try {
        const q = sdk.query({
          prompt: input.prompt,
          options: {
            model: modelFor(config, input.feedbackKind),
            systemPrompt: teacherSystemPrompt(lang),
            tools: [],
            mcpServers: { [SERVER]: server },
            strictMcpConfig: true,
            allowedTools: [`mcp__${SERVER}__*`],
            permissionMode: 'dontAsk',
            settingSources: [],
            persistSession: false,
            maxTurns: input.maxTurns ?? config.teacherMaxTurns,
            includePartialMessages: true,
            abortController: abort,
            cwd: os.tmpdir(),
            env: childEnv(),
            stderr: (data: string) => {
              stderrTail = (stderrTail + data).slice(-2000);
            },
          },
        });
        for await (const msg of q) {
          if (msg.type === 'stream_event') {
            const ev = msg.event as { type: string; delta?: { type: string; text?: string } };
            if (msg.parent_tool_use_id === null && ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
              if (streamed === '' && parts.length > 0) input.onEvent?.({ type: 'delta', text: '\n\n' });
              streamed += ev.delta.text;
              input.onEvent?.({ type: 'delta', text: ev.delta.text });
            }
          } else if (msg.type === 'assistant') {
            if (msg.error) failure = msg.error;
            const text = (msg.message.content as { type: string; text?: string }[]).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
            if (text.trim()) {
              if (!streamed) input.onEvent?.({ type: 'delta', text: (parts.length ? '\n\n' : '') + text });
              parts.push(text.trim());
            }
            streamed = '';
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
      }

      const text = parts.join('\n\n').trim();
      if (timedOut) throw teacherError('timeout');
      if (failure === 'error_max_turns' && text) {
        return { text: `${text}\n\n${serverText(lang, 'teacherStepLimit')}`, tools: called, turns, costUsd };
      }
      if (failure) throw teacherError(classifyTeacherFailure(`${failure} ${text} ${stderrTail}`), `${failure} | ${text.slice(0, 300)} | ${stderrTail.slice(-500)}`);
      if (!text) throw teacherError('unavailable', `empty answer | ${stderrTail.slice(-500)}`);
      return { text, tools: called, turns, costUsd };
    },
  };
}
