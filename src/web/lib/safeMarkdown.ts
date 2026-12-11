// Markdown written by the model (chat answers, feedback) as HTML that is safe to put into the page.
//
// The model reads things the learner did not write (text in an uploaded photo or screenshot, titles of imported
// pieces), so its output is not trusted: HTML is escaped, links only lead to http(s)/mailto addresses or into the
// app, and images are not loaded at all – an image URL would be fetched without a click and could carry data out.

import { Marked, type Tokens } from 'marked';

const escapeHtml = (s: string) => s.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The address a link may lead to: http(s), mailto, or a path inside the app; null for anything else. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^(https?:\/\/|mailto:)/i.test(h)) return h;
  // a path of the app – not "//host" (another site) and nothing with a scheme
  if (/^\/(?!\/)/.test(h) || h.startsWith('#')) return h;
  return null;
}

const safe = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    link(this: { parser: { parseInline(tokens: Tokens.Generic[]): string } }, token: Tokens.Link): string {
      const text = this.parser.parseInline(token.tokens);
      const href = safeHref(token.href);
      if (!href) return text;
      const external = !href.startsWith('/') && !href.startsWith('#');
      return `<a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener noreferrer nofollow"' : ''}>${text}</a>`;
    },
    image(token: Tokens.Image): string {
      return escapeHtml(token.text || '');
    },
  },
});

export function safeMarkdownHtml(text: string): string {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return safe.parse(escaped, { async: false }) as string;
}
