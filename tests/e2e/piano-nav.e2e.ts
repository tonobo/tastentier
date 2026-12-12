// Piano navigation end to end with the MIDI keyboard emulator: A0+H0 opens the command mode, then C starts or goes
// on, H goes to Today, G E goes to the trainers; the leader and command notes never land in a learn run; the
// computer keyboard never opens the mode; the range learning in Settings keeps the low keys; "any key = next" in
// the interval trainer.
// Version 2: holding the leader aborts a learn or play run and throws it away; F labels the buttons and links with
// keys (hint mode); any key = next in the rhythm trainer never starts a counted try; the pages' own main actions.
//
// PIANO_NAV_SHOTS=<dir> also writes screenshots of the overlay (desktop 1280×720, phone 390×844).

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { getScore } from '../../src/shared/curriculum';
import { generateRhythm } from '../../src/shared/rhythm';
import { buildEvents } from '../../src/shared/score';
import { MidiKeyboardEmulator, nowEpoch } from '../../tools/midi-keyboard-emulator';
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

/** Hold both leader keys (during a run: abort) for `ms`, then let go. */
async function holdLeader(ms = 900, keys: [number, number] = [A0, H0]) {
  emu.noteOn(keys[0], 45);
  emu.noteOn(keys[1], 45);
  await sleep(ms);
  emu.noteOff(keys[0]);
  emu.noteOff(keys[1]);
}

/** In hint mode: play the label of the first target whose text matches. */
async function playHint(page: Page, target: RegExp): Promise<string> {
  await page.locator('[data-testid="piano-hint"]').first().waitFor();
  const all = await page.getByTestId('piano-hint').evaluateAll((els) => els.map((e) => ({ label: e.getAttribute('data-label') ?? '', target: e.getAttribute('data-target') ?? '' })));
  const hit = all.find((h) => target.test(h.target));
  if (!hit) throw new Error(`no hint for ${target}: ${JSON.stringify(all)}`);
  for (const p of hit.label.split(',').map(Number)) {
    await press(p);
    await sleep(60);
  }
  return hit.label;
}

const attemptCount = async (scoreId: string) => (await api(`/attempts?scoreId=${scoreId}&limit=200`)).attempts.length as number;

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


  it('v2: holding the leader during a learn run aborts it and saves nothing; the leader keys never count', async () => {
    const page = nb.page;
    await open(page, '/ueben/u2-lamm');
    await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
    if ((await page.getByTestId('practice').getAttribute('data-mode')) !== 'learn') await page.locator('[data-testid="mode"] button').first().click();
    await waitAttr(page, 'practice', 'data-mode', (v) => v === 'learn');
    const before = await attemptCount('u2-lamm');
    const progressBefore = JSON.stringify((await api('/state')).pieces['u2-lamm']);
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    // two grips right, so the run has notes (the cancel button would keep it as an unfinished attempt)
    const events = buildEvents(getScore('u2-lamm')!);
    for (let i = 0; i < 2; i++) {
      for (const n of events[i].notes) emu.noteOn(n.pitch, 70);
      await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
      for (const n of events[i].notes) emu.noteOff(n.pitch);
    }
    // a short press of both does nothing, and a lone leader key is no wrong note
    await holdLeader(150);
    await press(A0);
    await sleep(300);
    expect(await page.getByTestId('practice').getAttribute('data-phase')).toBe('running');
    expect(await page.getByTestId('learn-progress').getAttribute('data-wrong')).toBe('0');
    // held: the pill shows, then the run is gone
    emu.noteOn(A0, 45);
    emu.noteOn(H0, 45);
    await page.getByTestId('piano-nav-holding').waitFor();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    emu.noteOff(A0);
    emu.noteOff(H0);
    expect(await page.getByTestId('piano-nav-flash').textContent()).toBe('Abgebrochen – nichts gespeichert');
    expect(await page.getByTestId('result').count()).toBe(0);
    expect(await navOpen(page)).toBe('false');
    await sleep(800);
    expect(await attemptCount('u2-lamm')).toBe(before);
    expect(JSON.stringify((await api('/state')).pieces['u2-lamm'])).toBe(progressBefore);
  });

  it('v2: E switches learn ⇄ play, C starts, and holding the leader aborts the play run without an attempt', async () => {
    const page = nb.page;
    await open(page, '/ueben/u2-lamm');
    await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
    const before = await attemptCount('u2-lamm');
    const toggle = async () => {
      const m = await page.getByTestId('practice').getAttribute('data-mode');
      await leader(page);
      expect(await page.getByTestId('piano-nav-e').textContent()).toBe(m === 'learn' ? 'EWechseln zu „Spielen“' : 'EWechseln zu „Lernen“');
      expect(await page.getByTestId('piano-nav-hints').textContent()).toBe('FKnöpfe beschriften');
      if (m === 'learn') expect(await page.getByTestId('piano-nav-d').textContent()).toBe('DZeig’s mir');
      await press(64);
      await waitAttr(page, 'practice', 'data-mode', (v) => v !== m);
    };
    if ((await page.getByTestId('practice').getAttribute('data-mode')) === 'play') await toggle();
    await toggle();
    expect(await page.getByTestId('practice').getAttribute('data-mode')).toBe('play');
    await leader(page);
    await press(60);
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running', 15_000);
    const events = buildEvents(getScore('u2-lamm')!);
    for (const n of events[0].notes) emu.noteOn(n.pitch, 70);
    await sleep(200);
    for (const n of events[0].notes) emu.noteOff(n.pitch);
    await holdLeader(900);
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    expect(await page.getByTestId('result').count()).toBe(0);
    await sleep(800);
    expect(await attemptCount('u2-lamm')).toBe(before);
  });

  it('v2: hint mode labels the nav and the page buttons with keys; playing a label clicks it', async () => {
    const page = nb.page;
    await open(page, '/');
    await page.getByTestId('today').waitFor();
    await leader(page);
    await press(65); // F
    await waitAttr(page, 'piano-nav-state', 'data-menu', (v) => v === 'hint');
    await waitAttr(page, 'piano-nav-state', 'data-hints', (v) => Number(v) > 0);
    const n = Number(await page.getByTestId('piano-nav-state').getAttribute('data-hints'));
    expect(await page.getByTestId('piano-hint').count()).toBe(n);
    // the first labels are single white keys of the middle octave, in the learner's naming
    expect(await page.getByTestId('piano-hint').first().textContent()).toBe('c¹');
    expect(await page.getByTestId('piano-nav-hint-text').textContent()).toContain('c¹ ist das C in der Mitte');
    await shot(page, 'hints-today-desktop.png');
    // a nav link
    await playHint(page, /^Stücke$/);
    await page.waitForURL(`${server.url}/stuecke`);
    expect(await navOpen(page)).toBe('false');

    // the pieces page has more targets than 14 keys: two-key labels; the first key narrows the labels down
    await page.getByTestId('new-piece').waitFor();
    await leader(page);
    await press(65);
    await waitAttr(page, 'piano-nav-state', 'data-hints', (v) => Number(v) > 14);
    const all = await page.getByTestId('piano-hint').evaluateAll((els) => els.map((e) => ({ label: e.getAttribute('data-label')!, target: e.getAttribute('data-target')! })));
    const pair = all.find((h) => h.label.includes(',') && h.target === 'Üben')!;
    expect(pair).toBeTruthy();
    const [first, second] = pair.label.split(',').map(Number);
    await press(first);
    await page.getByTestId('piano-nav-hint-text').getByText(/jetzt die zweite Taste/).waitFor();
    const left = await page.getByTestId('piano-hint').evaluateAll((els) => els.map((e) => e.getAttribute('data-label')!));
    expect(left.length).toBeGreaterThan(0);
    expect(left.every((l) => l.startsWith(`${first},`))).toBe(true);
    await shot(page, 'hints-pieces-pair-desktop.png');
    await press(second);
    await page.waitForURL(/\/ueben\//);
    await open(page, '/stuecke');

    // a page button
    await page.getByTestId('new-piece').waitFor();
    expect(await page.getByTestId('new-piece').getAttribute('aria-expanded')).toBe('false');
    await leader(page);
    await press(65);
    await waitAttr(page, 'piano-nav-state', 'data-hints', (v) => Number(v) > 0);
    await playHint(page, /^Eigenes Stück anlegen$/);
    await waitAttr(page, 'new-piece', 'aria-expanded', (v) => v === 'true');
    await page.getByTestId('new-piece').click();

    // an A without a label leaves it; nothing was clicked
    await leader(page);
    await press(65);
    await waitAttr(page, 'piano-nav-state', 'data-hints', (v) => Number(v) > 0);
    await press(45);
    await waitAttr(page, 'piano-nav-state', 'data-open', (v) => v === 'false');
    expect(page.url()).toBe(`${server.url}/stuecke`);

    // the practice page: many targets, so two-key labels appear
    await open(page, '/ueben/u2-lamm');
    await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
    await leader(page);
    await press(65);
    await waitAttr(page, 'piano-nav-state', 'data-hints', (v) => Number(v) > 0);
    await shot(page, 'hints-practice-desktop.png');
    // the keys of the on-screen keyboard get no labels
    // (with them there would be over 30 targets on this page)
    expect(await page.getByTestId('piano-hint').count()).toBeLessThan(20);
    expect(await page.getByTestId('piano-hint').evaluateAll((els) => els.map((e) => e.getAttribute('data-target')))).toContain('Vorspielen');
    await page.keyboard.press('Escape');
    await waitAttr(page, 'piano-nav-state', 'data-open', (v) => v === 'false');
  });

  it('v2: the Path page declares its main action: C opens the next lesson', async () => {
    const page = nb.page;
    await open(page, '/lernpfad');
    await page.getByTestId('path-continue').waitFor();
    const href = await page.getByTestId('path-continue').getAttribute('href');
    await leader(page);
    expect(await page.getByTestId('piano-nav-main').textContent()).toMatch(/^CHauptknopf: Lektion (starten|fortsetzen): /);
    expect(await page.getByTestId('piano-nav-d').textContent()).toBe('Dhier nichts');
    await press(72);
    await page.waitForURL(`${server.url}${href}`);
    // Teacher and Settings have none on purpose
    await open(page, '/einstellungen');
    await leader(page);
    expect(await page.getByTestId('piano-nav').getAttribute('data-has-main')).toBe('false');
    await page.keyboard.press('Escape');
  });

  it('v2: rhythm trainer: after a result any key shows the next pattern but never starts the counted try', async () => {
    const page = nb.page;
    await api('/lessons/u1-puls', { method: 'PUT', data: { completed: true } });
    await open(page, '/trainer/rhythmus');
    await waitAttr(page, 'rhythm', 'data-locked', (v) => v === 'false');
    const el = page.getByTestId('rhythm');
    const score = generateRhythm(Number(await el.getAttribute('data-level')), Number(await el.getAttribute('data-seed')));
    // C on the piano starts the try (deliberately, through the command mode)
    await leader(page);
    expect(await page.getByTestId('piano-nav-main').textContent()).toBe('CHauptknopf: Start');
    await press(60);
    const epoch = Number(await waitAttr(page, 'rhythm', 'data-start-epoch', (v) => v !== ''));
    expect(epoch).toBeGreaterThan(nowEpoch());
    const beatMs = Number(await el.getAttribute('data-beat-ms'));
    await emu.playScore(score, { bpm: 60_000 / beatMs, startAt: epoch });
    await waitAttr(page, 'rhythm', 'data-saved', (v) => v === 'true', 40_000);
    await page.getByTestId('rhythm-result').waitFor();
    expect(await page.getByTestId('any-key-next').textContent()).toBe('oder eine Taste spielen (startet noch nicht)');
    const seed = await el.getAttribute('data-seed');
    await sleep(600);
    await press(67);
    await waitAttr(page, 'rhythm', 'data-seed', (v) => v !== seed);
    // a new pattern, waiting for the start button: no count-in, nothing recorded
    await sleep(1500);
    expect(await el.getAttribute('data-phase')).toBe('idle');
    expect(await el.getAttribute('data-start-epoch')).toBe('');
    expect(await page.getByTestId('rhythm-result').count()).toBe(0);
    await page.getByTestId('rhythm-start').waitFor();
    // further keys do nothing now (no result on screen)
    const seed2 = await el.getAttribute('data-seed');
    await press(67);
    await sleep(600);
    expect(await el.getAttribute('data-seed')).toBe(seed2);
    expect(await el.getAttribute('data-phase')).toBe('idle');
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
      await phone.page.keyboard.press('Escape');
      // hint mode on the phone: the tab bar gets labels too
      await leader(phone.page);
      await press(65);
      await waitAttr(phone.page, 'piano-nav-state', 'data-hints', (v) => Number(v) > 0);
      await shot(phone.page, 'hints-practice-phone.png');
      await phone.page.keyboard.press('Escape');
      await phone.page.goto(`${server.url}/`);
      await waitAttr(phone.page, 'midi-pill', 'data-connected', (v) => v === 'true');
      await phone.page.getByTestId('today').waitFor();
      await leader(phone.page);
      await press(65);
      await waitAttr(phone.page, 'piano-nav-state', 'data-hints', (v) => Number(v) > 0);
      await shot(phone.page, 'hints-today-phone.png');
    } finally {
      await phone.close();
    }
  });
});
