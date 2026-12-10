// Other instruments than a full digital piano, end to end with the MIDI keyboard emulator:
// a 49-key keyboard without touch response that releases keys with a real Note-Off (0x8n), uses
// running status and transmits on channel 10. Real built server, real PostgreSQL, system Chromium.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import type { Score } from '../../src/shared/score';
import { MidiKeyboardEmulator, nowEpoch } from '../../tools/midi-keyboard-emulator';
import { openNotebook, openSettingsGroup, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

const SUB = `e2e-instrument-${randomUUID()}`;
let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const api = async <T = any>(path: string, init?: { method?: string; data?: unknown }): Promise<T> => {
  const res = await nb.page.request.fetch(`${server.url}/api${path}`, { method: init?.method ?? 'GET', data: init?.data as never });
  if (!res.ok()) throw new Error(`${path}: HTTP ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
};

async function playRun(score: Score, opts: Parameters<MidiKeyboardEmulator['playScore']>[1] = {}) {
  const page = nb.page;
  await page.getByTestId('start').click();
  const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
  const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
  expect(epoch).toBeGreaterThan(nowEpoch());
  await emu.playScore(score, { ...opts, bpm: 60_000 / beatMs, startAt: epoch });
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
  return page.getByTestId('result');
}

async function openSettings() {
  const page = nb.page;
  await page.goto(`${server.url}/einstellungen`);
  await waitAttr(page, 'midi-section', 'data-status', (v) => v === 'granted');
  await waitAttr(page, 'midi-section', 'data-inputs', (v) => v.includes(emu.device.portName));
  await page.getByTestId('midi-input-select').selectOption({ label: emu.device.portName });
  await waitAttr(page, 'midi-section', 'data-active', (v) => v === emu.device.portName);
  await sleep(300); // Chromium subscribes to the ALSA port asynchronously
}

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 5, velocity: false, fixedVelocity: 100, noteOff: 'note-off', runningStatus: true, range: [36, 84], channel: 10 }).open();
  nb = await openNotebook(server.url, { sub: SUB, name: 'Keyboard Tester' });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
});

describe('a keyboard without touch response, with real note-offs and running status', () => {
  it('starts with a neutral instrument profile: 88 keys, touch not yet known', async () => {
    await openSettings();
    const inst = nb.page.getByTestId('instrument');
    expect(await inst.getAttribute('data-low')).toBe('21');
    expect(await inst.getAttribute('data-high')).toBe('108');
    expect(await inst.getAttribute('data-velocity-mode')).toBe('auto');
    expect(await inst.getAttribute('data-velocity-detected')).toBe('');
    expect(await nb.page.getByTestId('instrument-keys').inputValue()).toBe('88');
    expect(await nb.page.getByTestId('velocity-status').textContent()).toContain('Noch nicht erkannt');
    // the device choice is remembered by name
    expect(await nb.page.getByTestId('midi-input-select').inputValue()).toBe(emu.device.portName);
    expect(await nb.page.getByTestId('midi-active').textContent()).toContain('unter dem Gerätenamen');
    // neutral wording: no particular name, no particular instrument brand
    expect(await nb.page.getByTestId('name').getAttribute('placeholder')).toBe('Dein Vorname');
    expect(await nb.page.getByTestId('settings').textContent()).not.toMatch(/\b(Yamaha|Roland|Casio|Kawai|Korg)\b/i);
  });

  it('understands Note-Off 0x8n, channel 10 and running status; the pedal still works', async () => {
    const page = nb.page;
    const mon = page.getByTestId('input-monitor');
    emu.noteOn(60, 33); // the velocity is ignored by this instrument: it always sends 100
    await waitAttr(page, 'input-monitor', 'data-held', (v) => v === '1');
    expect(await mon.getAttribute('data-last-velocity')).toBe('100');
    expect(await mon.getAttribute('data-last-pitch')).toBe('60');
    expect(await page.locator('[data-testid="keyboard"] [data-pitch="60"]').first().getAttribute('class')).toContain('held');
    emu.noteOff(60); // 0x89 60 64 – a real Note-Off
    await waitAttr(page, 'input-monitor', 'data-held', (v) => v === '0');

    // a chord under running status: one status byte, then data bytes only
    const bytes = emu.stats.bytes;
    emu.noteOn(60);
    emu.noteOn(64);
    emu.noteOn(67);
    expect(emu.stats.bytes - bytes).toBe(3 + 2 + 2);
    await waitAttr(page, 'input-monitor', 'data-held', (v) => v === '3');
    emu.noteOff(60);
    emu.noteOff(64);
    emu.noteOff(67);
    await waitAttr(page, 'input-monitor', 'data-held', (v) => v === '0');
    expect(await mon.getAttribute('data-count')).toBe('4');

    emu.sustain(true);
    await waitAttr(page, 'input-monitor', 'data-pedal', (v) => v === 'true');
    emu.sustain(false);
    await waitAttr(page, 'input-monitor', 'data-pedal', (v) => v === 'false');

    // keys the instrument does not have send nothing
    emu.noteOn(30);
    emu.noteOn(96);
    expect(emu.stats.outOfRange).toBe(2);
    await sleep(200);
    expect(await mon.getAttribute('data-count')).toBe('4');
  });

  it('detects from the played notes that the instrument has no touch response', async () => {
    const page = nb.page;
    for (let i = 0; i < 14; i++) await emu.playNote(60 + (i % 5), { holdMs: 40 });
    await waitAttr(page, 'instrument', 'data-velocity-detected', (v) => v === 'fixed');
    expect(await page.getByTestId('instrument').getAttribute('data-touch')).toBe('false');
    const status = await page.getByTestId('velocity-status').textContent();
    expect(status).toContain('derselben Anschlagstärke');
    expect(status).toContain('nicht messbar');
    expect((await api('/state')).settings).toMatchObject({ velocityDetected: 'fixed', velocityMode: 'auto' });
  });

  it('learns the key range from the lowest and highest key, and offers the usual sizes', async () => {
    const page = nb.page;
    await openSettingsGroup(page, 'settings-instrument');
    await page.getByTestId('range-learn').click();
    expect(await page.getByTestId('range-learn-prompt').textContent()).toContain('tiefste Taste');
    await emu.playNote(36, { holdMs: 60 });
    await waitAttr(page, 'instrument', 'data-learn', (v) => v === 'high');
    await emu.playNote(84, { holdMs: 60 });
    await waitAttr(page, 'instrument', 'data-high', (v) => v === '84');
    expect(await page.getByTestId('instrument').getAttribute('data-low')).toBe('36');
    expect(await page.getByTestId('instrument').getAttribute('data-keys')).toBe('49');
    expect(await page.getByTestId('instrument-keys').inputValue()).toBe('49');
    expect(await page.getByTestId('instrument-range').textContent()).toContain('C bis c³');
    // the settings keyboard shows the instrument, not more
    expect(await page.getByTestId('keyboard').getAttribute('data-instrument-low')).toBe('36');
    expect(await page.locator('[data-testid="keyboard"] .off-instrument').count()).toBe(0);

    // a 25-key keyboard from the list
    await page.getByTestId('instrument-keys').selectOption('25');
    await waitAttr(page, 'instrument', 'data-keys', (v) => v === '25');
    expect((await api('/state')).settings).toMatchObject({ instrumentLow: 48, instrumentHigh: 72 });
    await page.reload();
    await waitAttr(page, 'instrument', 'data-keys', (v) => v === '25');
    expect(await page.getByTestId('instrument-keys').inputValue()).toBe('25');
  });

  it('warns when a piece needs notes the instrument does not have, and stays quiet otherwise', async () => {
    const page = nb.page;
    const ready = () => page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    // two hands over more than two octaves: does not fit on 25 keys (c–c²)
    const elise = getScore('u16-elise')!;
    const out = [...new Set(elise.notes.map((n) => n.pitch))].filter((p) => p < 48 || p > 72).sort((a, b) => a - b);
    expect(out.length).toBeGreaterThan(0);
    await page.goto(`${server.url}/ueben/u16-elise`);
    await ready();
    const hint = page.getByTestId('range-hint');
    await hint.waitFor();
    expect(await hint.getAttribute('data-out')).toBe(out.join(','));
    expect(await hint.textContent()).toContain('25 Tasten');
    expect(await hint.textContent()).toContain('Oktavtasten');
    // the on-screen keyboard still offers these keys, marked as not on the instrument
    const kb = page.getByTestId('keyboard');
    expect(Number(await kb.getAttribute('data-from'))).toBeLessThanOrEqual(out[0]);
    expect(await page.locator(`[data-testid="keyboard"] [data-pitch="${out[0]}"]`).getAttribute('class')).toContain('off-instrument');

    // a five-finger piece fits: no hint, and the keyboard is not wider than the instrument
    await page.goto(`${server.url}/ueben/u2-echo?modus=spiel&tempo=100`);
    await ready();
    expect(await page.getByTestId('range-hint').count()).toBe(0);
    expect(await page.locator('[data-testid="keyboard"] .off-instrument').count()).toBe(0);
  });

  it('scores a run normally and reports the dynamics as "nicht messbar" instead of failed', async () => {
    const page = nb.page;
    const echo = getScore('u2-echo')!;
    const r = await playRun(echo, { jitterMs: 3 });
    expect(await r.getAttribute('data-verpasst')).toBe('0');
    expect(await r.getAttribute('data-wrong')).toBe('0');
    expect(await r.getAttribute('data-clean')).toBe('true');
    const dyn = page.getByTestId('dynamics');
    expect(await dyn.getAttribute('data-measurable')).toBe('false');
    expect(await dyn.textContent()).toContain('nicht messbar');
    expect(await dyn.textContent()).toContain('zählt trotzdem');
    expect(await r.textContent()).not.toContain('Unterschied ist noch zu klein');
    // no "evenness" from a constant velocity, and no milestone for a contrast that cannot exist
    const { attempts } = await api<{ attempts: any[] }>('/attempts?scoreId=u2-echo');
    expect(attempts).toHaveLength(1);
    const attempt = await api<{ result: any }>(`/attempts/${attempts[0].id}`);
    expect(attempt.result).toMatchObject({ velocityMean: 100, velocityStd: null, clean: true });
    const state = await api('/state');
    expect(state.milestones.map((m: { id: string }) => m.id)).not.toContain('dynamik');
  });

  it('switches back by itself when an instrument with touch response is played', async () => {
    const page = nb.page;
    emu.close();
    emu = new MidiKeyboardEmulator({ seed: 9 }).open(); // a digital piano on the same port
    await page.goto(`${server.url}/einstellungen`);
    await waitAttr(page, 'midi-section', 'data-active', (v) => v === emu.device.portName);
    expect(await page.getByTestId('instrument').getAttribute('data-velocity-detected')).toBe('fixed');
    await sleep(300);
    for (const v of [40, 70, 95, 60]) await emu.playNote(62, { velocity: v, holdMs: 40 });
    await waitAttr(page, 'instrument', 'data-velocity-detected', (v) => v === 'sensitive');
    expect(await page.getByTestId('instrument').getAttribute('data-touch')).toBe('true');
    // the manual switch wins over the detection
    await openSettingsGroup(page, 'settings-instrument');
    await page.locator('[data-testid="velocity-mode"] [data-value="off"]').click();
    await waitAttr(page, 'instrument', 'data-touch', (v) => v === 'false');
    expect(await page.getByTestId('velocity-status').textContent()).toContain('Von dir festgelegt');
    expect((await api('/state')).settings).toMatchObject({ velocityMode: 'off', velocityDetected: 'sensitive' });
  });
});
