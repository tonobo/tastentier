// Client plumbing of the teacher chat: SSE parsing, slash commands, following a run across dropped connections
// and the adapter that serves the older single-conversation endpoints through the same interface.

import { describe, expect, it } from 'vitest';
import { ApiError, type TeacherStreamEvent } from '../../src/web/api';
import type { ChatMessage, RunEvent } from '../../src/shared/teacherChat';
import { applyRunEvent, emptyChat, hasGap, isTerminal, registerRun, type ChatState } from '../../src/web/teacher/chatState';
import { matchCommands, moveSelection, parseCommand } from '../../src/web/teacher/commands';
import { followRun } from '../../src/web/teacher/follow';
import { inputLines } from '../../src/web/teacher/MessageView';
import { createSseParser, type SseMessage } from '../../src/web/teacher/sse';
import { createLegacyTransport } from '../../src/web/teacher/transport';
import { teacherMsg } from '../../src/web/pages/Teacher.i18n';

describe('SSE parser', () => {
  const parse = (chunks: string[]) => {
    const out: SseMessage[] = [];
    const p = createSseParser((m) => out.push(m));
    for (const c of chunks) p.push(c);
    return out;
  };

  it('reads events split anywhere across chunks', () => {
    const text = 'event: text_delta\ndata: {"seq":3,"text":"Hal"}\n\nevent: run_done\ndata: {"seq":4}\n\n';
    const whole = parse([text]);
    expect(whole).toEqual([{ event: 'text_delta', data: '{"seq":3,"text":"Hal"}' }, { event: 'run_done', data: '{"seq":4}' }]);
    for (let i = 1; i < text.length; i++) expect(parse([text.slice(0, i), text.slice(i)]), `split at ${i}`).toEqual(whole);
    expect(parse(text.split(''))).toEqual(whole);
  });

  it('handles CRLF, comments, ids, multi-line data and events without a name', () => {
    expect(parse([': keep-alive\r\n\r\nid: 7\r\nevent: x\r\ndata: a\r\ndata: b\r\n\r\ndata: plain\r', '\n\r\n'])).toEqual([
      { event: 'x', data: 'a\nb', id: '7' },
      { event: 'message', data: 'plain' },
    ]);
  });

  it('dispatches nothing for an unfinished event', () => {
    expect(parse(['event: x\ndata: 1\n'])).toEqual([]);
  });
});

describe('slash commands', () => {
  it('offers the commands that start with what is typed', () => {
    expect(matchCommands('/')).toEqual(['review', 'weekly', 'new', 'notes', 'stop', 'model']);
    expect(matchCommands('/n')).toEqual(['new', 'notes']);
    expect(matchCommands('/NO')).toEqual(['notes']);
    expect(matchCommands('/x')).toEqual([]);
    expect(matchCommands('/weekly please')).toEqual([]);
    expect(matchCommands('Hallo /')).toEqual([]);
    expect(matchCommands('')).toEqual([]);
  });

  it('command names are English identifiers; the old German names are ordinary messages', () => {
    for (const old of ['/auswerten', '/woche', '/neu', '/notizen', '/stopp']) {
      expect(parseCommand(old), old).toBeNull();
      expect(matchCommands(old), old).toEqual([]);
    }
  });

  it('the composer hint names an English command in both languages', () => {
    expect(teacherMsg.de.commandHint).toContain('/review');
    expect(teacherMsg.en.commandHint).toContain('/review');
  });

  it('recognises a sent command, everything else is a message', () => {
    expect(parseCommand('/weekly')).toBe('weekly');
    expect(parseCommand('  /Stop ')).toBe('stop');
    expect(parseCommand('/we')).toBeNull();
    expect(parseCommand('/weekly and more')).toBeNull();
    expect(parseCommand('weekly')).toBeNull();
  });

  it('arrow keys wrap around', () => {
    expect(moveSelection(0, 3, 'ArrowDown')).toBe(1);
    expect(moveSelection(2, 3, 'ArrowDown')).toBe(0);
    expect(moveSelection(0, 3, 'ArrowUp')).toBe(2);
    expect(moveSelection(-1, 3, 'ArrowUp')).toBe(2);
    expect(moveSelection(0, 0, 'ArrowDown')).toBe(-1);
  });
});

describe('tool details', () => {
  it('reads a tool input as short lines', () => {
    expect(inputLines({ score_id: 'u2-c-lage', from_measure: 7, hands: ['L'] })).toEqual(['score id: u2-c-lage', 'from measure: 7', 'hands: ["L"]']);
    expect(inputLines(null)).toEqual([]);
    expect(inputLines('x')).toEqual(['x']);
  });
});

const q: ChatMessage = { id: 'u1', threadId: 't', role: 'user', kind: 'chat', content: 'Hallo', blocks: [], tools: [], createdAt: 'x' };
const a: ChatMessage = { id: 'a1', threadId: 't', role: 'assistant', kind: 'chat', content: 'Hi', blocks: [{ type: 'text', text: 'Hi' }], tools: [], createdAt: 'x' };
const ALL: RunEvent[] = [
  { seq: 1, runId: 'r1', type: 'run_started', userMessage: q },
  { seq: 2, runId: 'r1', type: 'block_start', index: 0, block: { type: 'text', text: '' } },
  { seq: 3, runId: 'r1', type: 'text_delta', index: 0, text: 'H' },
  { seq: 4, runId: 'r1', type: 'text_delta', index: 0, text: 'i' },
  { seq: 5, runId: 'r1', type: 'run_done', status: 'done', message: a },
];

/** A fake server: each connection gets the events after `after`, cut off by `script` (null = close early). */
function fakeEvents(script: ((after: number) => RunEvent[] | 'error' | '404')[]) {
  const calls: number[] = [];
  return {
    calls,
    events: async (_id: string, after: number, onEvent: (e: RunEvent) => void) => {
      calls.push(after);
      const step = script[Math.min(calls.length - 1, script.length - 1)]!(after);
      if (step === 'error') throw new ApiError(0, 'network', 'offline');
      if (step === '404') throw new ApiError(404, 'not_found', 'gone');
      for (const e of step) onEvent(e);
    },
  };
}

function follow(transport: ReturnType<typeof fakeEvents>, gapMs = 5) {
  let state: ChatState = registerRun(emptyChat(), 'r1', q);
  const waits: number[] = [];
  const ctl = new AbortController();
  const result = followRun({
    transport, runId: 'r1', signal: ctl.signal, gapMs,
    lastSeq: () => state.runs.r1!.lastSeq,
    finished: () => isTerminal(state.runs.r1!.status),
    onEvent: (e) => {
      state = applyRunEvent(state, e);
      return hasGap(state, 'r1');
    },
    sleep: async (ms) => void waits.push(ms),
  });
  return { result, state: () => state, waits, abort: () => ctl.abort() };
}

describe('followRun', () => {
  it('reconnects after a dropped connection from the last applied seq', async () => {
    const tr = fakeEvents([(after) => ALL.filter((e) => e.seq > after && e.seq <= 3), () => 'error', (after) => ALL.filter((e) => e.seq > after)]);
    const f = follow(tr);
    expect(await f.result).toBe('done');
    expect(tr.calls).toEqual([0, 3, 3]);
    expect(f.state().messages).toEqual([q, a]);
    // the error waited once, the clean close with progress did not
    expect(f.waits).toEqual([500]);
  });

  it('backs off while the server is unreachable and resets after progress', async () => {
    const tr = fakeEvents([() => 'error', () => 'error', () => 'error', (after) => ALL.filter((e) => e.seq > after)]);
    const f = follow(tr);
    expect(await f.result).toBe('done');
    expect(f.waits).toEqual([500, 1000, 2000]);
  });

  it('reopens the stream when a gap stays open', async () => {
    // the first connection skips seq 3 and then hangs until it is aborted
    let hang: (() => void) | null = null;
    const calls: number[] = [];
    const transport = {
      events: (_id: string, after: number, onEvent: (e: RunEvent) => void, signal: AbortSignal) => {
        calls.push(after);
        if (calls.length === 1) {
          for (const e of ALL.filter((e) => e.seq !== 3 && e.seq < 5)) onEvent(e);
          return new Promise<void>((resolve) => {
            hang = resolve;
            signal.addEventListener('abort', () => resolve());
          });
        }
        for (const e of ALL.filter((e) => e.seq > after)) onEvent(e);
        return Promise.resolve();
      },
    };
    let state: ChatState = registerRun(emptyChat(), 'r1', q);
    const res = await followRun({
      transport, runId: 'r1', signal: new AbortController().signal, gapMs: 10,
      lastSeq: () => state.runs.r1!.lastSeq,
      finished: () => isTerminal(state.runs.r1!.status),
      onEvent: (e) => ((state = applyRunEvent(state, e)), hasGap(state, 'r1')),
      sleep: async () => {},
    });
    expect(res).toBe('done');
    expect(hang).not.toBeNull();
    expect(calls).toEqual([0, 2]);
    expect(state.messages).toEqual([q, a]);
  });

  it('gives up on a run the server does not know', async () => {
    const f = follow(fakeEvents([() => '404']));
    expect(await f.result).toBe('gone');
  });

  it('stops when the page leaves', async () => {
    const tr = fakeEvents([() => 'error']);
    const f = follow(tr);
    f.abort();
    expect(await f.result).toBe('aborted');
  });
});

describe('legacy transport (server without threads)', () => {
  /** A fake POST /teacher/run: the test drives the stream by hand. */
  function fakeServer() {
    const runs: { kind: string; message?: string; emit: (e: TeacherStreamEvent) => void; end: () => void; fail: (e: unknown) => void; signal?: AbortSignal }[] = [];
    let n = 0;
    const run = (kind: string, message: string | undefined, onEvent: (e: TeacherStreamEvent) => void, signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        runs.push({ kind, message, emit: onEvent, end: resolve, fail: reject, signal });
        signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    const userMsg = (content: string) => ({ id: String(++n), role: 'user' as const, kind: 'chat' as const, content, tools: [], createdAt: 'x' });
    return { runs, run: run as never, userMsg };
  }
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('turns the old stream into run events with tool cards', async () => {
    const srv = fakeServer();
    const tr = createLegacyTransport({ run: srv.run, toolLabel: (n) => `Label ${n}`, list: async () => ({ messages: [] }) });
    const sent = tr.send('legacy', 'chat', 'Hallo');
    await tick();
    srv.runs[0]!.emit({ event: 'start', data: { userMessage: srv.userMsg('Hallo') as never } });
    const { runId, userMessage } = await sent;
    expect(userMessage).toMatchObject({ id: '1', content: 'Hallo', blocks: [] });
    const seen: RunEvent[] = [];
    const ctl = new AbortController();
    const done = tr.events(runId, 0, (e) => seen.push(e), ctl.signal);
    srv.runs[0]!.emit({ event: 'tool', data: { name: 'get_learner_profile' } });
    srv.runs[0]!.emit({ event: 'delta', data: { text: 'Hi' } });
    srv.runs[0]!.emit({ event: 'done', data: { message: { id: '2', role: 'assistant', kind: 'chat', content: 'Hi', tools: ['get_learner_profile'], createdAt: 'x' } as never } });
    srv.runs[0]!.end();
    await done;
    expect(seen.map((e) => [e.seq, e.type])).toEqual([[1, 'run_started'], [2, 'block_start'], [3, 'tool_end'], [4, 'block_start'], [5, 'text_delta'], [6, 'run_done']]);
    expect(seen[1]).toMatchObject({ block: { type: 'tool', name: 'get_learner_profile', label: 'Label get_learner_profile', status: 'running' } });
    // replay after a seq works like the real endpoint
    const replay: RunEvent[] = [];
    await tr.events(runId, 4, (e) => replay.push(e), new AbortController().signal);
    expect(replay.map((e) => e.seq)).toEqual([5, 6]);
    let state = registerRun(emptyChat(), runId, userMessage);
    for (const e of seen) state = applyRunEvent(state, e);
    // the stored answer keeps the blocks that streamed in (the old endpoint stores text only)
    expect(state.messages[1]).toMatchObject({ id: '2', blocks: [{ type: 'tool', name: 'get_learner_profile', status: 'ok' }, { type: 'text', text: 'Hi' }] });
  });

  it('queues a message sent while a run is going and starts it afterwards', async () => {
    const srv = fakeServer();
    const tr = createLegacyTransport({ run: srv.run, list: async () => ({ messages: [] }) });
    const first = tr.send('legacy', 'chat', 'Eins');
    await tick();
    srv.runs[0]!.emit({ event: 'start', data: { userMessage: srv.userMsg('Eins') as never } });
    await first;
    const second = await tr.send('legacy', 'chat', 'Zwei');
    expect(second.userMessage).toMatchObject({ queued: true, content: 'Zwei' });
    expect(srv.runs).toHaveLength(1);
    const seen: RunEvent[] = [];
    const following = tr.events(second.runId, 0, (e) => seen.push(e), new AbortController().signal);
    srv.runs[0]!.emit({ event: 'done', data: { message: { id: '9', role: 'assistant', kind: 'chat', content: 'x', tools: [], createdAt: 'x' } as never } });
    srv.runs[0]!.end();
    await tick();
    await tick();
    expect(srv.runs).toHaveLength(2);
    expect(srv.runs[1]!.message).toBe('Zwei');
    srv.runs[1]!.emit({ event: 'start', data: { userMessage: srv.userMsg('Zwei') as never } });
    srv.runs[1]!.emit({ event: 'error', data: { code: 'teacher_unavailable', message: 'weg' } });
    srv.runs[1]!.end();
    await following;
    expect(seen.map((e) => e.type)).toEqual(['run_queued', 'run_started', 'run_done']);
    expect(seen[2]).toMatchObject({ status: 'error', error: { code: 'teacher_unavailable' } });
  });

  it('stop aborts the running request, or drops a waiting one', async () => {
    const srv = fakeServer();
    const tr = createLegacyTransport({ run: srv.run, list: async () => ({ messages: [] }) });
    const first = tr.send('legacy', 'chat', 'Eins');
    await tick();
    srv.runs[0]!.emit({ event: 'start', data: { userMessage: srv.userMsg('Eins') as never } });
    const r1 = await first;
    const r2 = await tr.send('legacy', 'chat', 'Zwei');
    const e2: RunEvent[] = [];
    void tr.events(r2.runId, 0, (e) => e2.push(e), new AbortController().signal);
    await tr.stop(r2.runId);
    expect(e2.at(-1)).toMatchObject({ type: 'run_done', status: 'stopped' });
    const e1: RunEvent[] = [];
    const following = tr.events(r1.runId, 0, (e) => e1.push(e), new AbortController().signal);
    await tr.stop(r1.runId);
    await following;
    expect(e1.at(-1)).toMatchObject({ type: 'run_done', status: 'stopped' });
    // the waiting one never reached the server
    await tick();
    expect(srv.runs).toHaveLength(1);
  });

  it('a request the server refuses fails the send (nothing was stored)', async () => {
    const srv = fakeServer();
    const tr = createLegacyTransport({ run: srv.run, list: async () => ({ messages: [] }) });
    const sent = tr.send('legacy', 'evaluation');
    await tick();
    srv.runs[0]!.fail(new ApiError(503, 'teacher_unavailable', 'nicht erreichbar'));
    await expect(sent).rejects.toMatchObject({ status: 503 });
  });
});
