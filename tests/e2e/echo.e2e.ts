// Echo ("Vor- und Nachspielen") end to end with the MIDI keyboard emulator: the app plays a chunk, the emulator
// plays it back in the learner's turn (in time with the app's continuous metronome); a right chunk leads on, a
// wrong one comes again; the final pass over the whole selection; the run is stored as practice and the ladder and
// stars stay as they were. Stop, Escape, holding the leader and leaving the page end a run without stray timers.
//
// ECHO_SHOTS=<dir> also writes screenshots (1280×720 and 390×844, with the 3D hands): the app's turn, the learner's
// turn and the result.

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { getScore } from '../../src/shared/curriculum';
import { selectNotes } from '../../src/shared/score';
import { MidiKeyboardEmulator, nowEpoch } from '../../tools/midi-keyboard-emulator';
import { playPayload } from '../helpers';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const SHOTS = process.env.ECHO_SHOTS;
const SCORE = 'u2-lamm';
const score = getScore(SCORE)!;
const A0 = 21;
const H0 = 23;

const api = async <T = any>(n: Notebook, p: string): Promise<T> => {
  const res = await n.page.request.get(`${server.url}/api${p}`);
  if (!res.ok()) throw new Error(`${p}: HTTP ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
};
const echoRuns = async (n: Notebook) => (await api(n, `/echo-runs?scoreId=${SCORE}&limit=200`)).runs as { completed: boolean; finalRight: boolean | null; chunks: { from: number; to: number; tries: number; right: boolean }[] }[];
const attempts = async (n: Notebook) => (await api(n, `/attempts?scoreId=${SCORE}&limit=200`)).attempts.length as number;

/** The practice page in echo mode on bars `bars` at `tempo` %, chunks of `chunk` bars. */
async function openEcho(page: Page, opts: { bars?: string; tempo?: number; chunk?: 1 | 2 } = {}) {
  await page.goto(`${server.url}/ueben/${SCORE}?bars=${opts.bars ?? '1-3'}&tempo=${opts.tempo ?? 120}`);
  await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
  await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
  await page.locator('[data-testid="mode"] [data-value="echo"]').click();
  // phones: the chunk length waits behind "Optionen" like tempo and bars
  const hidden = !(await page.getByTestId('echo-chunk').isVisible());
  if (hidden) await page.getByTestId('controls-more').click();
  await page.locator(`[data-testid="echo-chunk"] [data-value="${opts.chunk ?? 1}"]`).click();
  if (hidden) await page.getByTestId('controls-more').click();
  expect(await page.getByTestId('start').textContent()).toBe('Vor- und Nachspielen starten');
}

const attr = (page: Page, name: string) => page.getByTestId('practice').getAttribute(`data-echo-${name}`);

/**
 * Play the learner's turns as they come, until the run ends. `turn(i, from, to, final)` may change how the i-th turn
 * is played (skip a note: a wrong turn). Returns the turns played.
 */
async function playTurns(page: Page, opts: { skipIn?: (i: number, from: number, to: number, final: boolean) => number | null; maxTurns?: number; onTurn?: (i: number) => Promise<void> } = {}) {
  const played: { from: number; to: number; final: boolean; attempt: number }[] = [];
  let lastEpoch = '';
  const deadline = Date.now() + 110_000;
  for (;;) {
    if (Date.now() > deadline) throw new Error('echo run did not end');
    if ((await page.getByTestId('practice').getAttribute('data-phase')) === 'idle') break;
    const epoch = (await attr(page, 'user-epoch')) ?? '';
    if (!epoch || epoch === lastEpoch) {
      await sleep(30);
      continue;
    }
    lastEpoch = epoch;
    const from = Number(await attr(page, 'from'));
    const to = Number(await attr(page, 'to'));
    const final = (await attr(page, 'final')) === 'true';
    const attempt = Number(await attr(page, 'attempt'));
    const i = played.length;
    played.push({ from, to, final, attempt });
    expect(Number(epoch)).toBeGreaterThan(nowEpoch()); // the learner's turn lies ahead: announced during the app's turn
    const skip = opts.skipIn?.(i, from, to, final) ?? null;
    const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
    if (opts.onTurn) void opts.onTurn(i);
    await emu.playScore(score, { bpm: 60_000 / beatMs, fromMeasure: from, toMeasure: to, startAt: Number(epoch), skip: skip === null ? undefined : (_n, k) => k === skip });
    if (opts.maxTurns && played.length >= opts.maxTurns) break;
  }
  return played;
}

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name) });
};

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 53 }).open();
  nb = await openNotebook(server.url, { sub: `echo-${randomUUID()}`, name: 'Echo' }, { viewport: { width: 1280, height: 720 } });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
  const errors = server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? [];
  expect(errors).toEqual([]);
});

describe('echo ("Vor- und Nachspielen")', () => {
  it('plays chunk by chunk, repeats a wrong chunk, ends with the whole passage – and leaves the ladder and stars alone', async () => {
    const page = nb.page;
    // a clean play run first, so that there is progress to keep
    const first = await page.request.post(`${server.url}/api/attempts`, { data: playPayload(SCORE, { tempoPct: 60 }) as never });
    expect(first.ok()).toBe(true);
    await openEcho(page);
    const stateBefore = JSON.stringify((await api(nb, '/state')).pieces[SCORE] ?? null);
    const attemptsBefore = await attempts(nb);

    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'echo');
    // the count-in bar, then the app's turn: the music and the bar say "Hör zu"
    await waitAttr(page, 'practice', 'data-echo-turn', (v) => v === 'app', 10_000);
    expect(await page.getByTestId('echo-turn').textContent()).toBe('Hör zu');
    expect(await page.getByTestId('echo-badge').textContent()).toBe('Hör zu');
    expect(await page.getByTestId('stop').isVisible()).toBe(true);

    const turns = await playTurns(page, { skipIn: (i) => (i === 0 ? 1 : null) });
    // bar 1 twice (the first try missed a note), then bars 2 and 3, then all three bars in one go
    expect(turns).toEqual([
      { from: 0, to: 0, final: false, attempt: 1 },
      { from: 0, to: 0, final: false, attempt: 2 },
      { from: 1, to: 1, final: false, attempt: 1 },
      { from: 2, to: 2, final: false, attempt: 1 },
      { from: 0, to: 2, final: true, attempt: 1 },
    ]);
    const result = page.getByTestId('echo-result');
    await waitAttr(page, 'echo-result', 'data-saved', (v) => v === 'true');
    expect(await result.getAttribute('data-completed')).toBe('true');
    expect(await result.getAttribute('data-final-right')).toBe('true');
    expect(await result.getAttribute('data-repeated')).toBe('1');
    expect(await result.getAttribute('data-chunks')).toBe('0-0:2:1 1-1:1:1 2-2:1:1');
    expect(await page.getByTestId('echo-chunks').textContent()).toContain('Takt 1: nach 2 Versuchen');
    // the final pass is on the music: every note of the selection marked as hit
    const marked = await page.locator('.score-view .mark-perfekt, .score-view .mark-gut, .score-view .mark-ok').count();
    expect(marked).toBeGreaterThan(0);

    // stored as an echo run; not an attempt, and the progress of the piece is exactly as before
    const runs = await echoRuns(nb);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ completed: true, finalRight: true });
    expect(runs[0].chunks.map((c) => c.tries)).toEqual([2, 1, 1]);
    expect(await attempts(nb)).toBe(attemptsBefore);
    expect(JSON.stringify((await api(nb, '/state')).pieces[SCORE] ?? null)).toBe(stateBefore);
  });

  it('Stop ends a run (what was played counts as practice time), Escape too; nothing runs on afterwards', async () => {
    const page = nb.page;
    await openEcho(page, { bars: '1-2' });
    const before = (await echoRuns(nb)).length;
    await page.getByTestId('start').click();
    // the first chunk right, then stop during the next app turn
    await playTurns(page, { maxTurns: 1 });
    await waitAttr(page, 'practice', 'data-echo-verdict', (v) => v === 'right');
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    await waitAttr(page, 'echo-result', 'data-saved', (v) => v === 'true');
    expect(await page.getByTestId('echo-result').getAttribute('data-completed')).toBe('false');
    const runs = await echoRuns(nb);
    expect(runs).toHaveLength(before + 1);
    expect(runs[0].completed).toBe(false);
    // no stray timers: the page stays still
    await sleep(3000);
    expect(await page.getByTestId('practice').getAttribute('data-phase')).toBe('idle');
    expect(await attr(page, 'turn')).toBe('');

    // Escape during the count-in: ended, nothing played back yet, nothing recorded
    await page.getByTestId('echo-again').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'echo');
    await page.keyboard.press('Escape');
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    await sleep(2500);
    expect(await attr(page, 'turn')).toBe('');
    expect(await echoRuns(nb)).toHaveLength(before + 1);
  });

  it('holding the leader keys aborts and throws the run away; leaving the page during a run records nothing', async () => {
    const page = nb.page;
    await openEcho(page, { bars: '1-2' });
    const before = (await echoRuns(nb)).length;
    await page.getByTestId('start').click();
    await playTurns(page, { maxTurns: 1 });
    await waitAttr(page, 'practice', 'data-echo-turn', (v) => v === 'app');
    emu.noteOn(A0, 45);
    emu.noteOn(H0, 45);
    await sleep(900);
    emu.noteOff(A0);
    emu.noteOff(H0);
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    expect(await page.getByTestId('echo-result').count()).toBe(0);
    expect(await attr(page, 'turn')).toBe('');

    // leave the page in the middle of a run: nothing is recorded later, no error on the next page
    await page.getByTestId('start').click();
    await playTurns(page, { maxTurns: 1 });
    await page.goto(`${server.url}/`);
    await page.getByTestId('today').waitFor();
    await sleep(6000);
    expect(await echoRuns(nb)).toHaveLength(before);
    // and the learner's own keys on the next page reach no run
    for (const n of selectNotes(score, { fromMeasure: 0, toMeasure: 0 })) await emu.playNote(n.pitch, { holdMs: 60 });
    await sleep(500);
    expect(await echoRuns(nb)).toHaveLength(before);
  });

  it.skipIf(!SHOTS)('screenshots: the app\'s turn, the learner\'s turn and the result (1280×720, 390×844)', async () => {
    for (const vp of [{ name: 'desktop', viewport: { width: 1280, height: 720 }, mobile: false }, { name: 'phone', viewport: { width: 390, height: 844 }, mobile: true }]) {
      const n = await openNotebook(server.url, { sub: `echo-shots-${randomUUID()}`, name: 'Echo' }, { viewport: vp.viewport, mobile: vp.mobile, webgl: true });
      try {
        const page = n.page;
        await openEcho(page, { bars: '1-4', tempo: 80, chunk: 2 });
        await page.locator('.quick-guide').evaluate((el) => ((el as HTMLDetailsElement).open = false)).catch(() => {});
        await page.getByTestId('start').click();
        await playTurns(page, {
          skipIn: (i) => (i === 0 ? 2 : null),
          onTurn: async (i) => {
            if (i === 0) {
              // the app's turn has just been announced: shoot in its middle, then in the middle of the learner's turn
              await sleep(1200);
              await shot(page, `${vp.name}-1-app-turn.png`);
              await waitAttr(page, 'practice', 'data-echo-turn', (v) => v === 'user');
              await sleep(1800);
              await shot(page, `${vp.name}-2-user-turn.png`);
            }
            if (i === 1) {
              // the second try of the chunk: the verdict of the first is shown while the app plays again
              await sleep(300);
              await shot(page, `${vp.name}-3-repeat.png`);
            }
          },
        });
        await waitAttr(page, 'echo-result', 'data-saved', (v) => v === 'true');
        await page.getByTestId('echo-result').scrollIntoViewIfNeeded();
        await sleep(400);
        await shot(page, `${vp.name}-4-result.png`);
        await page.evaluate(() => window.scrollTo(0, 0));
        await sleep(300);
        await shot(page, `${vp.name}-5-result-top.png`);
      } finally {
        await n.close();
      }
    }
  }, 240_000);
});
