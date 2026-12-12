// The guided flow of the practice page with the MIDI keyboard emulator: one sentence says what to do now,
// options wait behind a button, a result leads on with buttons (learn → play with metronome), and a piece that
// is evidently played from memory brings a gentle suggestion to read (aids off, trainers).

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import { buildEvents } from '../../src/shared/score';
import { learnPayload } from '../helpers';
import { MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, openPracticeOptions, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const scoreReady = (page: Notebook['page']) => page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();

/** A learn run of the whole piece, without mistakes, as fast as the app follows. */
async function learnRun(page: Notebook['page'], scoreId: string, opts: { start?: boolean } = {}) {
  const events = buildEvents(getScore(scoreId)!);
  if (opts.start !== false) await page.getByTestId('start').click();
  await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
  for (let i = 0; i < events.length; i++) {
    for (const n of events[i].notes) emu.noteOn(n.pitch, 70);
    if (i < events.length - 1) await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
    for (const n of events[i].notes) emu.noteOff(n.pitch);
  }
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
}

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 31 }).open();
  nb = await openNotebook(server.url, { sub: `flow-${randomUUID()}`, name: 'Flow' }, { viewport: { width: 1280, height: 800 } });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
  const errors = server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? [];
  expect(errors).toEqual([]);
});

describe('practice flow', () => {
  it('says what to do now, keeps the options tucked away and leads from learning to playing', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u2-lamm`);
    await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
    await scoreReady(page);

    const now = page.getByTestId('practice-now');
    expect(await now.getAttribute('data-key')).toBe('nowLearnFirst');
    expect(await now.textContent()).toContain('Note lesen, Taste suchen, spielen');
    // one primary action; tempo, bars and aids behind "Optionen"
    expect(await page.locator('.practice .controls .btn.primary:visible').count()).toBe(1);
    expect(await page.getByTestId('tempo').isVisible()).toBe(false);
    expect(await page.getByTestId('toggle-names').isVisible()).toBe(false);
    await page.getByTestId('controls-more').click();
    expect(await page.getByTestId('tempo').isVisible()).toBe(true);
    await page.getByTestId('controls-more').click();

    await learnRun(page, 'u2-lamm');
    const primary = page.locator('[data-testid="result-actions"] [data-primary="true"]');
    expect(await primary.getAttribute('data-testid')).toBe('result-action-play');
    expect(await primary.textContent()).toBe('Jetzt spielen mit Metronom (60 %)');
    expect(await page.getByTestId('result-action-again').textContent()).toBe('Nochmal');
    expect(await page.getByTestId('result-action-plan').getAttribute('href')).toBe('/');

    // one click: play mode at the ladder step, the count-in runs
    await primary.click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'countin' || v === 'running');
    expect(await page.getByTestId('practice').getAttribute('data-mode')).toBe('play');
    expect(await page.getByTestId('tempo-value').textContent()).toBe('60 %');
    expect(await page.getByTestId('practice-now').count()).toBe(0); // during a run only stop and focus
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    expect(await page.getByTestId('practice-now').getAttribute('data-key')).toBe('nowPlay');
    expect(await page.getByTestId('practice-now').textContent()).toContain('Spiel mit Metronom bei 60 %');
  });

  it('suggests reading when a piece is played from memory, without touching the progress', async () => {
    const page = nb.page;
    // fluent, clean learn runs yesterday (7 s for 10 grips): the hands know the way
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    for (let i = 0; i < 3; i++) {
      const r = await page.request.post(`${server.url}/api/attempts`, { data: learnPayload('u1-finger-rechts', 0, { durationMs: 7000 }) as never, headers: { 'x-local-day': yesterday } });
      expect(r.ok()).toBe(true);
    }
    const before = (await (await page.request.get(`${server.url}/api/state`)).json()).pieces['u1-finger-rechts'];

    await page.goto(`${server.url}/ueben/u1-finger-rechts?modus=lern`);
    await scoreReady(page);
    await learnRun(page, 'u1-finger-rechts');
    const nudge = page.getByTestId('memorized-nudge');
    await nudge.waitFor();
    expect(await nudge.textContent()).toContain('auswendig');
    expect(await page.getByTestId('memorized-reading').getAttribute('href')).toBe('/trainer/noten');
    expect(await page.getByTestId('memorized-sightread').getAttribute('href')).toBe('/trainer/blattspiel');

    // aids off: the key marking (always on in unit 1) and the note names go off for the next run
    expect(await page.getByTestId('toggle-keys').isChecked()).toBe(true);
    await page.getByTestId('memorized-aids-off').click();
    expect(await page.getByTestId('toggle-keys').isChecked()).toBe(false);
    expect(await page.getByTestId('toggle-names').isChecked()).toBe(false);

    // the suggestion is only a hint: the stored progress is the same as after any learn run
    const after = (await (await page.request.get(`${server.url}/api/state`)).json()).pieces['u1-finger-rechts'];
    expect(after.stars).toBeGreaterThanOrEqual(before.stars);
    expect(after.learnRuns).toBe(before.learnRuns + 1);

    // "don't show again" is remembered for this piece
    await page.getByTestId('memorized-hide').click();
    expect(await nudge.count()).toBe(0);
    await page.reload();
    await scoreReady(page);
    await learnRun(page, 'u1-finger-rechts');
    await sleep(300);
    expect(await page.getByTestId('memorized-nudge').count()).toBe(0);
  });

  it('a fresh piece is not called memorized', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u1-weisse-tasten?modus=lern`);
    await scoreReady(page);
    await learnRun(page, 'u1-weisse-tasten');
    await sleep(300);
    expect(await page.getByTestId('memorized-nudge').count()).toBe(0);
  });

  it('"Repeat" starts no run after the page was left in the pause between two passes', async () => {
    const page = nb.page;
    const count = async () => ((await (await page.request.get(`${server.url}/api/attempts?scoreId=u2-lamm&limit=200`)).json()).attempts as unknown[]).length;
    const before = await count();
    // one bar at 150 %: a pass of a few seconds that ends by itself (nothing is played)
    const res = await page.goto(`${server.url}/ueben/u2-lamm?modus=spiel&bars=1&tempo=150`);
    // the SPA comes with its security headers (the harness fails the run on any CSP violation)
    expect(res!.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res!.headers()['x-content-type-options']).toBe('nosniff');
    expect(res!.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
    await scoreReady(page);
    await openPracticeOptions(page);
    await page.getByTestId('toggle-repeat').check();
    await page.getByTestId('start').click();
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
    // "Repeat" works: the next pass starts by itself …
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'countin' || v === 'running');
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
    expect(await count()).toBe(before + 2);
    // … and leaving the page in the pause before the third one ends it: no ghost run, no attempt nobody played
    await page.locator('.topnav a[href="/stuecke"]').click();
    await page.waitForURL(/\/stuecke$/);
    await sleep(7000);
    expect(await count()).toBe(before + 2);
    expect(nb.cspViolations).toEqual([]);
  });

  it('"Repeat" in learn mode: a finished run starts the next one, leaving the page in the pause starts nothing', async () => {
    const page = nb.page;
    const scoreId = 'u1-finger-rechts';
    const count = async () => ((await (await page.request.get(`${server.url}/api/attempts?scoreId=${scoreId}&limit=200`)).json()).attempts as unknown[]).length;
    const before = await count();
    await page.goto(`${server.url}/ueben/${scoreId}?modus=lern`);
    await scoreReady(page);
    await openPracticeOptions(page);
    await page.getByTestId('toggle-repeat').check();
    await page.getByTestId('controls-more').click();
    await learnRun(page, scoreId);
    // the next learn run starts by itself, from the first grip
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    expect(await page.getByTestId('learn-progress').getAttribute('data-index')).toBe('0');
    await learnRun(page, scoreId, { start: false });
    expect(await count()).toBe(before + 2);
    // leave in the pause before the third run
    await page.locator('.topnav a[href="/stuecke"]').click();
    await page.waitForURL(/\/stuecke$/);
    await sleep(2500);
    // a run started behind the learner's back would take these notes and record them
    for (const ev of buildEvents(getScore(scoreId)!)) {
      for (const n of ev.notes) emu.noteOn(n.pitch, 70);
      await sleep(120);
      for (const n of ev.notes) emu.noteOff(n.pitch);
      await sleep(60);
    }
    await sleep(1500);
    expect(await count()).toBe(before + 2);
  });

  it('phones show the sentence above the music, not in the dock', async () => {
    const phone = await openNotebook(server.url, { sub: `flow-phone-${randomUUID()}`, name: 'Phone' }, { viewport: { width: 412, height: 860 }, mobile: true });
    try {
      const page = phone.page;
      await page.goto(`${server.url}/ueben/u2-lamm`);
      await scoreReady(page);
      expect(await page.getByTestId('practice-now').isVisible()).toBe(false);
      const top = page.getByTestId('practice-now-top');
      expect(await top.isVisible()).toBe(true);
      const t = (await top.boundingBox())!;
      const s = (await page.locator('.practice .score-card').boundingBox())!;
      expect(t.y + t.height).toBeLessThanOrEqual(s.y);
      expect(s.y).toBeLessThan(860 * 0.3);
    } finally {
      await phone.close();
    }
  });
});
