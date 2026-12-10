// Tablet on the music stand: touch, portrait and landscape, a MIDI keyboard attached via USB.
// Real built server, real PostgreSQL, system Chromium with touch emulation and the MIDI keyboard emulator.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import { buildEvents } from '../../src/shared/score';
import { MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';
import type { Page } from 'playwright-core';

const SUB = `e2e-tablet-${randomUUID()}`;
const PORTRAIT = { width: 820, height: 1180 };
const LANDSCAPE = { width: 1180, height: 820 };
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

async function tablet(viewport: { width: number; height: number }, midi = true): Promise<Notebook> {
  const nb = await openNotebook(server.url, { sub: SUB, name: 'Tablet' }, { viewport, hasTouch: true, midi });
  if (midi) {
    // select the emulated piano (other e2e runs may use other VirMIDI ports)
    await nb.page.goto(`${server.url}/einstellungen`);
    await waitAttr(nb.page, 'midi-section', 'data-inputs', (v) => v.includes(emu.device.portName));
    await nb.page.getByTestId('midi-input-select').selectOption({ label: emu.device.portName });
    await waitAttr(nb.page, 'midi-section', 'data-active', (v) => v === emu.device.portName);
    await sleep(300);
  }
  return nb;
}

async function openPractice(page: Page, id: string) {
  await page.goto(`${server.url}/ueben/${id}?modus=lern`);
  await page.locator('[data-testid="score-view"][data-rendered="true"]').waitFor();
}

/** Bounding box that must lie inside the first viewport (no scrolling). */
async function inFirstViewport(page: Page, testId: string, minVisibleHeight = 0) {
  const box = await page.getByTestId(testId).first().boundingBox();
  const vp = page.viewportSize()!;
  expect(box, testId).not.toBeNull();
  expect(box!.y, `${testId} top`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${testId} right`).toBeLessThanOrEqual(vp.width + 1);
  if (minVisibleHeight) expect(vp.height - box!.y, `${testId} visible height`).toBeGreaterThanOrEqual(minVisibleHeight);
  else expect(box!.y + box!.height, `${testId} bottom`).toBeLessThanOrEqual(vp.height);
  return box!;
}

async function playLearnRun(page: Page, id: string) {
  const events = buildEvents(getScore(id)!);
  await page.getByTestId('start').click();
  await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
  for (let i = 0; i < events.length; i++) {
    for (const n of events[i].notes) emu.noteOn(n.pitch, 70);
    if (i < events.length - 1) await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
    for (const n of events[i].notes) emu.noteOff(n.pitch);
  }
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
}

describe('Tablet on the music stand', () => {
  it('portrait: score and a large start button in the first viewport, keyboard hidden while the piano is connected', async () => {
    const nb = await tablet(PORTRAIT);
    const page = nb.page;
    try {
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
      await openPractice(page, 'u4-haenschen');
      const start = await inFirstViewport(page, 'start');
      expect(start.height).toBeGreaterThanOrEqual(48);
      const score = await inFirstViewport(page, 'score-view', 500);
      expect(score.width).toBeGreaterThan(PORTRAIT.width * 0.9); // full width in portrait
      // magnified staff: the rendered SVG is wider than its viewBox
      const scale = await page.locator('[data-testid="score-view"] svg').evaluate((svg) => svg.getBoundingClientRect().width / Number(svg.getAttribute('viewBox')!.split(' ')[2]));
      expect(scale).toBeGreaterThan(1.2);

      // on-screen keyboard steps aside with a piano, a toggle brings it back
      expect(await page.getByTestId('keyboard-wrap').getAttribute('data-midi')).toBe('true');
      expect(await page.getByTestId('keyboard').isVisible()).toBe(false);
      await page.getByTestId('keyboard-toggle').click();
      expect(await page.getByTestId('keyboard').isVisible()).toBe(true);
      await page.getByTestId('keyboard-toggle').click();
      expect(await page.getByTestId('keyboard').isVisible()).toBe(false);

      // options are collapsed into a bar; expanding shows them
      expect(await page.getByTestId('hands').isVisible()).toBe(false);
      await page.getByTestId('controls-more').click();
      expect(await page.getByTestId('hands').isVisible()).toBe(true);
      await page.getByTestId('controls-more').click();

      // touch targets in the practice controls are at least 44 px high
      const small = await page.locator('.practice .controls button:visible, .practice .controls select:visible').evaluateAll((els) =>
        els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent));
      expect(small).toEqual([]);

      // focus mode hides the navigation and keeps the start button reachable
      await page.getByTestId('focus-toggle').click();
      await waitAttr(page, 'practice', 'data-focus', (v) => v === 'true');
      expect(await page.locator('.topbar').isVisible()).toBe(false);
      await inFirstViewport(page, 'start');
      await page.getByTestId('focus-toggle').click();
      await waitAttr(page, 'practice', 'data-focus', (v) => v === 'false');
      expect(await page.locator('.topbar').isVisible()).toBe(true);

      // a learn run with the piano; the result is in view afterwards without scrolling by hand
      await playLearnRun(page, 'u4-haenschen');
      await sleep(700); // smooth scroll
      await inFirstViewport(page, 'result', 150);
    } finally {
      await nb.close();
    }
  });

  it('landscape: music left, start and result in a side panel', async () => {
    const nb = await tablet(LANDSCAPE);
    const page = nb.page;
    try {
      await openPractice(page, 'u4-haenschen');
      const start = await inFirstViewport(page, 'start');
      const score = await inFirstViewport(page, 'score-view', 450);
      expect(start.x).toBeGreaterThan(score.x + score.width); // side panel right of the music
      expect(await page.getByTestId('keyboard').isVisible()).toBe(false);

      await playLearnRun(page, 'u4-haenschen');
      await sleep(700);
      const result = await inFirstViewport(page, 'result');
      expect(result.x).toBeGreaterThan(score.x + score.width);
      await inFirstViewport(page, 'start');
    } finally {
      await nb.close();
    }
  });

  it('without a piano the on-screen keyboard stays and is large enough to play', async () => {
    const nb = await tablet(PORTRAIT, false);
    const page = nb.page;
    try {
      await openPractice(page, 'u4-haenschen');
      expect(await page.getByTestId('keyboard-toggle').count()).toBe(0);
      const kb = page.getByTestId('keyboard');
      expect(await kb.isVisible()).toBe(true);
      expect((await kb.boundingBox())!.height).toBeGreaterThanOrEqual(120);
      // touch plays the note (right hand only: the first event is a single g¹)
      await page.getByTestId('controls-more').click();
      await page.getByTestId('hands').locator('[data-value="R"]').click();
      await page.getByTestId('start').click();
      await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
      await page.locator('.key[data-pitch="67"]').tap();
      await waitAttr(page, 'learn-progress', 'data-index', (v) => v === '1');
      await page.getByTestId('stop').click();
    } finally {
      await nb.close();
    }
  });

  it('keeps the notebook layout on a desktop with a piano', async () => {
    const nb = await openNotebook(server.url, { sub: SUB, name: 'Tablet' }, { viewport: { width: 1280, height: 900 } });
    const page = nb.page;
    try {
      await page.goto(`${server.url}/einstellungen`);
      await waitAttr(page, 'midi-section', 'data-inputs', (v) => v.includes(emu.device.portName));
      await page.getByTestId('midi-input-select').selectOption({ label: emu.device.portName });
      await waitAttr(page, 'midi-section', 'data-active', (v) => v === emu.device.portName);
      await openPractice(page, 'u4-haenschen');
      expect(await page.getByTestId('keyboard').isVisible()).toBe(true);
      expect(await page.getByTestId('keyboard-toggle').isVisible()).toBe(false);
      // one row: mode, start, demo, focus – hands, tempo, bars and aids wait behind "Optionen"
      expect(await page.getByTestId('practice-now').isVisible()).toBe(true);
      expect(await page.getByTestId('practice-now-top').isVisible()).toBe(false);
      expect(await page.getByTestId('controls-more').isVisible()).toBe(true);
      expect(await page.getByTestId('hands').isVisible()).toBe(false);
      await page.getByTestId('controls-more').click();
      expect(await page.getByTestId('hands').isVisible()).toBe(true);
      expect(await page.getByTestId('tempo').isVisible()).toBe(true);
      // the choice is kept on wide screens
      await page.reload();
      await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
      expect(await page.getByTestId('hands').isVisible()).toBe(true);
      await page.getByTestId('controls-more').click();
      expect(await page.getByTestId('hands').isVisible()).toBe(false);
      // a slightly magnified staff, readable from the music stand
      const scale = await page.locator('[data-testid="score-view"] svg').evaluate((svg) => svg.getBoundingClientRect().width / Number(svg.getAttribute('viewBox')!.split(' ')[2]));
      expect(scale).toBeCloseTo(1.2, 2);
    } finally {
      await nb.close();
    }
  });

  it('every page fits the width in portrait and landscape (no horizontal scrolling)', async () => {
    for (const vp of [PORTRAIT, LANDSCAPE, { width: 768, height: 1024 }]) {
      const nb = await tablet(vp, false);
      try {
        for (const path of ['/', '/lernpfad', '/lernpfad/u6-g7', '/trainer', '/trainer/noten', '/trainer/rhythmus', '/trainer/intervalle', '/trainer/blattspiel', '/trainer/gehoer', '/trainer/noten?offen=1', '/trainer/rhythmus?offen=1', '/trainer/intervalle?offen=1', '/trainer/blattspiel?offen=1', '/trainer/gehoer?offen=1', '/stuecke', '/lehrer', '/fortschritt', '/einstellungen', '/ueben/u16-elise']) {
          await nb.page.goto(`${server.url}${path}`);
          await sleep(400);
          const over = await nb.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          expect(over, `${path} at ${vp.width}×${vp.height}`).toBeLessThanOrEqual(0);
          const nav = await nb.page.locator('.topbar nav').evaluate((n) => n.scrollWidth - n.clientWidth);
          expect(nav, `nav scrolls at ${vp.width}`).toBeLessThanOrEqual(0);
        }
      } finally {
        await nb.close();
      }
    }
  });
});
