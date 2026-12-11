// One chat message, rendered from its blocks: text (markdown), the teacher's thoughts (collapsed), a card per
// tool call and widgets. The answer being written uses the same rendering with `streaming`.

import { Fragment } from 'react';
import type { ChatBlock, ChatMessage } from '../../shared/teacherChat';
import { SafeMarkdown } from '../components/bits';
import type { Translate } from '../../shared/i18n/core';
import type { teacherMsg } from '../pages/Teacher.i18n';
import { MessageImages } from './Attachments';
import { ChatWidgetView } from './widgets';

type T = Translate<typeof teacherMsg.de>;

/** Readable lines for a tool's input: "key: value" for flat objects, JSON otherwise. */
export function inputLines(input: unknown): string[] {
  if (input === null || input === undefined) return [];
  if (typeof input !== 'object') return [String(input)];
  const entries = Object.entries(input as Record<string, unknown>);
  return entries.map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)}`);
}

function ToolCard({ block, t }: { block: Extract<ChatBlock, { type: 'tool' }>; t: T }) {
  const lines = inputLines(block.input);
  const state = t(block.status === 'running' ? 'toolStateRunning' : block.status === 'ok' ? 'toolStateOk' : 'toolStateError');
  const head = (
    <>
      <span className={`tool-icon ${block.status}`} aria-hidden="true">{block.status === 'running' ? <i className="tool-spinner" /> : block.status === 'ok' ? '✓' : '✗'}</span>
      <span className="tool-text">
        <span className="tool-label">{block.label || block.name}</span>
        {block.summary && <span className="tool-summary">{block.summary}</span>}
        <span className="visually-hidden">({state})</span>
      </span>
    </>
  );
  return (
    <div className="tool-card" data-testid="tool-card" data-tool={block.name} data-status={block.status}>
      {lines.length ? (
        <details>
          <summary>{head}</summary>
          <ul className="tool-input" aria-label={t('toolDetails')}>
            {lines.map((l, i) => <li key={i}>{l}</li>)}
          </ul>
        </details>
      ) : (
        <div className="tool-head">{head}</div>
      )}
    </div>
  );
}

function Thinking({ text, live, t }: { text: string; live: boolean; t: T }) {
  return (
    <details className="thinking" data-testid="thinking">
      <summary>{live ? t('thinkingNow') : t('thoughts')}</summary>
      <div className="thinking-text">{text}</div>
    </details>
  );
}

export function Blocks({ blocks, t, streaming = false }: { blocks: ChatBlock[]; t: T; streaming?: boolean }) {
  const list = blocks.map((b, i) => [b, i] as const).filter(([b]) => !!b);
  const last = list.length ? list[list.length - 1]![1] : -1;
  return (
    <>
      {list.map(([b, i]) => (
        <Fragment key={i}>
          {b.type === 'text' ? (
            b.text ? <SafeMarkdown text={b.text} /> : null
          ) : b.type === 'thinking' ? (
            <Thinking text={b.text} live={streaming && i === last} t={t} />
          ) : b.type === 'tool' ? (
            <ToolCard block={b} t={t} />
          ) : (
            <div className="msg-widget" data-testid="chat-widget" data-type={b.widget.type}>
              <ChatWidgetView widget={b.widget} />
            </div>
          )}
        </Fragment>
      ))}
    </>
  );
}

export function MessageView({ m, t, children, modelName }: { m: ChatMessage; t: T; children?: React.ReactNode; modelName?: (id: string) => string }) {
  if (m.role === 'user')
    return (
      <div className={`msg user${m.queued ? ' queued' : ''}`} data-id={m.id} data-role="user" data-kind={m.kind} data-queued={m.queued ? 'true' : undefined}>
        {m.attachments?.length ? <MessageImages attachments={m.attachments} t={t} /> : null}
        {m.content && <p>{m.content}</p>}
        {children}
      </div>
    );
  return (
    <div className="msg assistant" data-id={m.id} data-role="assistant" data-kind={m.kind} data-tools={m.tools.join(',')}>
      <Blocks blocks={m.blocks} t={t} />
      {children}
      {m.model && <p className="msg-model" data-testid="msg-model" data-model={m.model}>{t('modelUsed', { model: modelName ? modelName(m.model) : m.model })}</p>}
    </div>
  );
}
