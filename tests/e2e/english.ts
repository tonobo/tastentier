// Whole-page English check for the end-to-end tests: everything a learner can read on the page – visible text,
// accessible names, tooltips, placeholders and the text inside the engraved scores – is run through the German
// detector (tests/support/german.ts).

import type { Page } from 'playwright-core';
import { expect } from 'vitest';
import { germanWords } from '../support/german';

/** Everything readable under `selector` (default: the whole page). Field values are left out: they are the learner's own text. */
export function readableText(page: Page, selector = 'body'): Promise<string> {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root) throw new Error(`no element ${sel}`);
    const parts = [(root as HTMLElement).innerText];
    const attrs = ['aria-label', 'aria-valuetext', 'title', 'placeholder', 'alt', 'data-why'];
    for (const el of root.querySelectorAll(attrs.map((a) => `[${a}]`).join(','))) {
      for (const a of attrs) {
        const v = el.getAttribute(a);
        if (v) parts.push(v);
      }
    }
    // SVG text (note names, counts, lyrics, chart labels) and collapsed <details> are not part of innerText
    for (const el of root.querySelectorAll('svg text, svg title, details')) parts.push(el.textContent ?? '');
    return parts.join('\n');
  }, selector);
}

/** Fails with the German words found on the page (`where` names the page in the failure message). */
export async function expectEnglishPage(page: Page, where: string, opts: { selector?: string; allowed?: (RegExp | string)[] } = {}): Promise<string> {
  const text = await readableText(page, opts.selector);
  expect(text.trim().length, `${where}: page has text`).toBeGreaterThan(20);
  expect.soft(germanWords(text, opts.allowed), `German on ${where}`).toEqual([]);
  return text;
}
