// The layout guarantee on the learner's own screen, a 1280 × 720 notebook: during a learn run the stop button, the
// current note (the music's cursor) and the hand guidance (the 3D panel with the line above it, or the 2D hands on
// the on-screen keyboard) are all in the window at once and nothing covers them – also on the second system and on
// a long piece. Around it: where the hands go is right under the start button before a run, "Show me" keeps its
// controls in view, the chat panel steps aside when a run starts, hint mode labels what lies under its own card,
// the teacher's message box is in view, and every page has its own document title.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import { buildEvents } from '../../src/shared/score';
import { MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb3d: Notebook;
let nb2d: Notebook;

type Page = Notebook['page'];
const W = 1280;
const H = 720;
const scoreReady = (page: Page) => page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();

interface Box { top: number; bottom: number; left: number; right: number; hit: boolean }
/** The element's box in the window, and whether the point in its middle hits it (nothing lies on top of it). */
async function box(page: Page, selector: string): Promise<Box> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)!;
    const r = el.getBoundingClientRect();
    const hitEl = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, hit: !!hitEl && (el === hitEl || el.contains(hitEl) || hitEl.contains(el)) };
  }, selector);
}

function inWindow(b: Box, label: string) {
  expect(b.top, `${label} top`).toBeGreaterThanOrEqual(0);
  expect(b.bottom, `${label} bottom`).toBeLessThanOrEqual(H);
  expect(b.bottom - b.top, `${label} height`).toBeGreaterThan(0);
}

/** Stop, the current note and the hand guidance: all in the window, uncovered, the cursor between bar and dock. */
async function expectRunLayout(page: Page, guidance: string[]) {
  // the follow scroll is smooth, and slow while the 3D hands render in software: wait until the cursor stands still
  let last = NaN;
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const top = (await box(page, '.score-cursor')).top;
    if (Math.abs(top - last) < 0.5) break;
    last = top;
  }
  const stop = await box(page, '[data-testid="stop"]');
  inWindow(stop, 'stop');
  expect(stop.hit, 'stop is not covered').toBe(true);
  const controls = await box(page, '.practice > .controls');
  const cursor = await box(page, '.score-cursor');
  inWindow(cursor, 'cursor');
  expect(cursor.top, 'cursor below the stop bar').toBeGreaterThanOrEqual(controls.bottom - 1);
  for (const sel of guidance) {
    const g = await box(page, sel);
    inWindow(g, sel);
    expect(cursor.bottom, `cursor above ${sel}`).toBeLessThanOrEqual(g.top + 1);
  }
  const line = await box(page, '[data-testid="hands-line"]');
  inWindow(line, 'hands-line');
  expect(line.hit, 'hands line is not covered').toBe(true);
}

async function playEvents(id: string, page: Page, from: number, to: number) {
  const ev = buildEvents(getScore(id)!);
  for (let i = from; i < Math.min(to, ev.length - 1); i++) {
    for (const n of ev[i].notes) emu.noteOn(n.pitch, 70);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1), 10_000);
    for (const n of ev[i].notes) emu.noteOff(n.pitch);
    await sleep(40);
  }
}

async function openLearn(page: Page, id: string) {
  await page.goto(`${server.url}/ueben/${id}?modus=lern`);
  await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
  await scoreReady(page);
}

async function startRun(page: Page) {
  await page.getByTestId('start').click();
  await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
}

beforeAll(async () => {
  server = await startServer({ TEACHER_STUB: '1' });
  emu = new MidiKeyboardEmulator({ seed: 72 }).open();
  nb3d = await openNotebook(server.url, { sub: `lay3d-${randomUUID()}`, name: 'Layout' }, { viewport: { width: W, height: H }, webgl: true });
  nb2d = await openNotebook(server.url, { sub: `lay2d-${randomUUID()}`, name: 'Layout' }, { viewport: { width: W, height: H } });
  for (const n of [nb3d, nb2d]) n.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
});

afterAll(async () => {
  emu?.close();
  await nb3d?.close();
  await nb2d?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

describe('learn run at 1280 × 720 with the 3D hands', () => {
  it('before the run: where the hands go is right under the start button, without a second keyboard figure', async () => {
    const page = nb3d.page;
    await openLearn(page, 'u4-haenschen');
    const card = page.getByTestId('start-position');
    const start = await box(page, '[data-testid="start"]');
    const c = await box(page, '[data-testid="start-position"]');
    expect(c.top).toBeGreaterThan(start.bottom);
    expect(c.top).toBeLessThan(H);
    expect(await card.getAttribute('data-figure')).toBe('false');
    // both hands play on the first beat: neither "comes in later"
    expect(await card.getByTestId('start-R').textContent()).not.toContain('später');
    expect(await card.getByTestId('start-L').textContent()).not.toContain('später');
    expect(await card.getByTestId('start-R').textContent()).toContain('G liegt zwischen der ersten und der zweiten schwarzen Taste der Drillinge');
    expect(await page.title()).toBe('Hänschen klein (1. Teil) – Tastentier');
  });

  it('during the run: stop, the current note, the 3D hands and the line above them are in view – first and second system', async () => {
    const page = nb3d.page;
    await startRun(page);
    await page.getByTestId('hands3d-stage').waitFor();
    expect(await page.getByTestId('practice-dock').getAttribute('data-docked')).toBe('true');
    await playEvents('u4-haenschen', page, 0, 5);
    await expectRunLayout(page, ['[data-testid="hands3d-stage"]']);
    await playEvents('u4-haenschen', page, 5, 14);
    await expectRunLayout(page, ['[data-testid="hands3d-stage"]']);
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
  });

  it('a long piece: the stop button does not scroll away', async () => {
    const page = nb3d.page;
    await openLearn(page, 'u16-elise');
    await startRun(page);
    await playEvents('u16-elise', page, 0, 41);
    await expectRunLayout(page, ['[data-testid="hands3d-stage"]']);
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
  });

  it('"Show me": the hands and their controls (pause, end) are in view together', async () => {
    const page = nb3d.page;
    await openLearn(page, 'u4-haenschen');
    await page.getByTestId('simulate').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'sim');
    await sleep(900);
    for (const sel of ['[data-testid="sim-play"]', '[data-testid="sim-close"]', '[data-testid="hands3d-stage"]', '[data-testid="stop"]']) inWindow(await box(page, sel), sel);
    await page.getByTestId('sim-close').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
  });

  it('the chat panel folds back into the mascot when a run starts', async () => {
    const page = nb3d.page;
    await openLearn(page, 'u4-haenschen');
    await page.getByTestId('chat-launcher').click();
    await page.getByTestId('chat-panel').waitFor();
    await startRun(page);
    await page.getByTestId('chat-panel').waitFor({ state: 'detached' });
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
  });
});

describe('learn run at 1280 × 720 with the 2D hands', () => {
  it('stop, the current note, the 2D hands on the keyboard and the line above them are in view', async () => {
    const page = nb2d.page;
    await openLearn(page, 'u4-haenschen');
    expect(await page.getByTestId('hands3d').count()).toBe(0);
    await startRun(page);
    await playEvents('u4-haenschen', page, 0, 5);
    await expectRunLayout(page, ['.practice > .keyboard-wrap .keyboard-stage', '[data-testid="hand-R"] .tip[data-finger="1"]']);
    await playEvents('u4-haenschen', page, 5, 14);
    await expectRunLayout(page, ['.practice > .keyboard-wrap .keyboard-stage', '[data-testid="hand-R"] .tip[data-finger="1"]', '[data-testid="hand-L"] .tip[data-finger="5"]']);
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
  });
});

describe('other pages at 1280 × 720', () => {
  it('hint mode labels the trainer card that lies under its own card', async () => {
    const page = nb2d.page;
    await page.goto(`${server.url}/trainer`);
    await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
    await page.getByText('Intervalle und Akkorde').first().waitFor();
    emu.noteOn(21, 45);
    emu.noteOn(23, 45);
    await sleep(60);
    emu.noteOff(21);
    emu.noteOff(23);
    await page.getByTestId('piano-nav').waitFor();
    await emu.playNote(65, { holdMs: 40 });
    await waitAttr(page, 'piano-nav-state', 'data-hints', (v) => Number(v) > 0);
    const targets = await page.getByTestId('piano-hint').evaluateAll((els) => els.map((e) => e.getAttribute('data-target') ?? ''));
    expect(targets.some((x) => x.includes('Intervalle und Akkorde'))).toBe(true);
    // every trainer card fully in the window has a label
    const cards = await page.evaluate(() => [...document.querySelectorAll('main a[href^="/trainer/"]')].filter((a) => { const r = a.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }).length);
    expect(targets.filter((x) => !['Heute', 'Lernpfad', 'Trainer', 'Stücke', 'Lehrer', 'Fortschritt', 'Einstellungen'].includes(x)).length).toBeGreaterThanOrEqual(cards);
    await page.keyboard.press('Escape');
    await waitAttr(page, 'piano-nav-state', 'data-open', (v) => v === 'false');
  });

  it('the teacher page: the message box is in view without scrolling', async () => {
    const page = nb2d.page;
    await page.goto(`${server.url}/lehrer`);
    await page.getByTestId('chat-input').waitFor();
    await sleep(300);
    inWindow(await box(page, '[data-testid="chat-input"]'), 'chat-input');
  });

  it('every page has its own document title', async () => {
    const page = nb2d.page;
    const titles: Record<string, string> = {
      '/': 'Heute – Tastentier',
      '/lernpfad': 'Lernpfad – Tastentier',
      '/trainer': 'Trainer – Tastentier',
      '/trainer/noten': 'Notenlesen – Tastentier',
      '/stuecke': 'Stücke – Tastentier',
      '/lehrer': 'Lehrer – Tastentier',
      '/fortschritt': 'Fortschritt – Tastentier',
      '/einstellungen': 'Einstellungen – Tastentier',
      '/ueben/u2-lamm': 'Kleines Lamm – Tastentier',
    };
    for (const [route, title] of Object.entries(titles)) {
      await page.goto(`${server.url}${route}`);
      await page.waitForFunction((t) => document.title === t, title, { timeout: 10_000 }).catch(() => {});
      expect(await page.title(), route).toBe(title);
    }
  });
});
