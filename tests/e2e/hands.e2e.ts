// Hands on the keyboard (learn mode), the start position card and the simulation ("Show me"), with the MIDI keyboard
// emulator: the right finger on the right key, the shift hint before the thumb goes from C to F, the simulation lights
// the keys in order, steps aside when the learner plays and records nothing; the setting hides it all; phones.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const scoreReady = (page: Notebook['page']) => page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
const api = async (path: string, init: { method?: string; data?: unknown } = {}) => {
  const r = await nb.page.request.fetch(`${server.url}/api${path}`, { method: init.method ?? 'GET', data: init.data as never });
  return r.json();
};

/** press and release a key on the emulated piano */
async function tap(pitch: number) {
  emu.noteOn(pitch, 70);
  await sleep(60);
  emu.noteOff(pitch);
}

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 47 }).open();
  nb = await openNotebook(server.url, { sub: `hands-${randomUUID()}`, name: 'Hands' }, { viewport: { width: 1280, height: 800 } });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
  const errors = server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? [];
  expect(errors).toEqual([]);
});

describe('hands in learn mode', () => {
  it('shows the start position, the right finger on the right key and the shift before the thumb goes from C to F', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u1-weisse-tasten`);
    await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
    await scoreReady(page);

    // start position card: where the hand goes, right under the start button; on a wide screen without the lesson
    // keyboard figure (the hands on the on-screen keyboard show the same at the same time)
    const card = page.getByTestId('start-position');
    expect(await card.getByTestId('start-R').textContent()).toContain('Rechte Hand: Daumen (1) auf c¹');
    expect(await card.getByTestId('start-R').textContent()).toContain('C ist die weiße Taste links neben den Zwillingen');
    expect(await card.getAttribute('data-figure')).toBe('false');
    expect(await card.locator('[data-testid="static-keyboard"]').count()).toBe(0);
    expect((await card.boundingBox())!.y).toBeLessThan((await page.getByTestId('score-view').boundingBox())!.y);

    // the hand on the keyboard: thumb on c¹ … little finger on g¹, the thumb plays first
    const hand = page.getByTestId('hand-R');
    expect(await page.getByTestId('hands-layer').getAttribute('data-mode')).toBe('hand');
    expect(await hand.getAttribute('data-keys')).toBe('60,62,64,65,67');
    expect(await hand.getAttribute('data-active')).toBe('1');
    expect(await hand.locator('.tip[data-finger="1"]').getAttribute('data-pitch')).toBe('60');
    expect(await hand.locator('.tip[data-finger="3"]').getAttribute('data-pitch')).toBe('64');
    expect(await page.getByTestId('hands-line').textContent()).toBe('Rechts: Daumen (1) auf c¹');

    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    expect(await page.getByTestId('start-position').count()).toBe(0);
    await tap(60);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === '1');
    expect(await hand.getAttribute('data-active')).toBe('2');
    expect(await hand.getAttribute('data-next')).toBe('3');
    await tap(62);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === '2');
    // e with finger 3: nothing marked next, because the hand has to move first
    expect(await hand.getAttribute('data-next')).toBe('');
    await tap(64);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === '3');

    // before the f: the hint, the ghost on the F position and the arrow from C to F; the hand still on C
    const line = page.getByTestId('hands-line');
    expect(await line.getAttribute('data-move')).toBe('shift');
    expect(await line.textContent()).toBe('Hand umsetzen: Daumen von C auf F – in der Pause');
    expect(await hand.getAttribute('data-keys')).toBe('60,62,64,65,67');
    expect(await page.getByTestId('hand-ghost-R').getAttribute('data-keys')).toBe('65,67,69,71,72');
    expect(await page.getByTestId('hand-arrow-R').getAttribute('data-from')).toBe('60');
    expect(await page.getByTestId('hand-arrow-R').getAttribute('data-to')).toBe('65');
    // then the hand glides there
    await waitAttr(page, 'hand-R', 'data-keys', (v) => v === '65,67,69,71,72', 5000);
    expect(await page.getByTestId('hand-ghost-R').count()).toBe(0);
    expect(await line.textContent()).toContain('Daumen von C auf F');
    await tap(65);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === '4');
    expect(await line.getAttribute('data-move')).toBe('none');
    expect(await line.textContent()).toBe('Rechts: Zeigefinger (2) auf g¹');
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
  });
});

describe('simulation', () => {
  it('lights the keys in order with the hands, steps grip by grip, stops, and records no attempt', async () => {
    const page = nb.page;
    const before = (await api('/attempts?scoreId=u1-c-finden')).attempts.length;
    await page.goto(`${server.url}/ueben/u1-c-finden`);
    await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
    await scoreReady(page);
    const held = () => page.locator('.keyboard .key.held').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.pitch)));

    await page.getByTestId('simulate').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'sim');
    const sim = page.getByTestId('sim');
    expect(await sim.getAttribute('data-speed')).toBe('60');
    // the first grip: middle finger on c¹ goes down and sounds
    await waitAttr(page, 'sim', 'data-phase', (v) => v === 'press', 5000);
    expect(await held()).toEqual([60]);
    expect(await page.getByTestId('hand-R').getAttribute('data-pressed')).toBe('3');
    // the jump: first the ghost an octave higher, then the hand travels, then c² sounds
    await waitAttr(page, 'sim', 'data-index', (v) => v === '1', 8000);
    const phases = new Set<string>();
    for (let i = 0; i < 80 && !phases.has('press'); i++) {
      phases.add((await sim.getAttribute('data-phase'))!);
      await sleep(50);
    }
    expect(phases.has('prepare') || phases.has('glide')).toBe(true);
    expect(await held()).toEqual([72]);
    expect(await page.getByTestId('hand-R').getAttribute('data-keys')).toBe('69,71,72,74,76');

    // pause, then grip by grip with the buttons and the arrow keys: the keys come in the written order
    await page.getByTestId('sim-play').click();
    await waitAttr(page, 'sim', 'data-playing', (v) => v === 'false');
    const order: number[][] = [];
    for (let i = 0; i < 4; i++) {
      await page.getByTestId('sim-next').click();
      await waitAttr(page, 'sim', 'data-index', (v) => v === String(2 + i));
      await waitAttr(page, 'sim', 'data-phase', (v) => v === 'press', 5000);
      order.push(await held());
      await sleep(950);
    }
    expect(order).toEqual([[60], [48], [36], [48]]);
    await page.keyboard.press('ArrowLeft');
    await waitAttr(page, 'sim', 'data-index', (v) => v === '4');
    await page.getByTestId('sim-speed').locator('[data-value="40"]').click();
    expect(await sim.getAttribute('data-speed')).toBe('40');

    // "Done" ends it; nothing was recorded
    await page.getByTestId('sim-close').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    expect(await page.getByTestId('sim').count()).toBe(0);
    expect(await held()).toEqual([]);
    expect((await api('/attempts?scoreId=u1-c-finden')).attempts.length).toBe(before);
    expect(await page.getByTestId('result').count()).toBe(0);
  });

  it('steps aside as soon as the learner plays a key, and a run can follow', async () => {
    const page = nb.page;
    await page.getByTestId('simulate').click();
    await waitAttr(page, 'sim', 'data-phase', (v) => v === 'press', 5000);
    await tap(50);
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    expect(await page.getByTestId('sim').count()).toBe(0);
    // the learn run that follows is an ordinary one
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    expect(await page.getByTestId('learn-progress').getAttribute('data-index')).toBe('0');
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
  });
});

describe('the setting', () => {
  it('"Show hands" off hides hands, start card and "Show me"; the switch on the practice page brings them back', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/einstellungen`);
    const box = page.getByTestId('show-hands');
    expect(await box.isChecked()).toBe(true);
    await box.click();
    for (let i = 0; i < 40 && (await api('/state')).settings.showHands !== false; i++) await sleep(50);
    expect((await api('/state')).settings.showHands).toBe(false);

    await page.goto(`${server.url}/ueben/u1-weisse-tasten`);
    await scoreReady(page);
    expect(await page.getByTestId('hands-layer').count()).toBe(0);
    expect(await page.getByTestId('start-position').count()).toBe(0);
    expect(await page.getByTestId('simulate').count()).toBe(0);
    expect(await page.getByTestId('hands-bar').getAttribute('data-enabled')).toBe('false');

    await page.getByTestId('hands-toggle').click();
    await page.getByTestId('hand-R').waitFor();
    expect(await page.getByTestId('hands-toggle').getAttribute('aria-pressed')).toBe('true');
    for (let i = 0; i < 40 && (await api('/state')).settings.showHands !== true; i++) await sleep(50);
    expect((await api('/state')).settings.showHands).toBe(true);
  });

  it('the chosen skin tone colours the hands; the number dots keep the hand colour', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/einstellungen`);
    const group = page.getByTestId('hand-tone');
    expect(await group.getAttribute('data-value')).toBe('tone3');
    expect(await group.locator('[role="radio"]').count()).toBe(7);
    await group.locator('[data-value="tone6"]').click();
    await waitAttr(page, 'hand-tone', 'data-value', (v) => v === 'tone6');
    expect(await group.locator('[data-value="tone6"]').getAttribute('aria-checked')).toBe('true');
    expect(await group.locator('[data-value="tone6"]').getAttribute('aria-label')).toBe('Sehr dunkel');

    await page.goto(`${server.url}/ueben/u1-weisse-tasten`);
    await scoreReady(page);
    await page.getByTestId('hand-R').waitFor();
    expect(await page.getByTestId('hands-layer').getAttribute('data-tone')).toBe('tone6');
    const fill = (sel: string) => page.locator(`[data-testid="hand-R"] ${sel}`).first().evaluate((e) => getComputedStyle(e).fill);
    expect(await fill('.palm')).toBe('rgb(94, 58, 38)');
    expect(await fill('.tip-dot')).toBe('rgb(35, 86, 82)');

    // neutral: the tint of the hand colour again
    await api('/settings', { method: 'PUT', data: { handTone: 'neutral' } });
    await page.reload();
    await scoreReady(page);
    await page.getByTestId('hand-R').waitFor();
    expect(await page.getByTestId('hands-layer').getAttribute('data-tone')).toBe('neutral');
    expect(await fill('.palm')).toBe('rgb(214, 235, 231)');
    await api('/settings', { method: 'PUT', data: { handTone: 'tone3' } });
  });

  it('play mode shows no hands', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u1-weisse-tasten?mode=play`);
    await scoreReady(page);
    expect(await page.getByTestId('hands-layer').count()).toBe(0);
    expect(await page.getByTestId('hands-bar').count()).toBe(0);
  });
});

describe('phones', () => {
  it('portrait: a drawn hand on the scrolling keys; landscape: numbered dots', async () => {
    const phone = await openNotebook(server.url, { sub: `hands-phone-${randomUUID()}`, name: 'Phone' }, { midi: false, viewport: { width: 390, height: 844 }, mobile: true });
    try {
      const page = phone.page;
      await page.goto(`${server.url}/ueben/u1-c-finden`);
      await scoreReady(page);
      await page.getByTestId('hand-R').waitFor();
      expect(await page.getByTestId('hands-layer').getAttribute('data-mode')).toBe('hand');
      expect(await page.getByTestId('hand-R').getAttribute('data-active')).toBe('3');
      expect(await page.getByTestId('hands-line').isVisible()).toBe(true);
      expect(await page.getByTestId('simulate').isVisible()).toBe(true);
      // the active finger tip is on screen (the keys scroll to it)
      const tip = await page.locator('[data-testid="hand-R"] .tip.active circle.tip-dot').boundingBox();
      expect(tip).not.toBeNull();
      expect(tip!.x).toBeGreaterThan(0);
      expect(tip!.x + tip!.width).toBeLessThan(390);
      await page.setViewportSize({ width: 844, height: 390 });
      await waitAttr(page, 'hands-layer', 'data-mode', (v) => v === 'dots');
      expect(await page.getByTestId('hand-R').getAttribute('data-keys')).toBe('57,59,60,62,64');
    } finally {
      await phone.close();
    }
  });
});
