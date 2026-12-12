// Client plumbing of the teacher chat: SSE parsing, slash commands, following a run across dropped connections.


import { describe, expect, it } from 'vitest';
import { ApiError } from '../../src/web/api';
import type { ChatMessage, RunEvent } from '../../src/shared/teacherChat';
import { applyRunEvent, emptyChat, hasGap, isTerminal, registerRun, type ChatState } from '../../src/web/teacher/chatState';
import { matchCommands, moveSelection, parseCommand } from '../../src/web/teacher/commands';
import { followRun } from '../../src/web/teacher/follow';
import { toolInputLines, toolInputMsg } from '../../src/web/teacher/toolInput';
import { translator } from '../../src/shared/i18n/core';
import { createSseParser, type SseMessage } from '../../src/web/teacher/sse';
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
    const de = translator(toolInputMsg, 'de');
    const en = translator(toolInputMsg, 'en');
    // no English keys: localized labels, a bar range as one line, words for hands and modes, percent
    expect(toolInputLines({ score_id: 'u2-c-lage', from_bar: 7, to_bar: 8, hand: 'left', tempo_percent: 60, mode: 'play' }, de))
      .toEqual(['Stück: u2-c-lage', 'Takte: 7–8', 'Hand: links', 'Tempo: 60 %', 'Modus: Spielmodus']);
    expect(toolInputLines({ from_bar: 7, to_bar: 8, hand: 'left', tempo_percent: 60 }, en)).toEqual(['Bars: 7–8', 'Hand: left', 'Tempo: 60%']);
    expect(toolInputLines({ from_measure: 3, to_measure: 3 }, de)).toEqual(['Takt: 3']);
    expect(toolInputLines({ notes: ["c'", "d'"], fingers: [1, 2], days: 7 }, de)).toEqual(["Töne: c', d'", 'Finger: 1, 2', 'Tage: 7']);
    // an unknown key still reads like words; nested values stay compact
    expect(toolInputLines({ weak_groups: ['a'], extra: { x: 1 } }, de)).toEqual(['Weak groups: a', 'Extra: {"x":1}']);
    expect(toolInputLines({ target: 'piece', optional: null, empty: '' }, de)).toEqual(['Ziel: Stück']);
    expect(toolInputLines(null, de)).toEqual([]);
    expect(toolInputLines('x', de)).toEqual(['x']);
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
