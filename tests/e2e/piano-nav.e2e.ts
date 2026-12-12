// Piano navigation end to end with the MIDI keyboard emulator: A0+H0 opens the command mode, then C starts or goes
// on, H goes to Today, G E goes to the trainers; the leader and command notes never land in a learn run; the
// computer keyboard never opens the mode; the range learning in Settings keeps the low keys; "any key = next" in
// the interval trainer.
//
// PIANO_NAV_SHOTS=<dir> also writes screenshots of the overlay (desktop 1280×720, phone 390×844).

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { getScore } from '../../src/shared/curriculum';
import { buildEvents } from '../../src/shared/score';
import { MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, openSettingsGroup, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const A0 = 21;
const H0 = 23;
const SHOTS = process.env.PIANO_NAV_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, name) });
};

const api = async <T = any>(p: string, init?: { method?: string; data?: unknown }): Promise<T> => {
  const res = await nb.page.request.fetch(`${server.url}/api${p}`, { method: init?.method ?? 'GET', data: init?.data as never });
  if (!res.ok()) throw new Error(`${p}: HTTP ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
};

const navOpen = (page: Page) => page.getByTestId('piano-nav-state').getAttribute('data-open');

/** The leader chord, both keys at once, let go after a moment. */
async function leader(page: Page, keys: [number, number] = [A0, H0]) {
  emu.noteOn(keys[0], 45);
  emu.noteOn(keys[1], 45);
  await sleep(60);
  emu.noteOff(keys[0]);
  emu.noteOff(keys[1]);
  await page.getByTestId('piano-nav').waitFor();
}

const press = (pitch: number) => emu.playNote(pitch, { holdMs: 40 });

/** Open a page and wait until the emulated piano is connected to it. */
async function open(page: Page, route: string) {
  await page.goto(`${server.url}${route}`);
  await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
}

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 41 }).open();
  nb = await openNotebook(server.url, { sub: `pnav-${randomUUID()}`, name: 'Piano Nav' }, { viewport: { width: 1280, height: 720 } });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  await nb.page.goto(`${server.url}/einstellungen`);
  await waitAttr(nb.page, 'midi-pill', 'data-connected', (v) => v === 'true');
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
  const errors = server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? [];
  expect(errors).toEqual([]);
});

describe('piano navigation', () => {
  it('is on by default with a setting, and the computer keyboard never opens it', async () => {
    const page = nb.page;
    expect((await api('/state')).settings.pianoNav).toBe(true);
    const setting = page.getByTestId('piano-nav-setting');
    expect(await setting.textContent()).toContain('Steuern über die Klaviatur: A + H ganz links zusammen');
    expect(await page.getByTestId('piano-nav-toggle').isChecked()).toBe(true);

    // an instrument from c¹ up: the leader is c¹ + d¹, keys A and S of the computer keyboard
    await api('/settings', { method: 'PUT', data: { instrumentLow: 60, instrumentHigh: 84 } });
    await open(page, '/einstellungen');
    const monitor = page.getByTestId('input-monitor');
    const before = Number(await monitor.getAttribute('data-count'));
    await page.locator('h1').click();
    await page.keyboard.down('KeyA');
    await page.keyboard.down('KeyS');
    await sleep(300);
    expect(await navOpen(page)).toBe('false');
    await page.keyboard.up('KeyA');
    await page.keyboard.up('KeyS');
    // both notes went through as notes
    await waitAttr(page, 'input-monitor', 'data-count', (v) => Number(v) === before + 2);
    // the same two keys on the instrument do open it
    await leader(page, [60, 62]);
    expect(await navOpen(page)).toBe('true');
    expect(Number(await monitor.getAttribute('data-count'))).toBe(before + 2); // swallowed
    // Esc on the computer keyboard closes it
    await page.keyboard.press('Escape');
    await page.getByTestId('piano-nav').waitFor({ state: 'detached' });
    await api('/settings', { method: 'PUT', data: { instrumentLow: 21, instrumentHigh: 108 } });

    // switched off: the chord is two notes like any other
    await open(page, '/einstellungen');
    await page.getByTestId('piano-nav-toggle').click();
    for (let i = 0; i < 40 && (await api('/state')).settings.pianoNav !== false; i++) await sleep(50);
    expect((await api('/state')).settings.pianoNav).toBe(false);
    const n0 = Number(await monitor.getAttribute('data-count'));
    emu.noteOn(A0, 45);
    emu.noteOn(H0, 45);
    await sleep(300);
    emu.noteOff(A0);
    emu.noteOff(H0);
    expect(await navOpen(page)).toBe('false');
    await waitAttr(page, 'input-monitor', 'data-count', (v) => Number(v) === n0 + 2);
    await page.getByTestId('piano-nav-toggle').click();
    for (let i = 0; i < 40 && (await api('/state')).settings.pianoNav !== true; i++) await sleep(50);
  });

  it('keeps out of the range learning in Settings', async () => {
    const page = nb.page;
    await open(page, '/einstellungen');
    await openSettingsGroup(page, 'settings-instrument');
    await page.getByTestId('range-learn').click();
    await waitAttr(page, 'instrument', 'data-learn', (v) => v === 'low');
    // within the chord window, but the page takes one key after the other
    emu.noteOn(A0, 50);
    await sleep(100);
    emu.noteOn(H0, 50);
    await sleep(60);
    emu.noteOff(A0);
    emu.noteOff(H0);
    await waitAttr(page, 'instrument', 'data-low', (v) => v === String(A0));
    await waitAttr(page, 'instrument', 'data-high', (v) => v === String(H0));
    expect(await navOpen(page)).toBe('false');
    await api('/settings', { method: 'PUT', data: { instrumentLow: 21, instrumentHigh: 108 } });
  });

  it('Practice: leader → C starts a learn run, and neither the leader nor the C lands in it; then C goes on', async () => {
    const page = nb.page;
    await open(page, '/ueben/u2-lamm');
    await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
    await waitAttr(page, 'practice', 'data-mode', (v) => v === 'learn');
    await leader(page);
    expect(await page.getByTestId('piano-nav').getAttribute('data-menu')).toBe('root');
    expect(await page.getByTestId('piano-nav-main').textContent()).toContain('Hauptknopf: ');
    expect(await page.getByTestId('piano-nav-main').textContent()).toContain(await page.getByTestId('start').textContent());
    expect(await page.getByTestId('piano-nav-today').textContent()).toBe('HHeute');
    expect(await page.getByTestId('piano-nav-prev').textContent()).toBe('CisKnopf davor');
    expect(await page.getByTestId('piano-nav-next').textContent()).toBe('Disnächster Knopf');
    await shot(page, 'overlay-practice-desktop.png');

    // C6: far away from the piece, so it is easy to look for in the recording
    await press(84);
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    expect(await navOpen(page)).toBe('false');
    const events = buildEvents(getScore('u2-lamm')!);
    for (let i = 0; i < events.length; i++) {
      for (const n of events[i].notes) emu.noteOn(n.pitch, 70);
      if (i < events.length - 1) await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
      for (const n of events[i].notes) emu.noteOff(n.pitch);
    }
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
    const { attempts } = await api('/attempts?scoreId=u2-lamm&limit=1');
    const full = await api(`/attempts/${attempts[0].id}`);
    const notes = (full.events as [number, number, number, number][]).filter((e) => e[1] !== 2);
    const pitches = notes.map((e) => e[2]);
    expect(pitches).not.toContain(A0);
    expect(pitches).not.toContain(H0);
    expect(pitches).not.toContain(84);
    expect(notes.filter((e) => e[1] === 1).map((e) => e[2])).toEqual(events.flatMap((e) => e.notes.map((n) => n.pitch)));
    expect(full.result.wrongNotes).toBe(0);

    // the result's first button ("now play with the metronome") by C in another octave
    const primary = page.locator('[data-testid="result-actions"] [data-primary="true"]');
    const label = await primary.textContent();
    await leader(page);
    expect(await page.getByTestId('piano-nav-main').textContent()).toBe(`CHauptknopf: ${label}`);
    await press(36);
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'countin' || v === 'running');
    expect(await page.getByTestId('practice').getAttribute('data-mode')).toBe('play');
    // during the run the leader is ignored and the notes pass through
    emu.noteOn(A0, 45);
    emu.noteOn(H0, 45);
    await sleep(200);
    emu.noteOff(A0);
    emu.noteOff(H0);
    expect(await navOpen(page)).toBe('false');
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
  });

  it('leader → H goes to Today, leader → G → E to the trainers, A goes back', async () => {
    const page = nb.page;
    await open(page, '/ueben/u2-lamm');
    await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
    await leader(page);
    await press(59);
    await page.waitForURL(`${server.url}/`);
    await page.getByTestId('today').waitFor();
    expect(await navOpen(page)).toBe('false');

    await leader(page);
    await press(67);
    await waitAttr(page, 'piano-nav', 'data-menu', (v) => v === 'go');
    expect(await page.getByTestId('piano-nav-go-2').textContent()).toBe('ETrainer');
    expect(await page.getByTestId('piano-nav-go-6').textContent()).toBe('HEinstellungen');
    await shot(page, 'overlay-go-desktop.png');
    await press(64);
    await page.waitForURL(`${server.url}/trainer`);
    expect(await navOpen(page)).toBe('false');

    // A: one step back in the history
    await leader(page);
    await press(57);
    await page.waitForURL(`${server.url}/`);
  });

  it('a page without a main button says so; the black keys move a focus ring that C presses', async () => {
    const page = nb.page;
    await open(page, '/fortschritt');
    await page.locator('main h1').first().waitFor();
    await leader(page);
    const hasMain = await page.getByTestId('piano-nav').getAttribute('data-has-main');
    if (hasMain === 'false') expect(await page.getByTestId('piano-nav-main').textContent()).toContain('keinen Hauptknopf');
    // Dis: the first button or link of the page gets the ring
    await press(63);
    const ring = page.locator('#main .piano-focus');
    await ring.waitFor();
    expect(await page.getByTestId('piano-nav-main').textContent()).toMatch(/^CDrücken: /);
    expect(await navOpen(page)).toBe('true');
    await page.keyboard.press('Escape');
    expect(await page.locator('.piano-focus').count()).toBe(0);
  });

  it('interval trainer: any key goes on after the answer, but not right away and not by the held answer', async () => {
    const page = nb.page;
    await open(page, '/trainer/intervalle?offen=1');
    await waitAttr(page, 'intervals', 'data-locked', (v) => v === 'false');
    await page.getByTestId('intervals-start').click();
    const el = page.getByTestId('intervals');
    for (let i = 0; i < 2; i++) {
      await waitAttr(page, 'intervals', 'data-step', (v) => v === 'name');
      await waitAttr(page, 'intervals', 'data-total', (v) => v === String(i));
      const answer = await el.getAttribute('data-answer');
      await page.locator(`[data-option="${answer}"]`).click();
      await waitAttr(page, 'intervals', 'data-step', (v) => v === 'play');
      const pitches = (await el.getAttribute('data-pitches'))!.split(',').map(Number);
      const melodic = (await el.getAttribute('data-melodic')) === 'true';
      // the answer's keys stay down
      if (melodic) for (const p of pitches) {
        emu.noteOn(p, 60);
        await sleep(40);
        if (p !== pitches.at(-1)) emu.noteOff(p);
      }
      else for (const p of pitches) emu.noteOn(p, 60);
      await waitAttr(page, 'intervals', 'data-step', (v) => v === 'done');
      expect(await page.getByTestId('any-key-next').textContent()).toBe('oder eine Taste spielen');
      if (i === 0) {
        // a key right after the answer is still too early
        await press(72);
        await sleep(600);
        expect(await el.getAttribute('data-step')).toBe('done');
      } else await sleep(600);
      // letting go of the answer goes nowhere
      for (const p of melodic ? pitches.slice(-1) : pitches) emu.noteOff(p);
      await sleep(200);
      expect(await el.getAttribute('data-step')).toBe('done');
      await press(72);
      await waitAttr(page, 'intervals', 'data-step', (v) => v === 'name');
      expect(await el.getAttribute('data-total')).toBe(String(i + 1));
    }
  });

  it('phone: the overlay sits above the tab bar', async () => {
    if (!SHOTS) return;
    // only one notebook listens to the emulator at a time
    await nb.page.goto('about:blank');
    const phone = await openNotebook(server.url, { sub: `pnav-phone-${randomUUID()}`, name: 'Piano Nav' }, { viewport: { width: 390, height: 844 }, mobile: true });
    try {
      await phone.page.goto(`${server.url}/ueben/u2-lamm`);
      await waitAttr(phone.page, 'midi-pill', 'data-connected', (v) => v === 'true');
      await phone.page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
      await leader(phone.page);
      await shot(phone.page, 'overlay-practice-phone.png');
      await press(67);
      await waitAttr(phone.page, 'piano-nav', 'data-menu', (v) => v === 'go');
      await shot(phone.page, 'overlay-go-phone.png');
    } finally {
      await phone.close();
    }
  });
});
