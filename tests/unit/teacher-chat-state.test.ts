// The chat state of the teacher page is folded from stored messages and run events. Streams reconnect and
// replay (after=seq), so the reducer must be idempotent and order-tolerant.

import { describe, expect, it } from 'vitest';
import { applyBlockEvent } from '../../src/shared/chatBlocks';
import type { ChatBlock, ChatMessage, RunEvent } from '../../src/shared/teacherChat';
import {
  applyRunEvent, applyRunEvents, emptyChat, failedRun, hasGap, loadMessages, normalizeMessage, openRuns, registerRun, retryRequest, runningRun, runOf, watchRun,
  type ChatState,
} from '../../src/web/teacher/chatState';

const T = 'th1';
const user = (id: string, content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id, threadId: T, role: 'user', kind: 'chat', content, blocks: [], tools: [], createdAt: '2026-12-11T10:00:00Z', ...extra });
const answer = (id: string, blocks: ChatBlock[], extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id, threadId: T, role: 'assistant', kind: 'chat', blocks, tools: blocks.flatMap((b) => (b.type === 'tool' ? [b.name] : [])),
  content: blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n\n'), createdAt: '2026-12-11T10:00:05Z', ...extra,
});
const tool = (status: 'running' | 'ok' | 'error' = 'running', summary?: string): ChatBlock => ({
  type: 'tool', toolUseId: 'tu1', name: 'get_recent_attempts', label: 'Schaut sich deine letzten Versuche an', input: { limit: 10 }, status, ...(summary ? { summary } : {}),
});
const kb: ChatBlock = { type: 'widget', widget: { type: 'keyboard', notes: [60, 62, 64, 65, 67], fingers: [1, 2, 3, 4, 5], hand: 'right', caption: 'C-Lage' } };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A full run: queued? → started → thinking → tool → text → widget → done. */
function runEvents(runId: string, q: ChatMessage, final: ChatMessage, opts: { queued?: boolean } = {}): RunEvent[] {
  const e: DistributiveOmit<RunEvent, 'seq'>[] = [];
  if (opts.queued) e.push({ runId, type: 'run_queued', userMessage: { ...q, queued: true } });
  e.push(
    { runId, type: 'run_started', userMessage: q },
    { runId, type: 'block_start', index: 0, block: { type: 'thinking', text: '' } },
    { runId, type: 'thinking_delta', index: 0, text: 'Erst die Daten.' },
    { runId, type: 'block_start', index: 1, block: tool() },
    { runId, type: 'tool_end', index: 1, status: 'ok', summary: '12 Versuche gefunden' },
    { runId, type: 'block_start', index: 2, block: { type: 'text', text: '' } },
    { runId, type: 'text_delta', index: 2, text: 'Daumen ' },
    { runId, type: 'text_delta', index: 2, text: 'auf das c.' },
    { runId, type: 'block_start', index: 3, block: kb },
    { runId, type: 'run_done', status: 'done', message: final },
  );
  return e.map((x, i) => ({ ...x, seq: i + 1 }) as RunEvent);
}

const q1 = user('u1', 'Wie lege ich die Hand in die C-Lage?');
const a1 = answer('a1', [{ type: 'thinking', text: 'Erst die Daten.' }, tool('ok', '12 Versuche gefunden'), { type: 'text', text: 'Daumen auf das c.' }, kb]);

describe('applyRunEvent', () => {
  it('builds the answer block by block while it streams', () => {
    const ev = runEvents('r1', q1, a1);
    let s = registerRun(emptyChat(), 'r1', q1, { kind: 'chat', message: q1.content });
    s = applyRunEvents(s, ev.slice(0, 4));
    expect(s.runs.r1!.status).toBe('running');
    expect(s.runs.r1!.draft).toEqual([{ type: 'thinking', text: 'Erst die Daten.' }, tool('running')]);
    s = applyRunEvent(s, ev[4]!);
    expect(s.runs.r1!.draft[1]).toEqual(tool('ok', '12 Versuche gefunden'));
    s = applyRunEvents(s, ev.slice(5, 8));
    expect(s.runs.r1!.draft[2]).toEqual({ type: 'text', text: 'Daumen auf das c.' });
    expect(runningRun(s)?.id).toBe('r1');
    expect(s.messages.map((m) => m.id)).toEqual(['u1']);
  });

  it('replaces the draft with the stored answer when the run is done', () => {
    const s = applyRunEvents(registerRun(emptyChat(), 'r1', q1), runEvents('r1', q1, a1));
    expect(s.messages).toEqual([q1, a1]);
    expect(s.runs.r1).toMatchObject({ status: 'done', draft: [], lastSeq: 10 });
    expect(runningRun(s)).toBeNull();
    expect(openRuns(s)).toEqual([]);
  });

  it('drops duplicates: a reconnect that replays from an older seq changes nothing', () => {
    const ev = runEvents('r1', q1, a1);
    const once = applyRunEvents(registerRun(emptyChat(), 'r1', q1), ev.slice(0, 8));
    const twice = applyRunEvents(once, ev.slice(0, 8));
    expect(twice).toBe(once);
    // resumed with after=8: the rest
    const done = applyRunEvents(twice, ev.slice(8));
    expect(done.messages).toEqual([q1, a1]);
    // and the whole stream once more after the end: nothing
    expect(applyRunEvents(done, ev)).toBe(done);
  });

  it('holds events after a gap until the missing ones arrive', () => {
    const ev = runEvents('r1', q1, a1);
    let s = applyRunEvents(registerRun(emptyChat(), 'r1', q1), ev.slice(0, 6));
    // 8 arrives before 7
    s = applyRunEvent(s, ev[7]!);
    expect(hasGap(s, 'r1')).toBe(true);
    expect(s.runs.r1!.lastSeq).toBe(6);
    expect(s.runs.r1!.draft[2]).toEqual({ type: 'text', text: '' });
    // the same early event twice is kept once
    s = applyRunEvent(s, ev[7]!);
    expect(s.runs.r1!.pending).toHaveLength(1);
    s = applyRunEvent(s, ev[6]!);
    expect(hasGap(s, 'r1')).toBe(false);
    expect(s.runs.r1!.lastSeq).toBe(8);
    expect(s.runs.r1!.draft[2]).toEqual({ type: 'text', text: 'Daumen auf das c.' });
  });

  it('a final run_done wins even across a gap: it carries the stored answer', () => {
    const ev = runEvents('r1', q1, a1);
    let s = applyRunEvents(registerRun(emptyChat(), 'r1', q1), ev.slice(0, 3));
    s = applyRunEvent(s, ev[5]!);
    s = applyRunEvent(s, ev[9]!);
    expect(s.runs.r1!.status).toBe('done');
    expect(s.runs.r1!.pending).toEqual([]);
    expect(s.messages).toEqual([q1, a1]);
    // stragglers of the old connection are ignored
    expect(applyRunEvents(s, ev.slice(3, 9))).toBe(s);
  });

  it('reattaches after a reload: stored messages, then the full replay of the active run', () => {
    // the page loads the thread (question stored, answer not yet), then follows thread.activeRunId with after=0
    let s = loadMessages(emptyChat(), [user('u0', 'Hallo'), answer('a0', [{ type: 'text', text: 'Hallo!' }]), q1]);
    s = watchRun(s, 'r1');
    expect(runningRun(s)?.userMessageId).toBeNull();
    s = applyRunEvents(s, runEvents('r1', q1, a1).slice(0, 8));
    expect(s.messages.map((m) => m.id)).toEqual(['u0', 'a0', 'u1']);
    expect(runOf(s, 'u1')?.draft[2]).toEqual({ type: 'text', text: 'Daumen auf das c.' });
    s = applyRunEvent(s, runEvents('r1', q1, a1)[9]!);
    expect(s.messages.map((m) => m.id)).toEqual(['u0', 'a0', 'u1', 'a1']);
  });

  it('stored messages loaded late do not duplicate what the stream already added', () => {
    let s = applyRunEvents(registerRun(emptyChat(), 'r1', q1), runEvents('r1', q1, a1));
    s = loadMessages(s, [q1, a1]);
    expect(s.messages.map((m) => m.id)).toEqual(['u1', 'a1']);
  });

  it('queues a second question and answers it in order, each answer below its question', () => {
    const q2 = user('u2', 'Und die linke Hand?', { queued: true });
    const a2 = answer('a2', [{ type: 'text', text: 'Kleiner Finger auf das c.' }]);
    let s = registerRun(emptyChat(), 'r1', q1);
    s = applyRunEvents(s, runEvents('r1', q1, a1).slice(0, 4));
    // typed while the first one is running: the server queues it
    s = registerRun(s, 'r2', q2, { kind: 'chat', message: q2.content });
    const ev2 = runEvents('r2', { ...q2, queued: undefined }, a2, { queued: true });
    s = applyRunEvent(s, ev2[0]!);
    expect(s.runs.r2!.status).toBe('queued');
    expect(s.messages.find((m) => m.id === 'u2')?.queued).toBe(true);
    expect(openRuns(s).map((r) => r.id)).toEqual(['r1', 'r2']);
    // the first finishes: its answer goes between the two questions
    s = applyRunEvents(s, runEvents('r1', q1, a1).slice(4));
    expect(s.messages.map((m) => m.id)).toEqual(['u1', 'a1', 'u2']);
    // then the second starts: no longer waiting
    s = applyRunEvent(s, ev2[1]!);
    expect(s.runs.r2!.status).toBe('running');
    expect(s.messages.find((m) => m.id === 'u2')?.queued).toBeUndefined();
    s = applyRunEvents(s, ev2.slice(2));
    expect(s.messages.map((m) => m.id)).toEqual(['u1', 'a1', 'u2', 'a2']);
  });

  it('a queued question with a stand-in id takes the real message in place when it starts', () => {
    const local = user('local-1', 'Und die linke Hand?', { queued: true });
    let s = loadMessages(emptyChat(), [q1, a1]);
    s = registerRun(s, 'r2', local);
    s = applyRunEvent(s, { seq: 1, runId: 'r2', type: 'run_queued', userMessage: local });
    s = applyRunEvent(s, { seq: 2, runId: 'r2', type: 'run_started', userMessage: user('u2', 'Und die linke Hand?') });
    expect(s.messages.map((m) => m.id)).toEqual(['u1', 'a1', 'u2']);
    expect(s.runs.r2!.userMessageId).toBe('u2');
  });

  it('stop: keeps what was written, unfinished tools are marked as not finished', () => {
    let s = registerRun(emptyChat(), 'r1', q1);
    s = applyRunEvents(s, runEvents('r1', q1, a1).slice(0, 4));
    s = applyRunEvent(s, { seq: 5, runId: 'r1', type: 'run_done', status: 'stopped', message: null });
    expect(s.runs.r1!.status).toBe('stopped');
    const partial = s.messages[1]!;
    expect(partial).toMatchObject({ id: 'partial:r1', role: 'assistant', tools: ['get_recent_attempts'] });
    expect(partial.blocks[1]).toMatchObject({ type: 'tool', status: 'error' });
    expect(openRuns(s)).toEqual([]);
  });

  it('stop with the stored partial answer from the server', () => {
    const stored = answer('a1', [{ type: 'text', text: 'Daumen' }]);
    let s = applyRunEvents(registerRun(emptyChat(), 'r1', q1), runEvents('r1', q1, a1).slice(0, 7));
    s = applyRunEvent(s, { seq: 8, runId: 'r1', type: 'run_done', status: 'stopped', message: stored });
    expect(s.messages).toEqual([q1, stored]);
  });

  it('a queued question that is stopped before it ran is no longer shown as waiting', () => {
    const q2 = user('u2', 'Noch was', { queued: true });
    let s = registerRun(emptyChat(), 'r2', q2);
    s = applyRunEvent(s, { seq: 1, runId: 'r2', type: 'run_queued', userMessage: q2 });
    s = applyRunEvent(s, { seq: 2, runId: 'r2', type: 'run_done', status: 'stopped', message: null });
    expect(s.messages.map((m) => [m.id, m.queued])).toEqual([['u2', undefined]]);
    expect(s.runs.r2!.status).toBe('stopped');
  });

  it('errors: the failed run offers to try the same request again', () => {
    let s = registerRun(emptyChat(), 'r1', user('u1', 'Stunde auswerten', { kind: 'evaluation' }), { kind: 'evaluation' });
    s = applyRunEvent(s, { seq: 1, runId: 'r1', type: 'run_started', userMessage: user('u1', 'Stunde auswerten', { kind: 'evaluation' }) });
    s = applyRunEvent(s, { seq: 2, runId: 'r1', type: 'run_done', status: 'error', message: null, error: { code: 'teacher_unavailable', message: 'Der Lehrer ist gerade nicht erreichbar.' } });
    const f = failedRun(s);
    expect(f).toMatchObject({ id: 'r1', status: 'error', error: { code: 'teacher_unavailable' } });
    expect(retryRequest(s, f!)).toEqual({ kind: 'evaluation' });
    // without the original request (picked up after a reload) it is read from the question
    const reloaded: ChatState = { ...s, runs: { r1: { ...s.runs.r1!, request: undefined } } };
    expect(retryRequest(reloaded, reloaded.runs.r1!)).toEqual({ kind: 'evaluation' });
    const chat: ChatState = { messages: [q1], runs: { r9: { ...s.runs.r1!, id: 'r9', userMessageId: 'u1', request: undefined } } };
    expect(retryRequest(chat, chat.runs.r9!)).toEqual({ kind: 'chat', message: q1.content });
    // a newer run that worked hides the old error
    s = applyRunEvents(registerRun(s, 'r2', user('u3', 'x')), runEvents('r2', user('u3', 'x'), answer('a3', [])));
    expect(failedRun(s)).toBeNull();
  });

  it('a finished run takes no more events', () => {
    const s = applyRunEvents(registerRun(emptyChat(), 'r1', q1), runEvents('r1', q1, a1));
    expect(applyRunEvent(s, { seq: 11, runId: 'r1', type: 'text_delta', index: 2, text: 'spät' })).toBe(s);
  });

  it('text for a block it never saw is ignored, like the server ignores it (shared reducer)', () => {
    let s = registerRun(emptyChat(), 'r1', q1);
    s = applyRunEvent(s, { seq: 1, runId: 'r1', type: 'run_started', userMessage: q1 });
    s = applyRunEvent(s, { seq: 2, runId: 'r1', type: 'text_delta', index: 0, text: 'Hallo' });
    expect(s.runs.r1!.draft).toEqual([]);
    expect(s.runs.r1!.lastSeq).toBe(2);
  });

  it('the draft is exactly what the server stores: the same block reducer (shared/chatBlocks)', () => {
    const ev = runEvents('r1', q1, a1).slice(0, 9);
    const s = applyRunEvents(registerRun(emptyChat(), 'r1', q1), ev);
    const server: ChatBlock[] = [];
    for (const e of ev) if (e.type !== 'run_started') applyBlockEvent(server, e as never);
    expect(s.runs.r1!.draft).toEqual(server);
    expect(s.runs.r1!.draft).toEqual(a1.blocks);
  });

  it('earlier states are not changed by later events (React compares by reference)', () => {
    const ev = runEvents('r1', q1, a1);
    const before = applyRunEvents(registerRun(emptyChat(), 'r1', q1), ev.slice(0, 7));
    const snapshot = structuredClone(before.runs.r1!.draft);
    applyRunEvents(before, ev.slice(7, 9));
    expect(before.runs.r1!.draft).toEqual(snapshot);
  });
});

describe('normalizeMessage', () => {
  it('gives messages from before the threads one text block', () => {
    expect(normalizeMessage({ id: '7', role: 'assistant', kind: 'chat', content: 'Alt', tools: ['get_profile'], createdAt: 'x' }, 'legacy')).toEqual({
      id: '7', threadId: 'legacy', role: 'assistant', kind: 'chat', content: 'Alt', blocks: [{ type: 'text', text: 'Alt' }], tools: ['get_profile'], createdAt: 'x',
    });
    expect(normalizeMessage({ id: '8', role: 'user', content: 'Frage' }).blocks).toEqual([]);
    expect(normalizeMessage(a1)).toEqual(a1);
  });
});
