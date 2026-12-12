// The Agent SDK options of a teacher run, built by a pure function (no SDK import at runtime) so that the unit tests
// can check what the real path hands to the CLI: which tools exist, which run without asking, the permission mode
// and the compaction settings.
//
// Tool surface: the in-process MCP tools of tools.ts and – in chat runs, unless TEACHER_WEB=0 – the built-in
// WebSearch and WebFetch. Nothing else: no shell, no file system, no edits, no subagents. `assertToolSurface`
// checks this before every run and refuses to start otherwise.
//
// Permission mode: 'dontAsk'. Everything in allowedTools runs on its own ("auto mode" for the learner: the teacher
// searches without asking), everything else is denied without a prompt. The SDK's 'auto' mode would put a model
// classifier in front of each call – extra latency and cost, and a decision we cannot predict, for a tool list that
// is fixed anyway.
//
// Compaction: on, explicitly (the flag-settings layer wins over anything else; settingSources is empty), with a
// window of COMPACT_WINDOW tokens. A resumed chat is compacted by the CLI once its context passes that window instead
// of growing with every turn. The child environment never carries DISABLE_AUTO_COMPACT / DISABLE_COMPACT.

import type { McpSdkServerConfigWithInstance, Options, SessionStore } from '@anthropic-ai/claude-agent-sdk';
import type { ChatEffort } from '../../shared/teacherChat.js';

export const TEACHER_MCP_SERVER = 'tastentier';
/** The only built-in tools the teacher may have. */
export const WEB_TOOLS = ['WebSearch', 'WebFetch'] as const;
/** Context (tokens) at which the CLI compacts a chat; the SDK's minimum is 100k. */
export const COMPACT_WINDOW = 100_000;
/** Environment switches of the CLI that would turn compaction off – never passed to the child. */
export const COMPACTION_KILL_SWITCHES = ['DISABLE_AUTO_COMPACT', 'DISABLE_COMPACT'] as const;

export interface TeacherQueryInput {
  model: string;
  effort?: ChatEffort;
  systemPrompt: string;
  mcpServer: McpSdkServerConfigWithInstance;
  session?: { store: SessionStore; sessionId: string; resume: boolean };
  /** chat runs: summarised thinking */
  thinking: boolean;
  /** WebSearch + WebFetch */
  web: boolean;
  maxTurns: number;
  abortController: AbortController;
  cwd: string;
  env: Record<string, string | undefined>;
  stderr: (data: string) => void;
}

export function teacherQueryOptions(i: TeacherQueryInput): Options {
  const web = i.web ? [...WEB_TOOLS] : [];
  return {
    model: i.model,
    ...(i.effort ? { effort: i.effort } : {}),
    systemPrompt: i.systemPrompt,
    tools: web,
    mcpServers: { [TEACHER_MCP_SERVER]: i.mcpServer },
    strictMcpConfig: true,
    allowedTools: [`mcp__${TEACHER_MCP_SERVER}__*`, ...web],
    permissionMode: 'dontAsk',
    settingSources: [],
    settings: { autoCompactEnabled: true, autoCompactWindow: COMPACT_WINDOW },
    ...(i.session
      ? {
          persistSession: true, sessionStore: i.session.store, sessionStoreFlush: 'eager' as const,
          ...(i.session.resume ? { resume: i.session.sessionId } : { sessionId: i.session.sessionId }),
        }
      : { persistSession: false }),
    ...(i.thinking ? { thinking: { type: 'adaptive' as const, display: 'summarized' as const } } : {}),
    maxTurns: i.maxTurns,
    includePartialMessages: true,
    abortController: i.abortController,
    cwd: i.cwd,
    env: i.env,
    stderr: i.stderr,
  };
}

export class ToolSurfaceError extends Error {}

/**
 * The options give the teacher exactly the MCP tools `expected` (by name) and at most WebSearch/WebFetch – no other
 * built-in tool, no other MCP server, no settings from disk, no permission mode that asks or bypasses. Throws a
 * ToolSurfaceError naming what is wrong.
 */
export function assertToolSurface(options: Options, expected: readonly string[]): void {
  const fail = (why: string) => {
    throw new ToolSurfaceError(`teacher tool surface: ${why}`);
  };
  const builtins = options.tools;
  if (!Array.isArray(builtins)) fail('tools must be an explicit list');
  const allowedBuiltins = new Set<string>(WEB_TOOLS);
  for (const t of builtins as string[]) if (!allowedBuiltins.has(t)) fail(`built-in tool ${t} is not allowed`);
  const servers = Object.keys(options.mcpServers ?? {});
  if (servers.length !== 1 || servers[0] !== TEACHER_MCP_SERVER) fail(`MCP servers must be exactly ${TEACHER_MCP_SERVER}, got ${servers.join(', ')}`);
  const server = options.mcpServers![TEACHER_MCP_SERVER] as { type?: string; instance?: unknown; name?: string };
  if (server.type !== 'sdk') fail('the MCP server must be the in-process one');
  const want = [`mcp__${TEACHER_MCP_SERVER}__*`, ...(builtins as string[])].sort();
  const allowed = [...(options.allowedTools ?? [])].sort();
  if (JSON.stringify(allowed) !== JSON.stringify(want)) fail(`allowedTools must be ${want.join(', ')}, got ${allowed.join(', ')}`);
  if (options.permissionMode !== 'dontAsk') fail(`permissionMode must be dontAsk, got ${options.permissionMode}`);
  if (options.allowDangerouslySkipPermissions) fail('permission checks must not be skipped');
  if (!options.strictMcpConfig) fail('strictMcpConfig must be on');
  if (!Array.isArray(options.settingSources) || options.settingSources.length) fail('no settings may be loaded from disk');
  if (options.canUseTool) fail('no permission callback');
  if (options.agents && Object.keys(options.agents).length) fail('no subagents');
  const settings = options.settings as { autoCompactEnabled?: boolean } | undefined;
  if (!settings || settings.autoCompactEnabled !== true) fail('auto-compaction must be on');
  for (const k of COMPACTION_KILL_SWITCHES) if (options.env?.[k] !== undefined) fail(`${k} must not reach the CLI`);
  const registered = registeredToolNames(server);
  if (registered && JSON.stringify([...registered].sort()) !== JSON.stringify([...expected].sort())) {
    fail(`MCP tools differ: registered ${registered.join(', ')}, expected ${expected.join(', ')}`);
  }
}

/** Names of the tools an in-process MCP server registered (null when the server does not expose them). */
function registeredToolNames(server: { instance?: unknown }): string[] | null {
  const tools = (server.instance as { _registeredTools?: Record<string, unknown> } | undefined)?._registeredTools;
  return tools && typeof tools === 'object' ? Object.keys(tools) : null;
}
