// SDK messages of one chat run as the Agent SDK yields them with includePartialMessages and summarised thinking
// (shapes as in @anthropic-ai/claude-agent-sdk 0.3.x; ids shortened, usage fields trimmed). The run:
//   message 1 (streamed): thinking, text, tool_use get_recent_attempts
//   tool result (JSON text)
//   message 2 (streamed): tool_use get_learner_profile + a subagent's chatter in between
//   tool result as an error
//   message 3 (not streamed – only the complete assistant message): text
//   result

const S = '6f1c2a8e-0b7d-4c55-9a8e-2f4a1c3b5d70';
const base = { session_id: S, parent_tool_use_id: null };
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const ev = (event: unknown) => ({ type: 'stream_event', event, uuid: uuid(), ...base });

const attempts = { period: { from: '2026-12-05', to: '2026-12-11' }, attempts_total: 3, pieces: [{ id: 'u4-haenschen', attempts: 3 }] };

export const SDK_CHAT_RUN: Array<{ type: string; [k: string]: unknown }> = [
  { type: 'system', subtype: 'init', cwd: '/tmp/tastentier-teacher', tools: ['mcp__tastentier__get_recent_attempts'], mcp_servers: [{ name: 'tastentier', status: 'connected' }], model: 'claude-sonnet-5-5', permissionMode: 'dontAsk', apiKeySource: 'none', claude_code_version: '2.1.300', uuid: uuid(), session_id: S },

  // ---- message 1
  ev({ type: 'message_start', message: { id: 'msg_01', type: 'message', role: 'assistant', content: [], model: 'claude-sonnet-5-5' } }),
  ev({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }),
  ev({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'The learner asks about today. ' } }),
  ev({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'I should look at the attempts.' } }),
  ev({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'EqQBCkgIAR…' } }),
  ev({ type: 'content_block_stop', index: 0 }),
  { type: 'assistant', message: { id: 'msg_01', type: 'message', role: 'assistant', content: [{ type: 'thinking', thinking: 'The learner asks about today. I should look at the attempts.', signature: 'EqQBCkgIAR…' }] }, uuid: uuid(), ...base },
  ev({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }),
  ev({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Ich schaue ' } }),
  ev({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'kurz nach.' } }),
  ev({ type: 'content_block_stop', index: 1 }),
  { type: 'assistant', message: { id: 'msg_01', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'Ich schaue kurz nach.' }] }, uuid: uuid(), ...base },
  ev({ type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_01', name: 'mcp__tastentier__get_recent_attempts', input: {} } }),
  ev({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"days":' } }),
  ev({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: ' 7}' } }),
  ev({ type: 'content_block_stop', index: 2 }),
  { type: 'assistant', message: { id: 'msg_01', type: 'message', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_01', name: 'mcp__tastentier__get_recent_attempts', input: { days: 7 } }] }, uuid: uuid(), ...base },
  ev({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 80 } }),
  ev({ type: 'message_stop' }),
  { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_01', content: [{ type: 'text', text: JSON.stringify(attempts) }] }] }, tool_use_result: [{ type: 'text', text: JSON.stringify(attempts) }], uuid: uuid(), ...base },

  // ---- message 2
  ev({ type: 'message_start', message: { id: 'msg_02', type: 'message', role: 'assistant', content: [] } }),
  ev({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_02', name: 'mcp__tastentier__get_learner_profile', input: {} } }),
  ev({ type: 'content_block_stop', index: 0 }),
  { type: 'assistant', message: { id: 'msg_02', type: 'message', role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_02', name: 'mcp__tastentier__get_learner_profile', input: {} }] }, uuid: uuid(), ...base },
  // a subagent's messages carry parent_tool_use_id: never part of the answer
  { type: 'assistant', message: { id: 'msg_sub', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'subagent chatter' }] }, uuid: uuid(), session_id: S, parent_tool_use_id: 'toolu_02' },
  { type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'subagent delta' } }, uuid: uuid(), session_id: S, parent_tool_use_id: 'toolu_02' },
  { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_02', content: 'Internal error in the tool. Please carry on without this tool.', is_error: true }] }, uuid: uuid(), ...base },

  // ---- message 3, not streamed (e.g. a fallback without partial messages)
  { type: 'assistant', message: { id: 'msg_03', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'Spiel heute Takt 3 langsam.' }] }, uuid: uuid(), ...base },

  { type: 'result', subtype: 'success', is_error: false, num_turns: 3, result: 'Spiel heute Takt 3 langsam.', total_cost_usd: 0.012, duration_ms: 9000, uuid: uuid(), session_id: S },
];

export const SDK_CHAT_SESSION_ID = S;
