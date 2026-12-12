// Phone layout: a phone on the music stand (portrait 412×860, landscape 860×412) with and without
// the piano attached. Checks what matters while practising: notes in the first screen, the start
// button within reach, no app chrome during a run, keyboard only when there is no piano.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { getScore } from '../../src/shared/curriculum';
import { buildEvents } from '../../src/shared/score';
import { MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

const PORTRAIT = { width: 412, height: 860 };
const LANDSCAPE = { width: 860, height: 412 };

let server: ServerHandle;
let emu: MidiKeyboardEmulator;

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 11 }).open();
});

afterAll(async () => {
  emu?.close();
  await server?.stop();
});

const box = async (page: Page, selector: string) => {
  const b = await page.locator(selector).first().boundingBox();
  if (!b) throw new Error(`${selector} is not visible`);
  return b;
};

const scoreReady = (page: Page) => page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();

/** noteheads inside the viewport (by their glyph, the group's box can include more) */
const visibleNoteheads = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('.score-host .vf-notehead')).filter((el) => {
      const glyph = el.querySelector('text, path') ?? el;
      const r = glyph.getBoundingClientRect();
      const y = (r.top + r.bottom) / 2;
      return r.width > 0 && y >= 0 && y <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth;
    }).length,
  );

const horizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function phone(viewport: { width: number; height: number }, midi: boolean): Promise<Notebook> {
  const nb = await openNotebook(server.url, { sub: `phone-${randomUUID()}`, name: 'Phone' }, { midi, viewport, mobile: true });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  return nb;
}

describe('phone portrait with the piano attached', () => {
  let nb: Notebook;
  beforeAll(async () => {
    nb = await phone(PORTRAIT, true);
  });
  afterAll(async () => nb?.close());

  it('shows the score in the first screen, the start button within thumb reach and no screen keyboard', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u4-haenschen`);
    await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
    await scoreReady(page);

    const score = await box(page, '[data-testid="score-view"]');
    expect(score.y).toBeLessThan(PORTRAIT.height * 0.3);
    expect(await visibleNoteheads(page)).toBeGreaterThanOrEqual(12);

    const start = await box(page, '[data-testid="start"]');
    expect(start.y).toBeGreaterThan(PORTRAIT.height * 0.75); // lower quarter: reachable with the thumb
    expect(start.y + start.height).toBeLessThanOrEqual(PORTRAIT.height);
    expect(start.height).toBeGreaterThanOrEqual(44);

    // settings live in a sheet; the screen keyboard is off while a piano is connected
    expect(await page.getByTestId('tempo').isVisible()).toBe(false);
    expect(await page.getByTestId('keyboard').isVisible()).toBe(false);
    await page.getByTestId('controls-more').click();
    expect(await page.getByTestId('tempo').isVisible()).toBe(true);
    await page.getByTestId('controls-more').click();
    expect(await page.getByTestId('tempo').isVisible()).toBe(false);
    // … but can be brought back for playing without the piano
    await page.getByTestId('keyboard-toggle').click();
    expect(await page.getByTestId('keyboard').isVisible()).toBe(true);
    const keys = await box(page, '[data-testid="keyboard"]');
    expect(keys.y + keys.height).toBeLessThanOrEqual(start.y);
    await page.getByTestId('keyboard-toggle').click();
    expect(await page.getByTestId('keyboard').isVisible()).toBe(false);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  it('hides the app chrome during a run and brings it back afterwards', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u4-haenschen?modus=lern`);
    await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
    await scoreReady(page);
    await sleep(300);
    expect(await page.locator('.tabbar').isVisible()).toBe(true);
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    expect(await page.locator('.topbar').isVisible()).toBe(false);
    expect(await page.locator('.tabbar').isVisible()).toBe(false);
    const stop = await box(page, '[data-testid="stop"]');
    expect(stop.y + stop.height).toBeLessThanOrEqual(PORTRAIT.height);
    expect(stop.y).toBeGreaterThan(PORTRAIT.height * 0.8);

    const events = buildEvents(getScore('u4-haenschen')!);
    for (let i = 0; i < 3; i++) {
      for (const n of events[i].notes) emu.noteOn(n.pitch, 70);
      await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
      for (const n of events[i].notes) emu.noteOff(n.pitch);
    }
    expect(await visibleNoteheads(page)).toBeGreaterThanOrEqual(8);
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
    expect(await page.locator('.tabbar').isVisible()).toBe(true);
    // the result is scrolled into view
    let resultTop = Infinity;
    for (let i = 0; i < 40 && resultTop >= PORTRAIT.height; i++, await sleep(50)) resultTop = (await box(page, '[data-testid="result"]')).y;
    expect(resultTop).toBeLessThan(PORTRAIT.height);
  });

  it('keeps the bottom tab bar pinned to the screen bottom while scrolling long pages', async () => {
    const page = nb.page;
    for (const path of ['/', '/lernpfad', '/fortschritt', '/lernpfad/u1-puls']) {
      await page.goto(`${server.url}${path}`);
      await sleep(300);
      // the page itself never scrolls on a phone, only <main> between the bars
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1), path).toBe(true);
      const mainH = await page.evaluate(() => document.querySelector('main')!.scrollHeight);
      for (const y of [0, Math.floor(mainH / 2), mainH]) {
        await page.evaluate((top) => document.querySelector('main')!.scrollTo(0, top), y);
        await sleep(80);
        expect(await page.evaluate(() => window.scrollY), `${path} @${y}`).toBe(0);
        const bar = await box(page, '.tabbar');
        expect(Math.abs(bar.y + bar.height - PORTRAIT.height), `${path} @${y}`).toBeLessThanOrEqual(1);
      }
      // the tab bar is not inside the sticky header any more
      expect(await page.evaluate(() => !!document.querySelector('.topbar .tabbar'))).toBe(false);
    }
  });

  it('has no horizontal overflow on any page', async () => {
    const page = nb.page;
    for (const path of ['/', '/lernpfad', '/lernpfad/u6-g7', '/trainer', '/trainer/noten', '/trainer/rhythmus', '/trainer/intervalle', '/trainer/blattspiel', '/trainer/gehoer', '/trainer/noten?offen=1', '/trainer/noten?offen=1&set=vorzeichen', '/trainer/rhythmus?offen=1', '/trainer/intervalle?offen=1', '/trainer/blattspiel?offen=1', '/trainer/gehoer?offen=1', '/stuecke', '/lehrer', '/fortschritt', '/einstellungen']) {
      await page.goto(`${server.url}${path}`);
      await page.locator('main h1').first().waitFor();
      await sleep(150);
      expect({ path, overflow: await horizontalOverflow(page) }).toEqual({ path, overflow: 0 });
    }
  });
});

describe('phone landscape', () => {
  it('fills the screen with large notes and keeps the start button on the right', async () => {
    const nb = await phone(LANDSCAPE, true);
    try {
      const page = nb.page;
      await page.goto(`${server.url}/ueben/u4-freude-beide`);
      await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
      await scoreReady(page);
      await sleep(200);
      // engraving is scaled up (staff spacing ≥ 14 px instead of 10 px) and the first system is visible
      const head = await box(page, '.score-host .vf-notehead :is(text, path)');
      expect(head.height).toBeGreaterThanOrEqual(14);
      expect(await visibleNoteheads(page)).toBeGreaterThanOrEqual(6);
      const start = await box(page, '[data-testid="start"]');
      expect(start.x).toBeGreaterThan(LANDSCAPE.width * 0.75);
      expect(start.y + start.height).toBeLessThanOrEqual(LANDSCAPE.height);
      expect(start.height).toBeGreaterThanOrEqual(44);
      expect(await page.getByTestId('keyboard').isVisible()).toBe(false);

      // Fokus: only the score (fullscreen where the browser allows it)
      await page.getByTestId('focus-toggle').click();
      await waitAttr(page, 'focus-toggle', 'aria-pressed', (v) => v === 'true');
      expect(await page.locator('.topbar').isVisible()).toBe(false);
      expect(await page.locator('.practice-head').isVisible()).toBe(true);
      await page.getByTestId('focus-toggle').click();
      await waitAttr(page, 'focus-toggle', 'aria-pressed', (v) => v === 'false');
      expect(await page.locator('.topbar').isVisible()).toBe(true);

      await page.getByTestId('mode').locator('[data-value="play"]').click();
      // the Tastentier (floating chat) waits left of the controls, never on top of them
      const sb = (await page.getByTestId('start').boundingBox())!;
      const lb = (await page.getByTestId('chat-launcher').boundingBox())!;
      expect(lb.x + lb.width <= sb.x || lb.y + lb.height <= sb.y || lb.y >= sb.y + sb.height).toBe(true);
      await page.getByTestId('start').click();
      await waitAttr(page, 'practice', 'data-phase', (v) => v === 'countin');
      expect(await page.locator('.topbar').isVisible()).toBe(false);
      expect(await visibleNoteheads(page)).toBeGreaterThanOrEqual(6);
      await page.getByTestId('stop').click();
      await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    } finally {
      await nb.close();
    }
  });
});

describe('phone without a piano', () => {
  it('shows a playable screen keyboard with finger-sized keys', async () => {
    const nb = await phone(PORTRAIT, false);
    try {
      const page = nb.page;
      await page.goto(`${server.url}/ueben/u1-puls-viertel`);
      await scoreReady(page);
      expect(await page.getByTestId('keyboard-wrap').getAttribute('data-midi')).toBe('false');
      expect(await page.getByTestId('keyboard').isVisible()).toBe(true);
      const c = await box(page, '[data-testid="keyboard"] [data-pitch="60"]');
      expect(c.width).toBeGreaterThanOrEqual(32);
      // middle C is scrolled into view and sits above the dock
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x + c.width).toBeLessThanOrEqual(PORTRAIT.width);
      const start = await box(page, '[data-testid="start"]');
      expect(c.y + c.height).toBeLessThanOrEqual(start.y);

      await page.getByTestId('start').click();
      await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
      await page.locator('[data-testid="keyboard"] [data-pitch="60"]').tap();
      await waitAttr(page, 'learn-progress', 'data-index', (v) => v === '1');
      // the keyboard stays on screen during the run
      const during = await box(page, '[data-testid="keyboard"] [data-pitch="60"]');
      expect(during.y + during.height).toBeLessThanOrEqual(PORTRAIT.height);
      await page.getByTestId('stop').click();
    } finally {
      await nb.close();
    }
  });
});
