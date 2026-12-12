// End-to-end scenarios with the MIDI keyboard emulator: real built server, real PostgreSQL, system
// Chromium with Web MIDI. See tests/e2e/harness.ts and tools/midi-keyboard-emulator.ts.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import { addDays, localDay } from '../../src/shared/dates';
import { buildEvents, type Score } from '../../src/shared/score';
import { playPayload } from '../helpers';
import { nowEpoch, MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, openPracticeOptions, openSettingsGroup, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

const SUB = `e2e-${randomUUID()}`;
let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const api = async <T = any>(n: Notebook, path: string, init?: { method?: string; data?: unknown }): Promise<T> => {
  const res = await n.page.request.fetch(`${server.url}/api${path}`, { method: init?.method ?? 'GET', data: init?.data as never });
  if (!res.ok()) throw new Error(`${path}: HTTP ${res.status()} ${await res.text()}`);
  return res.status() === 204 ? (undefined as T) : ((await res.json()) as T);
};

/** Start a play-mode run in the browser and let the emulator perform it in sync with the app's metronome. */
async function playRun(n: Notebook, score: Score, opts: Parameters<MidiKeyboardEmulator['playScore']>[1] = {}) {
  const page = n.page;
  await page.getByTestId('start').click();
  const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
  const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
  expect(epoch).toBeGreaterThan(nowEpoch()); // beat 0 lies in the future: the count-in is running
  await emu.playScore(score, { ...opts, bpm: 60_000 / beatMs, startAt: epoch });
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
  const r = page.getByTestId('result');
  const num = async (a: string) => Number(await r.getAttribute(a));
  return {
    clean: (await r.getAttribute('data-clean')) === 'true',
    perfekt: await num('data-perfekt'), gut: await num('data-gut'), ok: await num('data-ok'), verpasst: await num('data-verpasst'),
    wrong: await num('data-wrong'), early: await num('data-early'), late: await num('data-late'),
    stars: await num('data-stars'), ladderStep: await num('data-ladder-step'), streak: await num('data-streak'),
    ghost: await num('data-ghost'), events: ((await r.getAttribute('data-events')) ?? '').split(' ').filter(Boolean), names: (await r.getAttribute('data-names')) === 'true',
  };
}

const scoreReady = (page: Notebook['page']) => page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 7 }).open();
  nb = await openNotebook(server.url, { sub: SUB, name: 'Emu Tester' });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
});

describe('Tastentier with the MIDI keyboard emulator', () => {
  it('requires the gateway token: 401 without, app loads with it', async () => {
    expect((await fetch(`${server.url}/api/state`)).status).toBe(401);
    expect((await fetch(`${server.url}/api/state`, { headers: { authorization: 'Bearer nonsense' } })).status).toBe(401);
    expect((await fetch(`${server.url}/healthz`)).status).toBe(200);
    expect((await fetch(`${server.url}/readyz`)).status).toBe(200);

    const anon = await openNotebook(server.url, { sub: 'nobody' }, { auth: false, midi: false });
    try {
      await anon.page.goto(server.url);
      await anon.page.getByText('Nicht angemeldet – bitte über das Portal anmelden').waitFor();
    } finally {
      await anon.close();
    }

    await nb.page.goto(server.url);
    await nb.page.getByTestId('today').waitFor();
    expect(await nb.page.getByRole('heading', { level: 1 }).textContent()).toContain('Hallo Emu');
    // history fallback: deep links are served by the SPA
    const deep = await fetch(`${server.url}/lernpfad/u2-violinschluessel`);
    expect(deep.status).toBe(200);
    expect(await deep.text()).toContain('<div id="root">');
  });

  it('shows the emulated piano as a MIDI device, selects it and remembers the choice', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/einstellungen`);
    await waitAttr(page, 'midi-section', 'data-status', (v) => v === 'granted');
    const inputs = await waitAttr(page, 'midi-section', 'data-inputs', (v) => v.includes(emu.device.portName));
    expect(inputs.split('|')).toContain(emu.device.portName);

    await page.getByTestId('midi-input-select').selectOption({ label: emu.device.portName });
    expect(await waitAttr(page, 'midi-section', 'data-active', (v) => v === emu.device.portName)).toBe(emu.device.portName);
    expect(await page.getByTestId('midi-active').textContent()).toContain(`Aktiv: ${emu.device.portName}`);
    expect(await page.getByTestId('midi-pill').getAttribute('data-connected')).toBe('true');
    await sleep(300); // Chromium subscribes to the ALSA port asynchronously

    await emu.playNote(60, { velocity: 77, holdMs: 120 });
    await waitAttr(page, 'input-monitor', 'data-count', (v) => v === '1');
    const mon = page.getByTestId('input-monitor');
    expect(await mon.getAttribute('data-last-pitch')).toBe('60');
    expect(await mon.getAttribute('data-last-velocity')).toBe('77');
    expect(await mon.getAttribute('data-last-source')).toBe('midi');
    expect(await mon.textContent()).toContain('c¹');

    // another port selected: notes from the piano port are ignored
    const other = emu.device.portName.replace(/-\d+$/, '-1');
    await page.getByTestId('midi-input-select').selectOption({ label: other });
    await waitAttr(page, 'midi-section', 'data-active', (v) => v === other);
    await sleep(200);
    await emu.playNote(62, { holdMs: 80 });
    await sleep(300);
    expect(await mon.getAttribute('data-count')).toBe('1');

    await page.getByTestId('midi-input-select').selectOption({ label: emu.device.portName });
    await waitAttr(page, 'midi-section', 'data-active', (v) => v === emu.device.portName);
    const chosen = await page.getByTestId('midi-input-select').inputValue();

    await page.reload();
    await waitAttr(page, 'midi-section', 'data-active', (v) => v === emu.device.portName);
    expect(await page.getByTestId('midi-input-select').inputValue()).toBe(chosen);
    await sleep(300);
  });

  it('handles digital-piano specifics: note-on velocity 0 as release, active sensing, sustain pedal', async () => {
    const page = nb.page;
    const mon = page.getByTestId('input-monitor');
    emu.noteOn(64, 90);
    await waitAttr(page, 'input-monitor', 'data-held', (v) => v === '1');
    expect(await page.locator('[data-testid="keyboard"] [data-pitch="64"]').first().getAttribute('class')).toContain('held');
    emu.noteOff(64); // 0x90 with velocity 0 – never 0x80
    await waitAttr(page, 'input-monitor', 'data-held', (v) => v === '0');
    expect(emu.stats.noteOffs).toBeGreaterThan(0);

    // Active Sensing every ~300 ms plus stray realtime bytes must be dropped silently
    const before = Number(await mon.getAttribute('data-count'));
    const sensedBefore = emu.stats.activeSensing;
    emu.send([0xfe, 0xf8, 0xfe]);
    await sleep(1300);
    expect(emu.stats.activeSensing - sensedBefore).toBeGreaterThanOrEqual(3);
    expect(Number(await waitAttr(page, 'input-monitor', 'data-dropped', (v) => Number(v) >= 5))).toBeGreaterThanOrEqual(5);
    expect(Number(await mon.getAttribute('data-count'))).toBe(before);

    // a note with active sensing interleaved still arrives intact
    emu.send([0xfe]);
    emu.noteOn(67, 50);
    emu.send([0xfe]);
    emu.noteOff(67);
    await waitAttr(page, 'input-monitor', 'data-count', (v) => Number(v) === before + 1);
    expect(await mon.getAttribute('data-last-pitch')).toBe('67');
    await waitAttr(page, 'input-monitor', 'data-held', (v) => v === '0');

    emu.sustain(true);
    await waitAttr(page, 'input-monitor', 'data-pedal', (v) => v === 'true');
    emu.sustain(false);
    await waitAttr(page, 'input-monitor', 'data-pedal', (v) => v === 'false');
  });

  it('calibrates latency from 16 taps and subtracts it when scoring', async () => {
    const page = nb.page;
    const OFFSET = 48;
    // the timing card is folded until the learner opens it
    await openSettingsGroup(page, 'settings-timing');
    await page.getByTestId('calibrate').click();
    const epoch = Number(await waitAttr(page, 'calibration', 'data-start-epoch', (v) => v !== ''));
    const interval = Number(await page.getByTestId('calibration').getAttribute('data-interval-ms'));
    const clicks = Number(await page.getByTestId('calibration').getAttribute('data-clicks'));
    expect(clicks).toBe(16);
    const taps = Array.from({ length: clicks }, (_, k) => [
      { t: k * interval + OFFSET, kind: 'on' as const, pitch: 60, vel: emu.humanVelocity() },
      { t: k * interval + OFFSET + 90, kind: 'off' as const, pitch: 60, vel: 0 },
    ]).flat();
    await emu.playSequence(taps, { startAt: epoch, jitterMs: 4 });
    await waitAttr(page, 'calibration', 'data-phase', (v) => v === 'done');
    const measured = Number(await waitAttr(page, 'calibration', 'data-result', (v) => v !== ''));
    expect(Math.abs(measured - OFFSET)).toBeLessThanOrEqual(12);
    await waitAttr(page, 'calibration', 'data-latency', (v) => Number(v) === measured);
    expect(await page.getByTestId('calibration-result').textContent()).toContain('Gespeichert');
    const state = await api(nb, '/state');
    expect(state.settings.latencyMs).toBe(measured);
    expect(state.settings.calibratedAt).toBeTruthy();
    expect(state.milestones.map((m: any) => m.id)).toContain('kalibriert');

    // a performance that is late by exactly the calibrated latency scores as perfectly on time
    const score = getScore('u2-leitnoten')!;
    await page.goto(`${server.url}/ueben/u2-leitnoten?modus=spiel&tempo=150`);
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    const r = await playRun(nb, score, { offsetMs: () => measured });
    expect(r.verpasst).toBe(0);
    expect(r.perfekt).toBe(9);
    expect(r.clean).toBe(true);

    await api(nb, '/settings', { method: 'PUT', data: { latencyMs: 0 } });
    await page.reload();
    await page.getByTestId('practice').waitFor();
  });

  it('runs a note-reading drill: correct and wrong answers are counted and the SRS state is persisted', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/trainer/noten`);
    // Whether the trainer is still gated depends on the lessons the scenarios above completed;
    // the gate itself is covered in trainers.e2e.ts. Open it either way.
    await waitAttr(page, 'reading', 'data-locked', (v) => v !== '');
    if ((await page.getByTestId('reading').getAttribute('data-locked')) === 'true') {
      await page.getByTestId('gate-override').click();
      await waitAttr(page, 'reading', 'data-locked', (v) => v === 'false');
    }
    await page.getByRole('button', { name: '10 Noten', exact: true }).click();
    await page.getByTestId('reading-start').click();
    const wrongAt = new Set([2, 6]);
    const asked: { id: string; pitch: number; wrong: boolean }[] = [];
    for (let i = 0; i < 10; i++) {
      await waitAttr(page, 'reading', 'data-index', (v) => v === String(i));
      await waitAttr(page, 'reading', 'data-phase', (v) => v === 'question');
      const el = page.getByTestId('reading');
      const pitch = Number(await el.getAttribute('data-pitch'));
      const id = (await el.getAttribute('data-card'))!;
      asked.push({ id, pitch, wrong: wrongAt.has(i) });
      await sleep(120 + i * 15); // a human needs a moment; reaction time is measured
      if (wrongAt.has(i)) {
        const wrongBefore = Number(await el.getAttribute('data-wrong'));
        await emu.playNote(pitch + 2, { holdMs: 60 });
        await waitAttr(page, 'reading', 'data-wrong', (v) => Number(v) === wrongBefore + 1);
        expect(await page.locator('.flash-msg').textContent()).toContain('Gesucht ist');
        // a second wrong key on the same card is not counted twice
        await emu.playNote(pitch - 1, { holdMs: 60 });
        await sleep(120);
        expect(Number(await el.getAttribute('data-wrong'))).toBe(wrongBefore + 1);
      }
      await emu.playNote(pitch, { holdMs: 60 });
    }
    await waitAttr(page, 'reading', 'data-phase', (v) => v === 'summary');
    await waitAttr(page, 'reading', 'data-saved', (v) => v === 'true');
    const el = page.getByTestId('reading');
    expect(await el.getAttribute('data-correct')).toBe('8');
    expect(await el.getAttribute('data-wrong')).toBe('2');
    expect(await page.getByTestId('reading-summary').textContent()).toContain('8 von 10 richtig');
    // stage 1 only: every card was a treble note of the C position
    expect(asked.every((a) => a.id.startsWith('r:t:') && [60, 62, 64, 65, 67].includes(a.pitch))).toBe(true);

    const { cards } = await api<{ cards: any[] }>(nb, '/srs');
    expect(cards.reduce((s, c) => s + c.seen, 0)).toBe(10);
    expect(cards.reduce((s, c) => s + c.correct, 0)).toBe(8);
    for (const w of asked.filter((a) => a.wrong)) {
      const card = cards.find((c) => c.id === w.id);
      expect(card.lapses).toBeGreaterThanOrEqual(1);
      expect(card.confusions[String(w.pitch + 2)]).toBeGreaterThanOrEqual(1);
    }
    for (const c of cards) {
      expect(new Date(c.due).getTime()).toBeGreaterThan(Date.now() - 1000);
      if (c.correct > 0) expect(c.avgRtMs).toBeGreaterThan(50);
    }
    const state = await api(nb, '/state');
    expect(state.reading.seen).toBe(cards.length);
    expect(state.stats.readingBestStreak).toBeGreaterThanOrEqual(3);
  });

  it('completes an exercise in learn (wait) mode, counting but not blocking on wrong notes', async () => {
    const page = nb.page;
    const score = getScore('u2-treppauf')!;
    await page.goto(`${server.url}/ueben/u2-treppauf`);
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    expect(await page.getByTestId('practice').getAttribute('data-mode')).toBe('learn');
    // aids of a new piece: note names and key marking are on – but the marking is a delayed aid outside unit 1
    expect(await page.getByTestId('toggle-names').isChecked()).toBe(true);
    expect(await page.getByTestId('toggle-keys').isChecked()).toBe(true);
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    const events = buildEvents(score);
    const nextKeys = page.locator('[data-testid="keyboard"] .hint-next');
    await sleep(250);
    expect(await nextKeys.count()).toBe(0); // no light to follow: first read, then play
    for (let i = 0; i < events.length; i++) {
      if (i === 4) {
        // the cursor waits: nothing happens for a while, then one wrong key, then the right one
        await sleep(400);
        expect(await page.getByTestId('learn-progress').getAttribute('data-index')).toBe('4');
        expect(await nextKeys.count()).toBe(0);
        await emu.playNote(events[i].notes[0].pitch + 1, { holdMs: 50 });
        await waitAttr(page, 'learn-progress', 'data-wrong', (v) => v === '1');
        expect(await page.getByTestId('learn-progress').getAttribute('data-index')).toBe('4');
        // a wrong key shows where the right one is
        await page.locator(`[data-testid="keyboard"] .hint-next[data-pitch="${events[i].notes[0].pitch}"]`).first().waitFor();
      }
      if (i === 7) {
        // hesitating for two seconds brings the marking as well
        expect(await nextKeys.count()).toBe(0);
        await page.locator(`[data-testid="keyboard"] .hint-next[data-pitch="${events[i].notes[0].pitch}"]`).first().waitFor({ timeout: 4000 });
      }
      for (const n of events[i].notes) emu.noteOn(n.pitch, emu.humanVelocity());
      if (i < events.length - 1) await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
      for (const n of events[i].notes) emu.noteOff(n.pitch);
      await sleep(30);
    }
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
    const r = page.getByTestId('result');
    expect(await r.getAttribute('data-mode')).toBe('learn');
    expect(await r.getAttribute('data-wrong')).toBe('1');
    expect(await r.getAttribute('data-clean')).toBe('true');
    expect(await r.getAttribute('data-stars')).toBe('1');
    expect(await r.textContent()).toContain('Fehlerarm durchgespielt');
    // two key hints were needed (one wrong key, one hesitation): few enough for the star, and written down
    expect(await r.getAttribute('data-hints')).toBe('2');
    expect(await r.getAttribute('data-hint-limit')).toBe('2');
    expect(await r.getAttribute('data-names')).toBe('true');
    expect(await r.textContent()).toContain('2 Markierungen');
    expect(await r.textContent()).toContain('11 Töne');
    expect(await page.locator('.score-host .mark-done').count()).toBeGreaterThan(5);
    expect(await page.locator('.score-host .mark-trouble').count()).toBeGreaterThan(0);
    // the aids are stored with the attempt, and every note has its row for later analysis
    const { attempts } = await api<{ attempts: any[] }>(nb, '/attempts?scoreId=u2-treppauf');
    expect(attempts[0]).toMatchObject({ mode: 'learn', scoringVersion: 2, finished: true });
    expect(attempts[0].aids).toMatchObject({ noteNames: true, keyHighlight: true, hintsShown: 2, hintDelayMs: 2000 });
    // guidance fading is announced instead of silently removing the note names
    await page.getByTestId('toast-info').filter({ hasText: 'Notennamen sind ab jetzt aus' }).first().waitFor();
    expect(await page.getByTestId('toggle-names').isChecked()).toBe(false);
  });

  it('gives no star when the key marking carried the run, and explains why (C6)', async () => {
    const page = nb.page;
    const score = getScore('u2-schritte')!;
    await page.goto(`${server.url}/ueben/u2-schritte`);
    await scoreReady(page);
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    const events = buildEvents(score);
    // a learner who waits for the light at every third note: no wrong keys, but the marking does the reading
    const waited = events.map((_, i) => i % 3 === 0);
    for (let i = 0; i < events.length; i++) {
      if (waited[i]) await page.locator(`[data-testid="keyboard"] .hint-next[data-pitch="${events[i].notes[0].pitch}"]`).first().waitFor({ timeout: 4000 });
      for (const n of events[i].notes) emu.noteOn(n.pitch, emu.humanVelocity());
      if (i < events.length - 1) await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
      for (const n of events[i].notes) emu.noteOff(n.pitch);
      await sleep(30);
    }
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
    const r = page.getByTestId('result');
    const hints = waited.filter(Boolean).length;
    expect(await r.getAttribute('data-wrong')).toBe('0');
    expect(await r.getAttribute('data-hints')).toBe(String(hints));
    expect(hints).toBeGreaterThan(Number(await r.getAttribute('data-hint-limit')));
    expect(await r.getAttribute('data-stars')).toBe('0');
    expect(await r.getAttribute('data-events')).toBe('hintsBlocked');
    expect(await page.getByTestId('hints-blocked').textContent()).toContain('hat die Markierung geholfen');

    // with "Tasten markieren" switched off the same notes earn the star
    await openPracticeOptions(page);
    await page.getByTestId('toggle-keys').uncheck();
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    for (let i = 0; i < events.length; i++) {
      for (const n of events[i].notes) emu.noteOn(n.pitch, emu.humanVelocity());
      if (i < events.length - 1) await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
      for (const n of events[i].notes) emu.noteOff(n.pitch);
      await sleep(30);
    }
    await waitAttr(page, 'result', 'data-stars', (v) => v === '1');
    expect(await page.getByTestId('result').getAttribute('data-hints')).toBe('0');
    expect(await page.getByTestId('result').getAttribute('data-key-help')).toBe('false');
  }, 180_000);

  it('waits for complete chords in learn mode', async () => {
    const page = nb.page;
    const score = getScore('u6-c-g7')!;
    await page.goto(`${server.url}/ueben/u6-c-g7`);
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    const events = buildEvents(score);
    // two of three chord tones are not enough
    emu.noteOn(events[0].notes[0].pitch, 70);
    emu.noteOn(events[0].notes[1].pitch, 70);
    await sleep(300);
    expect(await page.getByTestId('learn-progress').getAttribute('data-index')).toBe('0');
    emu.noteOn(events[0].notes[2].pitch, 70);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === '1');
    for (const n of events[0].notes) emu.noteOff(n.pitch);
    for (let i = 1; i < events.length; i++) {
      await sleep(40);
      for (const n of events[i].notes) emu.noteOn(n.pitch, emu.humanVelocity(64));
      if (i < events.length - 1) await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
      for (const n of events[i].notes) emu.noteOff(n.pitch);
    }
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
    expect(await page.getByTestId('result').getAttribute('data-clean')).toBe('true');
    expect(await page.getByTestId('result').getAttribute('data-wrong')).toBe('0');
  });

  it('scores play mode strictly: perfect vs. good vs. ok vs. late vs. wrong notes', async () => {
    const page = nb.page;
    const score = getScore('u2-treppauf')!; // 11 notes, quarter = 80 → 750 ms per beat at 100 %
    await page.goto(`${server.url}/ueben/u2-treppauf?modus=spiel&tempo=100`);
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    expect(await page.getByTestId('practice').getAttribute('data-mode')).toBe('play');
    expect(await page.getByTestId('tempo-value').textContent()).toBe('100 %');

    // scoring version 2, windows at 750 ms/beat: perfekt ≤ 47 ms, gut ≤ 94 ms, ok ≤ 150 ms, beyond that "verpasst"
    const r = await playRun(nb, score, {
      offsetMs: (_n, i) => (i === 2 ? 55 : i === 3 ? 105 : i === 5 ? 260 : i === 8 ? -230 : 0),
      replacePitch: (_n, i) => (i === 7 ? 61 : undefined),
    });
    expect(r).toMatchObject({ perfekt: 6, gut: 1, ok: 1, verpasst: 3, wrong: 1, late: 1, early: 1, clean: false });
    expect(await page.locator('.score-host .mark-spaet').count()).toBeGreaterThan(0);
    expect(await page.locator('.score-host .mark-frueh').count()).toBeGreaterThan(0);
    expect(await page.locator('.score-host .mark-verpasst').count()).toBeGreaterThan(0);
    expect(await page.getByTestId('result').textContent()).toContain('Noch nicht sauber');
    expect(await page.getByTestId('result').textContent()).toContain('cis¹ (Takt 3)');
    // the wrong note is drawn into the score as a red ×-head, and a legend explains the colours
    expect(await page.locator('[data-testid="score-extras"] .xhead[data-pitch="61"]').count()).toBe(1);
    expect(await page.getByTestId('score-legend').textContent()).toContain('falsche Taste');

    expect(await page.getByTestId('result').textContent()).toContain('1 falsche Taste');
    expect(await page.getByTestId('result').textContent()).toContain('mindestens 85 %');

    // a careful performance with human-sized jitter is a clean run – but one lucky run at 100 % is no longer
    // three stars: it counts as one run of the current ladder step (60 %), nothing is skipped
    const clean = await playRun(nb, score, { jitterMs: 8 });
    expect(clean).toMatchObject({ perfekt: 11, gut: 0, ok: 0, verpasst: 0, wrong: 0, clean: true, stars: 1, ladderStep: 60, streak: 1 });
    expect(await page.getByTestId('result').textContent()).toContain('Sauberer Durchlauf');
    expect(await page.getByTestId('next-step').textContent()).toContain('übersprungen wird nichts');
    expect(await page.locator('[data-testid="score-extras"]').count()).toBe(0);
    expect(await page.getByTestId('ladder').getAttribute('data-step')).toBe('60');

    // a brushed neighbour key (very soft, very short) is shown but does not spoil a clean run
    const brush = playRun(nb, score, { jitterMs: 8 });
    const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
    await emu.playSequence([{ t: 1530, kind: 'on', pitch: 63, vel: 9 }, { t: 1560, kind: 'off', pitch: 63, vel: 0 }], { startAt: epoch });
    const brushed = await brush;
    expect(brushed).toMatchObject({ clean: true, wrong: 0, ghost: 1, streak: 2 });
    expect(await page.getByTestId('result').textContent()).toContain('1 Taste nur gestreift');

    // both attempts are in the history, with raw events for replay
    const { attempts } = await api<{ attempts: any[] }>(nb, '/attempts?scoreId=u2-treppauf');
    const plays = attempts.filter((a) => a.mode === 'play');
    expect(plays.map((a) => a.clean)).toEqual([true, true, false]);
    expect(plays[0]).toMatchObject({ scoringVersion: 2, targetBpm: 80, latencyMs: 0, passage: null });
    expect(plays[0].aids).toMatchObject({ noteNames: false, metronome: true });
    expect(plays[0].timing.R.spreadMs).toBeGreaterThan(0);
    const full = await api(nb, `/attempts/${plays[2].id}`);
    expect(full.events.filter((e: number[]) => e[1] === 1)).toHaveLength(11);
    expect(full.result.notes[5]).toMatchObject({ judgment: 'verpasst' });
    expect(Math.abs(full.result.notes[5].delta - 260)).toBeLessThan(15);
    expect(full.result.notes[7]).toMatchObject({ judgment: 'verpasst', errorClass: 'other', playedPitches: [61] });
    expect(await page.getByTestId('history').locator('tbody tr').count()).toBeGreaterThanOrEqual(4);
  });

  it('climbs the tempo ladder without jumps: two stars for the 80 % step, three only with a second day (C1)', async () => {
    const page = nb.page;
    // a short, fast custom piece keeps the runs brief (also covers the custom-piece editor)
    await page.goto(`${server.url}/stuecke`);
    await page.getByTestId('new-piece').click();
    await page.locator('#piece-title').fill('E2E Leiter');
    await page.locator('#piece-source').fill("tempo: 200\nR: c'4 d' e' | f'1");
    expect(await page.getByTestId('parse-error').textContent()).toContain('Takt 1');
    await page.locator('#piece-source').fill("tempo: 200\nR: c'4-1 d' e' f' | g'2 e'2 |\nL: c1-5 | g,2 c2 |");
    await page.getByTestId('save-piece').click();
    await page.locator('[data-score="eigen-e2e-leiter"]').waitFor();
    const state0 = await api(nb, '/state');
    const score: Score = state0.customScores.find((c: any) => c.id === 'eigen-e2e-leiter').score;
    expect(state0.milestones.map((m: any) => m.id)).toContain('eigenes-stueck');
    const open = async (query: string) => {
      await page.goto(`${server.url}/ueben/eigen-e2e-leiter?${query}`);
      await scoreReady(page);
    };

    await open('modus=spiel');
    expect(await page.getByTestId('tempo-value').textContent()).toBe('60 %');
    expect(await page.getByTestId('ladder').getAttribute('data-step')).toBe('60');

    // the first clean run with metronome also earns the first star: the notes are evidently learned
    const r1 = await playRun(nb, score);
    expect(r1).toMatchObject({ clean: true, ladderStep: 60, streak: 1, stars: 1 });
    // an unclean run in between resets the streak: three in a row are required
    const bad = await playRun(nb, score, { skip: (_n, i) => i === 3 });
    expect(bad).toMatchObject({ clean: false, streak: 0, ladderStep: 60 });
    expect((await playRun(nb, score)).streak).toBe(1);
    expect((await playRun(nb, score)).streak).toBe(2);
    const r3 = await playRun(nb, score);
    expect(r3).toMatchObject({ clean: true, ladderStep: 70, streak: 0, stars: 1 });
    expect(await waitAttr(page, 'ladder', 'data-step', (v) => v === '70')).toBe('70');
    await page.getByTestId('toast-success').filter({ hasText: 'nächste Stufe frei' }).first().waitFor();

    // playing faster than the step skips nothing: 100 % counts as one clean run of the 70 % step
    await open('modus=spiel&tempo=100');
    const fast = await playRun(nb, score);
    expect(fast).toMatchObject({ clean: true, stars: 1, ladderStep: 70, streak: 1 });
    expect(fast.events).toEqual(['cleanRun']);
    expect((await playRun(nb, score)).streak).toBe(2);
    expect(await playRun(nb, score)).toMatchObject({ ladderStep: 80, streak: 0, stars: 1 });

    // from the 80 % step on, a clean run with note names does not count
    await openPracticeOptions(page);
    await page.getByTestId('toggle-names').check();
    const named = await playRun(nb, score);
    expect(named).toMatchObject({ clean: true, names: true, ladderStep: 80, streak: 0, stars: 1 });
    expect(named.events).toContain('namesBlocked');
    expect(await page.getByTestId('next-step').textContent()).toContain('nur ohne Notennamen');
    await openPracticeOptions(page);
    await page.getByTestId('toggle-names').uncheck();
    expect((await playRun(nb, score)).streak).toBe(1);
    expect((await playRun(nb, score)).streak).toBe(2);
    // the second star: the 80 % step is completed
    const two = await playRun(nb, score);
    expect(two).toMatchObject({ stars: 2, ladderStep: 90, streak: 0, names: false });
    expect(two.events).toEqual(expect.arrayContaining(['star2', 'ladderUp']));
    for (let i = 0; i < 3; i++) await playRun(nb, score);
    expect(await waitAttr(page, 'ladder', 'data-step', (v) => v === '100')).toBe('100');
    await playRun(nb, score);
    await playRun(nb, score);
    // the whole ladder on one day: complete, but the third star needs a second day
    const done = await playRun(nb, score);
    expect(done).toMatchObject({ clean: true, stars: 2, ladderStep: 100, streak: 3 });
    expect(done.events).toEqual(expect.arrayContaining(['ladderDone', 'star3Pending']));
    expect(await page.getByTestId('next-step').textContent()).toContain('an einem anderen Tag');
    expect(await page.locator('.practice-status .stars').getAttribute('data-stars')).toBe('2');
    expect((await playRun(nb, score)).stars).toBe(2);

    // "tomorrow": one clean run at 100 % proves that it stuck (the server accepts the client's next local day)
    const tomorrow = await api(nb, '/attempts', { method: 'POST', data: { ...playPayload(score, { tempoPct: 100 }), day: addDays(localDay(), 1) } });
    expect(tomorrow.progress.stars).toBe(3);
    expect(tomorrow.events).toEqual(expect.arrayContaining(['star3']));
    await page.reload();
    await scoreReady(page);
    expect(await page.locator('.practice-status .stars').getAttribute('data-stars')).toBe('3');
  }, 300_000);

  it('lets a loop climb its own small ladder until the passage sits (C9)', async () => {
    const page = nb.page;
    const score = getScore('u4-haenschen')!; // two hands, 8 measures, on its first ladder step
    await page.goto(`${server.url}/ueben/u4-haenschen?modus=spiel&von=3&bis=4&haende=R`);
    await scoreReady(page);
    // the link opens exactly the passage: measures 3–4, right hand
    expect(await page.getByTestId('from-measure').inputValue()).toBe('2');
    expect(await page.getByTestId('to-measure').inputValue()).toBe('3');
    expect(await page.locator('[data-testid="hands"] button[aria-pressed="true"]').getAttribute('data-value')).toBe('R');
    const info = page.getByTestId('passage-info');
    expect(await info.getAttribute('data-step')).toBe('60');
    expect(await info.getAttribute('data-streak')).toBe('0');
    expect(await info.textContent()).toContain('rechte Hand, Takt 3–4');
    const sel = { hands: 'R' as const, fromMeasure: 2, toMeasure: 3 };
    const first = await playRun(nb, score, sel);
    expect(first).toMatchObject({ clean: true, stars: 0, streak: 0 }); // nothing for the whole piece
    await waitAttr(page, 'passage-info', 'data-streak', (v) => v === '1');
    expect(await page.getByTestId('passage-result').textContent()).toContain('Drei in Folge');
    await playRun(nb, score, sel);
    const third = await playRun(nb, score, sel);
    expect(third.events).toEqual(['passageUp', 'passageReady']);
    expect(await page.getByTestId('passage-result').textContent()).toContain('Die Passage sitzt');
    await page.getByTestId('toast-success').filter({ hasText: 'Die Passage sitzt' }).first().waitFor();
    await waitAttr(page, 'passage-info', 'data-step', (v) => v === '70');
    expect(await info.getAttribute('data-sits')).toBe('true');
    const st = await api(nb, '/state');
    expect(st.pieces['u4-haenschen']).toMatchObject({ stars: 0, ladderIdx: 0, cleanStreak: 0 });
    expect(st.pieces['u4-haenschen'].passages['R|2-3']).toMatchObject({ ladderIdx: 1, cleanStreak: 0, plays: 3 });
    const { attempts } = await api<{ attempts: any[] }>(nb, '/attempts?scoreId=u4-haenschen');
    expect(attempts.map((a) => a.passage)).toEqual(['R|2-3', 'R|2-3', 'R|2-3']);
  }, 180_000);

  it('opens the practice page the way a plan block says: review without aids, challenge as a small portion (C4)', async () => {
    const page = nb.page;
    // review link: play mode at the given tempo, note names and key marking really off
    await page.goto(`${server.url}/ueben/u4-haenschen?modus=spiel&tempo=60&hilfen=aus`);
    await scoreReady(page);
    expect(await page.getByTestId('practice').getAttribute('data-mode')).toBe('play');
    expect(await page.getByTestId('toggle-names').isChecked()).toBe(false);
    expect(await page.getByTestId('toggle-keys').isChecked()).toBe(false);
    expect(await page.getByTestId('aids-off').textContent()).toContain('ohne Hilfen');
    // without the parameter a piece that is still new shows its aids
    await page.goto(`${server.url}/ueben/u4-jakob`);
    await scoreReady(page);
    expect(await page.getByTestId('toggle-names').isChecked()).toBe(true);
    // challenge link: learn mode, right hand, first four measures
    await page.goto(`${server.url}/ueben/u16-elise?modus=lern&von=1&bis=4&haende=R`);
    await scoreReady(page);
    expect(await page.getByTestId('practice').getAttribute('data-mode')).toBe('learn');
    expect(await page.getByTestId('from-measure').inputValue()).toBe('0');
    expect(await page.getByTestId('to-measure').inputValue()).toBe('3');
    expect(await page.locator('[data-testid="hands"] button[aria-pressed="true"]').getAttribute('data-value')).toBe('R');
  });

  it('works without a piano: on-screen keyboard and computer keyboard produce the same events', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u1-puls-viertel`);
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    const key = page.locator('[data-testid="keyboard"] [data-pitch="60"]');
    // unit 1 comes before reading: the next key is marked at once, and that does not cost the star
    await page.locator('[data-testid="keyboard"] .hint-next[data-pitch="60"]').first().waitFor({ timeout: 1000 });
    // ten times c¹: five clicks on the screen keyboard …
    for (let i = 0; i < 5; i++) {
      await key.click();
      await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
    }
    // … one octave shift that produces a wrong note (c² instead of c¹) and back again …
    await page.keyboard.press('KeyX');
    await page.keyboard.press('KeyA');
    await waitAttr(page, 'learn-progress', 'data-wrong', (v) => v === '1');
    await page.keyboard.press('KeyZ');
    // … and five times the computer key "A"
    for (let i = 5; i < 10; i++) {
      await page.keyboard.press('KeyA');
      if (i < 9) await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
    }
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
    const r = page.getByTestId('result');
    expect(await r.getAttribute('data-clean')).toBe('true');
    expect(await r.getAttribute('data-wrong')).toBe('1');
    expect(await r.getAttribute('data-stars')).toBe('1');
    expect(await r.getAttribute('data-hints')).toBe('10');
    const { attempts } = await api<{ attempts: any[] }>(nb, '/attempts?scoreId=u1-puls-viertel');
    expect(attempts[0].aids).toMatchObject({ keyHighlight: true, hintDelayMs: 0, hintsShown: 10 });
    const full = await api(nb, `/attempts/${attempts[0].id}`);
    expect(full.events.filter((e: number[]) => e[1] === 1).map((e: number[]) => e[2])).toEqual([60, 60, 60, 60, 60, 72, 60, 60, 60, 60, 60]);
  });

  it('generates the daily plan without a teacher and ticks finished blocks', async () => {
    const page = nb.page;
    expect(await api(nb, '/teacher/status')).toMatchObject({ mode: 'aus', enabled: false });
    await page.goto(server.url);
    await waitAttr(page, 'plan', 'data-source', (v) => v === 'auto');
    const items = page.getByTestId('plan-item');
    // the plan of the first day (created on the first visit): the lesson, nothing else – no warm-up with an exercise
    // nobody has explained yet and no trainer before its lesson (the reading drill above was opened with
    // 'Trotzdem öffnen'; that does not put it into the plan)
    const kinds = await items.evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
    // (two short new exercises on the first day: the first units move quickly while everything is clean)
    expect(kinds).toEqual(['new', 'new']);
    expect(await page.locator('[data-testid="plan-item"][data-ref^="drill:"]').count()).toBe(0);
    const minutes = await items.evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-minutes'))));
    expect(Math.min(...minutes)).toBeGreaterThanOrEqual(4);
    expect(minutes.reduce((s, m) => s + m, 0)).toBe(20);
    expect(await page.locator('[data-testid="plan-item"][data-kind="new"]').first().getAttribute('data-link')).toBe('/lernpfad/u1-haltung');
    expect(await page.locator('[data-testid="plan-item"][data-kind="new"]').first().textContent()).toContain('Lies zuerst den Text');
    expect(await page.locator('[data-testid="plan-item"][data-kind="new"]').nth(1).getAttribute('data-link')).toBe('/lernpfad/u1-schwarze-tasten');
    expect(await page.locator('[data-testid="plan-item"][data-kind="new"]').nth(1).getByTestId('plan-reason').textContent()).toMatch(/kurz.*sauber abgeschlossen/);
    expect(await page.getByTestId('continue').getAttribute('href')).toBe('/lernpfad/u1-haltung');
    expect(await page.getByTestId('plan').textContent()).toContain('automatisch zusammengestellt');
    // trust: the first practice day is no "pause yesterday", it counts at once, and one day is "1 Übetag"
    expect(await page.getByTestId('mascot-line').textContent()).not.toMatch(/Pause|Ruhetage/);
    expect(await page.getByTestId('streak').getAttribute('data-practised-today')).toBe('true');
    // (two days: today and the simulated "tomorrow" of the ladder test)
    expect(await page.getByTestId('streak').getAttribute('data-total-days')).toBe('2');
    expect(await page.getByTestId('streak').textContent()).toContain("2 Übetage ·");
    expect(await page.getByTestId('streak').textContent()).not.toMatch(/\b1 (Übetage|Minuten)\b/);
    expect(await page.getByTestId('streak').textContent()).toContain('aktive Übezeit');
    expect(await page.getByTestId('mascot-line').textContent()).toMatch(/\S{3,}/);
    expect(Number(await page.getByTestId('streak').getAttribute('data-total-minutes'))).toBeGreaterThanOrEqual(1);

    // manual tick survives a reload
    const lesson = page.locator('[data-testid="plan-item"][data-kind="new"]').first();
    await lesson.locator('input[type="checkbox"]').click(); // controlled checkbox: the state follows the server answer
    await waitAttr(page, 'plan', 'data-done', (v) => Number(v) >= 1);
    await page.reload();
    await page.locator('[data-testid="plan-item"][data-kind="new"][data-done="true"]').first().waitFor();

    // A regenerated plan reacts to what was practised. Several pieces were started today and are not secure yet
    // (stars from learn mode, no clean run with metronome): new material pauses, and the plan says why.
    await page.getByRole('button', { name: 'Neu erstellen' }).click();
    await page.locator('[data-testid="plan-item"][data-kind="piece"]').first().waitFor();
    const regen = await api(nb, '/plan');
    expect(regen.items.length).toBeLessThanOrEqual(4);
    expect(Math.min(...regen.items.map((i: any) => i.minutes))).toBeGreaterThanOrEqual(4);
    expect(regen.items.reduce((s: number, i: any) => s + i.minutes, 0)).toBe(20);
    expect(regen.items.some((i: any) => i.kind === 'new' && i.targetScoreId)).toBe(false);
    expect(await page.getByTestId('plan-notes').textContent()).toMatch(/Heute nichts Neues: \d+ Stücke sind noch nicht sicher/);
    // two pieces run side by side, each opening in the mode and tempo the block names
    const pieces = regen.items.filter((i: any) => i.kind === 'piece');
    expect(pieces).toHaveLength(2);
    const links = await page.locator('[data-testid="plan-item"][data-kind="piece"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-link')));
    expect(links).toEqual(pieces.map((p: any) => `/ueben/${p.ref.id}?modus=${p.mode === 'play' ? `spiel&tempo=${p.tempoPct}` : 'lern'}`));
    const review = regen.items.find((i: any) => i.kind === 'review');
    if (review) {
      expect(regen.items.at(-1).kind).toBe('review');
      expect(review.tempoPct ?? 60).toBeLessThanOrEqual(100);
      expect(await page.locator('[data-testid="plan-item"][data-kind="review"]').getAttribute('data-link')).toContain('hilfen=aus');
    }

    // the teacher page explains itself instead of failing
    await page.goto(`${server.url}/lehrer`);
    await page.getByText('Der Lehrer ist nicht eingerichtet').waitFor();
    expect(await page.getByTestId('evaluate').isDisabled()).toBe(true);
  });

  it('keeps all progress on the server: a second notebook sees the same state after reload', async () => {
    const second = await openNotebook(server.url, { sub: SUB, name: 'Emu Tester' }, { viewport: { width: 1024, height: 768 } });
    try {
      const p2 = second.page;
      await p2.goto(`${server.url}/fortschritt`);
      await p2.getByTestId('progress-pieces').waitFor();
      expect(await p2.locator('[data-testid="progress-pieces"] [data-score="eigen-e2e-leiter"]').getAttribute('data-stars')).toBe('3');
      expect(await p2.locator('[data-testid="progress-pieces"] [data-score="u2-treppauf"]').getAttribute('data-stars')).toBe('1');
      expect(await p2.locator('[data-testid="progress-pieces"] [data-score="u1-puls-viertel"]').getAttribute('data-stars')).toBe('1');
      for (const id of ['kalibriert', 'erster-ton', 'erster-stern', 'erster-sauberer-durchlauf', 'zieltempo', 'tempo-leiter', 'eigenes-stueck']) {
        expect(await p2.locator(`[data-milestone="${id}"]`).getAttribute('data-earned'), id).toBe('true');
      }
      expect(Number(await p2.getByTestId('stat-stars').locator('strong').textContent())).toBeGreaterThanOrEqual(6);

      await p2.goto(`${server.url}/ueben/eigen-e2e-leiter`);
      await p2.getByTestId('history').waitFor();
      // the short guide is open on the very first visit of the practice page and collapsed from then on (C8)
      const guide = p2.getByTestId('quick-guide');
      expect(await guide.getAttribute('data-open')).toBe('true');
      for (const word of ['Lernen', 'Spielen', 'Ziffern 1–5', 'Tempo-Leiter', 'Schleife', 'Vorspielen', 'Schlägen pro Minute']) expect(await guide.textContent()).toContain(word);
      await p2.reload();
      await p2.getByTestId('history').waitFor();
      expect(await p2.getByTestId('quick-guide').getAttribute('data-open')).toBe('false');
      expect(await p2.getByTestId('quick-guide-close').isVisible()).toBe(false);
      await p2.getByTestId('quick-guide').locator('summary').click();
      await p2.getByTestId('quick-guide-close').waitFor();
      expect(await p2.getByTestId('ladder').getAttribute('data-step')).toBe('100');
      expect(await p2.getByTestId('history').locator('tbody tr').count()).toBe(12);
    } finally {
      await second.close();
    }

    const third = await openNotebook(server.url, { sub: SUB, name: 'Emu Tester' }, { midi: false });
    try {
      const p3 = third.page;
      await p3.goto(server.url);
      await p3.getByTestId('today').waitFor();
      expect(Number(await p3.getByTestId('streak').getAttribute('data-total-minutes'))).toBeGreaterThanOrEqual(1);
      await p3.getByTestId('plan-notes').waitFor();
      expect(await p3.getByTestId('plan-notes').textContent()).toContain('Heute nichts Neues');
      await p3.goto(`${server.url}/trainer`);
      // the trainer overview knows whether the reading trainer is open yet
      expect(await p3.getByTestId('tile-noten').textContent()).toMatch(/Stufe 1\/7|wird freigeschaltet mit Lektion/);
      const cards = (await api<{ cards: any[] }>(third, '/srs')).cards;
      expect(cards.reduce((s, c) => s + c.seen, 0)).toBe(10);
      await p3.reload();
      await p3.getByTestId('tile-noten').waitFor();
      // a different user sees nothing of this
      const stranger = await openNotebook(server.url, { sub: `other-${randomUUID()}` }, { midi: false });
      try {
        const s = await api(stranger, '/state');
        expect(s.pieces).toEqual({});
        expect(s.milestones).toEqual([]);
      } finally {
        await stranger.close();
      }
    } finally {
      await third.close();
    }

    // and the first notebook still agrees after a reload
    await nb.page.goto(`${server.url}/fortschritt`);
    await nb.page.reload();
    expect(await nb.page.locator('[data-testid="progress-pieces"] [data-score="eigen-e2e-leiter"]').getAttribute('data-stars')).toBe('3');
    expect(server.logs.filter((l) => l.includes('PAGEERROR'))).toEqual([]);
  });

  it('names measures as printed when the piece has repeats: result, problem measures, loop and history', async () => {
    const page = nb.page;
    // written: | 1 :| with first and second ending → played 1 2 1 3
    const created = await api<{ id: string; score: Score }>(nb, '/scores', {
      method: 'POST', data: { title: 'E2E Wiederholung', source: "tempo: 60\nR: |: c'4-1 d' e' f' | [1 g'2-5 e'2 :| [2 g'2 c'2 |" },
    });
    const score = created.score;
    expect(score.repeats!.order).toEqual([0, 1, 0, 2]);
    await page.goto(`${server.url}/ueben/${created.id}?modus=spiel&tempo=100`);
    await scoreReady(page);
    // a wrong key instead of the second note of the repeat (played measure 3, printed measure 1)
    const r = await playRun(nb, score, { replacePitch: (n) => (n.measure === 2 && n.start === 9 ? 63 : undefined) });
    expect(r).toMatchObject({ clean: false, wrong: 1, verpasst: 1 });
    const text = (await page.getByTestId('result').textContent())!;
    expect(text).toContain('(Takt 1 (Wdh.))');
    expect(text).not.toContain('Takt 3)');
    const problem = page.getByTestId('problem-measure');
    expect(await problem.allTextContents()).toEqual(['Takt 1 (Wdh.) üben']);
    // the button loops the played measure; the loop is labelled as printed
    await problem.click();
    expect(await page.getByTestId('from-measure').inputValue()).toBe('2');
    expect(await page.getByTestId('to-measure').inputValue()).toBe('2');
    expect(await page.getByTestId('from-measure').locator('option:checked').textContent()).toBe('1 (Wdh.)');
    expect(await page.getByTestId('passage-info').textContent()).toContain('Takt 1 (Wdh.)');
    const loop = await playRun(nb, score, { hands: 'both', fromMeasure: 2, toMeasure: 2 });
    expect(loop).toMatchObject({ clean: true, wrong: 0 });

    // stored: the played range on the attempt, the printed measure on every note
    const { attempts } = await api<{ attempts: any[] }>(nb, `/attempts?scoreId=${created.id}`);
    expect(attempts[0]).toMatchObject({ full: false, fromMeasure: 2, toMeasure: 2, passage: 'both|2-2' });
    const full = await api<{ result: { measures: { measure: number; written: number }[] } }>(nb, `/attempts/${attempts[1].id}`);
    expect(full.result.measures.map((m) => [m.measure, m.written])).toEqual([[0, 0], [1, 1], [2, 0], [3, 2]]);
    expect(server.logs.filter((l) => l.includes('PAGEERROR'))).toEqual([]);
  });
});
