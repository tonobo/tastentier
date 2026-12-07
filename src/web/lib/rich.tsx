// Translated sentences with markup: `Mehr unter <a>Lehrer</a>.` → text and React elements.
//
// A message marks parts with simple tags (no attributes, no nesting); the caller says what each tag becomes.
// `<b>`, `<code>` and `<kbd>` have defaults, so only links and special elements need a renderer.

import { Fragment, type ReactNode } from 'react';

export type RichRenderers = Record<string, (content: string) => ReactNode>;

const DEFAULTS: RichRenderers = {
  b: (c) => <strong>{c}</strong>,
  code: (c) => <code>{c}</code>,
  kbd: (c) => <kbd>{c}</kbd>,
};

const TAG = /<(\w+)>(.*?)<\/\1>/gs;

/** Split a message into plain text and tagged parts. Exported for tests. */
export function parseRich(text: string): (string | { tag: string; content: string })[] {
  const parts: (string | { tag: string; content: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(TAG)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push({ tag: m[1]!, content: m[2]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** Render a message with tags. Unknown tags show their content as plain text. */
export function rich(text: string, renderers: RichRenderers = {}): ReactNode {
  return parseRich(text).map((p, i) =>
    typeof p === 'string' ? p : <Fragment key={i}>{(renderers[p.tag] ?? DEFAULTS[p.tag] ?? ((c: string) => c))(p.content)}</Fragment>,
  );
}
