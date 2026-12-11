// The teacher chat harness without a database: SDK messages → blocks and events, the shared block reducer, tool
// labels and summaries, automatic thread titles.

import { describe, expect, it } from 'vitest';
import { applyBlockEvent, blocksText, type BlockEvent } from '../../src/shared/chatBlocks';
import type { ChatBlock } from '../../src/shared/teacherChat';
import { sdkPrompt, toolDescriber } from '../../src/server/teacher/agent';
import { cleanName, imageSize, sniffImage } from '../../src/server/teacher/attachments';
import { chatModels } from '../../src/server/teacher/models';
import { BlockWriter } from '../../src/server/teacher/blocks';
import { parseToolResult, plainToolName, SdkEventMapper } from '../../src/server/teacher/sdkEvents';
import { autoTitle } from '../../src/server/teacher/threads';
import { TEACHER_TOOLS } from '../../src/server/teacher/tools';
import { SDK_CHAT_RUN, SDK_CHAT_SESSION_ID } from './fixtures/sdk-chat-run';

function mapRun(lang: 'de' | 'en' = 'de') {
  const events: BlockEvent[] = [];
  const writer = new BlockWriter((e) => events.push(e));
  const mapper = new SdkEventMapper(writer, toolDescriber(lang));
  for (const m of SDK_CHAT_RUN) mapper.handle(m);
  return { events, writer, mapper };
}

describe('SDK messages → run events', () => {
  it('streams thinking and text, turns tool calls into labelled cards with a summary, ignores subagents', () => {
    const { events, writer, mapper } = mapRun('de');
    expect(events).toEqual([
      { type: 'block_start', index: 0, block: { type: 'thinking', text: '' } },
      { type: 'thinking_delta', index: 0, text: 'The learner asks about today. ' },
      { type: 'thinking_delta', index: 0, text: 'I should look at the attempts.' },
      { type: 'block_start', index: 1, block: { type: 'text', text: 'Ich schaue ' } },
      { type: 'text_delta', index: 1, text: 'kurz nach.' },
      { type: 'block_start', index: 2, block: { type: 'tool', toolUseId: 'toolu_01', name: 'get_recent_attempts', label: 'Schaut sich deine letzten Versuche an', input: { days: 7 }, status: 'running' } },
      { type: 'tool_end', index: 2, status: 'ok', summary: '3 Versuche gefunden' },
      { type: 'block_start', index: 3, block: { type: 'tool', toolUseId: 'toolu_02', name: 'get_learner_profile', label: 'Liest dein Lernprofil', input: {}, status: 'running' } },
      { type: 'tool_end', index: 3, status: 'error', summary: 'Hat nicht geklappt' },
      { type: 'block_start', index: 4, block: { type: 'text', text: 'Spiel heute Takt 3 langsam.' } },
    ]);
    expect(writer.blocks.map((b) => b.type)).toEqual(['thinking', 'text', 'tool', 'tool', 'text']);
    expect(writer.blocks[0]).toEqual({ type: 'thinking', text: 'The learner asks about today. I should look at the attempts.' });
    expect(writer.blocks[2]).toMatchObject({ status: 'ok', summary: '3 Versuche gefunden' });
    expect(writer.plainText()).toBe('Ich schaue kurz nach.\n\nSpiel heute Takt 3 langsam.');
    expect(JSON.stringify(writer.blocks)).not.toContain('subagent');
    expect(mapper.tools).toEqual(['get_recent_attempts', 'get_learner_profile']);
    expect(mapper.sessionId).toBe(SDK_CHAT_SESSION_ID);
  });

  it('labels the cards in the learner\'s language', () => {
    const { writer } = mapRun('en');
    expect(writer.blocks[2]).toMatchObject({ label: 'Looking at your recent attempts', summary: '3 attempts found' });
    expect(writer.blocks[3]).toMatchObject({ label: 'Reading your learner profile', summary: 'Did not work' });
  });

  it('the client reducer rebuilds the same blocks from the events', () => {
    const { events, writer } = mapRun();
    const rebuilt: ChatBlock[] = [];
    for (const e of events) applyBlockEvent(rebuilt, e);
    expect(rebuilt).toEqual(writer.blocks);
    expect(blocksText(rebuilt)).toBe(writer.plainText());
  });

  it('does not duplicate content when the complete message follows the stream, nor a tool card seen twice', () => {
    const writer = new BlockWriter();
    const mapper = new SdkEventMapper(writer, toolDescriber('de'));
    const tool = { type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 't1', name: 'mcp__tastentier__get_profile', input: {} }] }, parent_tool_use_id: null };
    mapper.handle({ type: 'stream_event', event: { type: 'message_start', message: { id: 'm1' } }, parent_tool_use_id: null });
    mapper.handle({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hallo' } }, parent_tool_use_id: null });
    mapper.handle({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Hallo' }] }, parent_tool_use_id: null });
    mapper.handle(tool);
    mapper.handle(tool);
    // a tool result for an unknown call is ignored
    mapper.handle({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'nope', content: '{}' }] }, parent_tool_use_id: null });
    expect(writer.blocks.map((b) => b.type)).toEqual(['text', 'tool']);
    expect(writer.blocks[1]).toMatchObject({ name: 'get_profile', status: 'running' });
  });

  it('strips the MCP prefix and reads tool results', () => {
    expect(plainToolName('mcp__tastentier__get_profile')).toBe('get_profile');
    expect(plainToolName('mcp__tastentier__show_keyboard')).toBe('show_keyboard');
    expect(plainToolName('get_profile')).toBe('get_profile');
    expect(parseToolResult('{"a":1}')).toEqual({ a: 1 });
    expect(parseToolResult([{ type: 'text', text: '{"a":' }, { type: 'text', text: '2}' }])).toEqual({ a: 2 });
    expect(parseToolResult('not json')).toBe('not json');
  });
});

describe('block writer', () => {
  it('continues text, closes open tool cards and places widgets in order', () => {
    const events: BlockEvent[] = [];
    const w = new BlockWriter((e) => events.push(e));
    w.delta('Gut ');
    w.delta('gemacht.');
    const t = w.tool('x', 'get_profile', 'Liest', {});
    w.widget({ type: 'keyboard', notes: [60, 64, 67] });
    w.delta('Weiter.');
    w.failOpenTools('abgebrochen');
    w.endTool(t, 'ok'); // already closed: no event
    expect(w.blocks).toEqual([
      { type: 'text', text: 'Gut gemacht.' },
      { type: 'tool', toolUseId: 'x', name: 'get_profile', label: 'Liest', input: {}, status: 'error', summary: 'abgebrochen' },
      { type: 'widget', widget: { type: 'keyboard', notes: [60, 64, 67] } },
      { type: 'text', text: 'Weiter.' },
    ]);
    expect(events.filter((e) => e.type === 'tool_end')).toHaveLength(1);
    expect(w.plainText()).toBe('Gut gemacht.\n\nWeiter.');
    expect(new BlockWriter().hasContent()).toBe(false);
  });
});

describe('tool cards', () => {
  it('every tool has a label in both languages and a summary that never throws', () => {
    for (const t of TEACHER_TOOLS) {
      expect(t.label?.de, t.name).toBeTruthy();
      expect(t.label?.en, t.name).toBeTruthy();
      expect(t.label!.de).not.toBe(t.label!.en);
      expect(t.summarize, t.name).toBeTypeOf('function');
      for (const garbage of [null, 'text', {}, [], { attempts_total: 'x' }]) {
        for (const lang of ['de', 'en'] as const) expect(typeof t.summarize!(garbage, lang), t.name).toBe('string');
      }
    }
  });

  it('summarises typical results', () => {
    const d = toolDescriber('de');
    const e = toolDescriber('en');
    expect(d.summary('get_recent_attempts', { attempts_total: 1 })).toBe('1 Versuch gefunden');
    expect(d.summary('get_recent_attempts', { attempts_total: 0 })).toBe('Keine Versuche in diesem Zeitraum');
    expect(d.summary('get_learner_profile', { profile: { problem_spots: [{}, {}] } })).toBe('2 Problemstellen gefunden');
    expect(e.summary('get_profile', { notes: [{}] })).toBe('Profile read · 1 note');
    expect(d.summary('set_focus', { saved: true, valid_until: '2026-12-18' })).toBe('Vorgabe gesetzt, gilt bis 18. Dezember');
    expect(e.summary('set_focus', { saved: true, valid_until: '2026-12-18' })).toBe('Directive set, valid until 18 December');
    expect(d.summary('assign_exercise', { title: 'Daumen-Übung' })).toBe('Übung „Daumen-Übung“ angelegt');
    expect(e.summary('give_feedback', { tips: 2 })).toBe('Feedback with 2 tips written');
    // a tool another part of the app adds without label: a neutral card
    expect(d.label('show_something_new')).toBe('Arbeitet …');
    expect(d.summary('show_something_new', {})).toBeUndefined();
  });
});

describe('thread titles', () => {
  it('takes the start of the first message, cut at a word', () => {
    expect(autoTitle('  Wie halte ich   die Hand? ')).toBe('Wie halte ich die Hand?');
    const long = 'Ich habe eine Frage zu Takt sieben und acht in der linken Hand, die Stelle klappt einfach nicht';
    const t = autoTitle(long);
    expect(t.length).toBeLessThanOrEqual(62);
    expect(t.endsWith(' …')).toBe(true);
    expect(long.startsWith(t.slice(0, -2))).toBe(true);
  });
});

describe('images for the teacher', () => {
  it('knows the type by the magic bytes and reads the size', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0, 0, 0, 0]);
    expect(sniffImage(jpeg)).toBe('image/jpeg');
    expect(imageSize(jpeg, 'image/jpeg')).toEqual({ width: 640, height: 480 });
    const webp = Buffer.alloc(30);
    webp.write('RIFF', 0, 'latin1');
    webp.write('WEBP', 8, 'latin1');
    webp.write('VP8X', 12, 'latin1');
    webp.writeUIntLE(99, 24, 3);
    webp.writeUIntLE(49, 27, 3);
    expect(sniffImage(webp)).toBe('image/webp');
    expect(imageSize(webp, 'image/webp')).toEqual({ width: 100, height: 50 });
    expect(sniffImage(Buffer.from('<svg/>'))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
    expect(imageSize(Buffer.from([0xff, 0xd8, 0xff]), 'image/jpeg')).toBeNull();
    expect(cleanName('../../etc/pass"wd.png', 'image/png')).toBe('pass' + 'wd.png');
    expect(cleanName('', 'image/jpeg')).toBe('image.jpg');
  });

  it('sends images in front of the text as one streamed user message', async () => {
    expect(sdkPrompt('Hallo', undefined)).toBe('Hallo');
    const prompt = sdkPrompt('Was siehst du?', [{ mime: 'image/png', name: 'a.png', data: Buffer.from('xyz') }]);
    expect(typeof prompt).not.toBe('string');
    const messages = [];
    for await (const m of prompt as AsyncIterable<unknown>) messages.push(m);
    expect(messages).toEqual([{
      type: 'user', parent_tool_use_id: null,
      message: { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from('xyz').toString('base64') } }, { type: 'text', text: 'Was siehst du?' }] },
    }]);
  });
});

describe('chat models', () => {
  it('lists the allowed models with the default always included', () => {
    const r = chatModels({ teacherModel: 'claude-sonnet-5-5' });
    expect(r.models.map((m) => m.label)).toEqual(['Sonnet 5.5', 'Opus 5.5', 'Haiku 5.5', 'Fable 5.2']);
    expect(r.default).toBe('claude-sonnet-5-5');
    const custom = chatModels({ teacherModel: 'claude-sonnet-5-5', teacherChatModels: ['claude-opus-5-5', 'claude-nova-6-1'] });
    expect(custom.models.map((m) => [m.id, m.label])).toEqual([['claude-opus-5-5', 'Opus 5.5'], ['claude-nova-6-1', 'Nova 6.1'], ['claude-sonnet-5-5', 'Sonnet 5.5']]);
  });
});
