// Sustain pedal and fermata end to end: the MIDI keyboard emulator plays "Akkorde mit Pedal verbinden" with a legato
// pedal (CC 64 through snd-virmidi), then once with the pedal held through two changes; the practice page and the
// server agree on the result. A fermata at the end is held and the recording waits for it. Without an instrument
// the computer keyboard's P key is the pedal.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import { MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, openSettingsGroup, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

const SUB = `e2e-pedal-${randomUUID()}`;
let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const api = async <T = any>(path: string): Promise<T> => {
  const res = await nb.page.request.fetch(`${server.url}/api${path}`);
  if (!res.ok()) throw new Error(`${path}: HTTP ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
};

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 64 }).open();
  nb = await openNotebook(server.url, { sub: SUB, name: 'Petra Pedal' });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  await nb.page.goto(`${server.url}/einstellungen`);
  await waitAttr(nb.page, 'midi-pill', 'data-connected', (v) => v === 'true');
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

/** One play-mode run of `id` at 100 % on the practice page, played by the emulator. */
async function playRun(id: string, opts: Parameters<MidiKeyboardEmulator['playScore']>[1] = {}) {
  const page = nb.page;
  await page.goto(`${server.url}/ueben/${id}?modus=spiel&tempo=100`);
  await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
  await page.getByTestId('start').click();
  const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
  const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
  await emu.playScore(getScore(id)!, { ...opts, bpm: 60_000 / beatMs, startAt: epoch });
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
  return page.getByTestId('result');
}

describe('sustain pedal and fermata with the MIDI keyboard emulator', () => {
  it('a legato pedal at every mark: clean, every mark right', async () => {
    const result = await playRun('u13-pedal', { pedal: {} });
    const pedal = result.getByTestId('pedal-result');
    expect(await pedal.getAttribute('data-heard')).toBe('true');
    expect(await pedal.getAttribute('data-counts')).toBe('true');
    expect(await pedal.getAttribute('data-ok')).toBe('4');
    expect(await pedal.textContent()).toContain('alle 4 Pedalzeichen richtig');
    expect(await result.getAttribute('data-clean')).toBe('true');
  });

  it('the pedal held through two changes: the notes are right, the run is not clean, the server agrees', async () => {
    const result = await playRun('u13-pedal', { pedal: { skipMarks: [2, 3] } });
    const pedal = result.getByTestId('pedal-result');
    expect(await pedal.getAttribute('data-missing')).toBe('2');
    expect(await pedal.getAttribute('data-failed')).toBe('true');
    expect(await pedal.textContent()).toMatch(/an 2 von 4 Pedalzeichen richtig.*Takt 3, 4.*Weil das Pedal mitzählt/);
    expect(await result.getAttribute('data-verpasst')).toBe('0');
    expect(await result.getAttribute('data-wrong')).toBe('0');
    expect(await result.getAttribute('data-clean')).toBe('false');
    // the stored attempt: re-scored on the server from the raw events, pedal messages included
    const { attempts } = await api<{ attempts: { id: string; clean: boolean }[] }>('/attempts?scoreId=u13-pedal');
    expect(attempts.map((a) => a.clean)).toEqual([false, true]);
    const full = await api<{ result: any; events: number[][] }>(`/attempts/${attempts[0].id}`);
    expect(full.result.pedal).toMatchObject({ total: 4, heard: true, ok: 2, missing: 2, failed: true });
    expect(full.events.filter((e) => e[1] === 2 && e[2] === 64).length).toBeGreaterThanOrEqual(4);
  });

  it('a fermata at the end is held and the recording waits for it (u14-wiederholung: the fermata counts)', async () => {
    const result = await playRun('u14-wiederholung', { fermataHold: 1.8 });
    const fermata = result.getByTestId('fermata-result');
    expect(await fermata.getAttribute('data-held')).toBe('1');
    expect(await fermata.getAttribute('data-short')).toBe('0');
    expect(await fermata.textContent()).toContain('Fermate schön ausgehalten');
    expect(await result.getAttribute('data-clean')).toBe('true');
  });

  it('a fermata in the middle: metronome, cursor and recording wait for the pause, the notes after it are on time', async () => {
    const page = nb.page;
    const res = await page.request.post(`${server.url}/api/scores`, { data: { title: 'Fermate in der Mitte', source: "tempo: 60\nR: c'4 d' e'2-^ | f'4 g' a' h' |" } });
    expect(res.ok()).toBe(true);
    const { id } = (await res.json()) as { id: string };
    await page.goto(`${server.url}/ueben/${id}?modus=spiel&tempo=100`);
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    await page.getByTestId('start').click();
    const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
    expect(Number(await page.getByTestId('practice').getAttribute('data-beat-ms'))).toBe(1000);
    // the half note with the fermata held 4 s (twice its value), the second bar 2 s later than written: its last
    // note comes after the end of the uniform timeline, so the recording must have waited too
    const keys: [number, number, number][] = [[60, 0, 900], [62, 1000, 900], [64, 2000, 4000], [65, 6000, 900], [67, 7000, 900], [69, 8000, 900], [71, 9000, 900]];
    await emu.playSequence(keys.flatMap(([pitch, t, hold]) => [{ t, kind: 'on' as const, pitch, vel: 72 }, { t: t + hold, kind: 'off' as const, pitch, vel: 0 }]), { startAt: epoch });
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
    const result = page.getByTestId('result');
    expect(await result.getAttribute('data-verpasst')).toBe('0');
    expect(await result.getAttribute('data-clean')).toBe('true');
    const fermata = result.getByTestId('fermata-result');
    expect(await fermata.getAttribute('data-held')).toBe('1');
    expect(Math.abs(Number(await fermata.getAttribute('data-pause-ms')) - 2000)).toBeLessThan(60);
    expect(await fermata.textContent()).toContain('Das Metronom hat auf dich gewartet');
  });

  it('without an instrument the P key of the computer keyboard is the pedal', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/einstellungen`);
    const mon = page.getByTestId('input-monitor');
    await mon.waitFor();
    // keys typed into a form field are text, not notes: nothing may have the focus
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('KeyA');
    await waitAttr(page, 'input-monitor', 'data-count', (v) => Number(v) >= 1);
    await page.keyboard.down('KeyP');
    await waitAttr(page, 'input-monitor', 'data-pedal', (v) => v === 'true');
    await page.keyboard.up('KeyP');
    await waitAttr(page, 'input-monitor', 'data-pedal', (v) => v === 'false');
    expect(await mon.getAttribute('data-pedal')).toBe('false');
    // the instrument profile explains it and offers the switch
    expect(await page.getByTestId('pedal-status').textContent()).toContain('P');
    await openSettingsGroup(page, 'settings-instrument');
    await page.locator('[data-testid="pedal-mode"] [data-value="on"]').click();
    await expect.poll(async () => (await api('/state')).settings.pedalMode).toBe('on');
  });
});
