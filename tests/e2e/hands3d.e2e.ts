// The 3D hands on the practice page (real Chromium with WebGL, rendered in software): the panel is there by default
// and replaces the 2D hands on the keyboard, follows the learner in learn mode and the transport of "Show me", works
// for a new piece without any finger number, draws only while something moves, folds away, can be switched off, and
// falls back to the 2D hands without WebGL. The stage publishes what it shows as data-* attributes (grip per hand,
// fingers that play next, pressed fingers, where the hand has come to rest) – that is what is checked here.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deriveHandPlan } from '../../src/shared/engine/handPositions';
import { buildEvents, type Score } from '../../src/shared/score';
import { keyX } from '../../src/web/hands3d/motion';
import { MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;
const sub = `hands3d-${randomUUID()}`;

type Page = Notebook['page'];
const scoreReady = (page: Page) => page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
const stage = (page: Page) => page.getByTestId('hands3d-stage');
const attr = async (page: Page, name: string) => (await stage(page).getAttribute(`data-${name}`)) ?? '';
const stageAttr = (page: Page, name: string, pred: (v: string) => boolean, timeout = 15_000) => waitAttr(page, 'hands3d-stage', `data-${name}`, pred, timeout);
const atRest = (page: Page) => stageAttr(page, 'moving', (v) => v === 'false', 20_000);
const api = async (n: Notebook, path: string, init: { method?: string; data?: unknown } = {}) => {
  const r = await n.page.request.fetch(`${server.url}/api${path}`, { method: init.method ?? 'GET', data: init.data as never });
  return r.json();
};

async function tap(pitch: number) {
  emu.noteOn(pitch, 70);
  await sleep(60);
  emu.noteOff(pitch);
}

async function openPiece(page: Page, id: string, midi = true) {
  await page.goto(`${server.url}/ueben/${id}`);
  if (midi) await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
  await scoreReady(page);
  await stage(page).waitFor();
  await stage(page).scrollIntoViewIfNeeded();
  await stageAttr(page, 'ready', (v) => v === 'true');
  await atRest(page);
}

function watchErrors(n: Notebook, tag: string) {
  n.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${tag} ${e.message}\n`));
}

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 53 }).open();
  nb = await openNotebook(server.url, { sub, name: 'Hands3D' }, { viewport: { width: 1280, height: 720 }, webgl: true });
  watchErrors(nb, 'main');
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

describe('3D hands in learn mode', () => {
  it('is there by default for a curriculum piece, loaded on demand, and takes the place of the 2D hands', async () => {
    const page = nb.page;
    const chunks: string[] = [];
    page.on('request', (r) => {
      if (/\/assets\/Hands3D-.*\.js$/.test(r.url())) chunks.push(r.url());
    });
    // a page without the panel does not load three.js
    await page.goto(`${server.url}/einstellungen`);
    await page.getByTestId('hands-3d').waitFor();
    expect(await page.getByTestId('hands-3d').isChecked()).toBe(true);
    expect((await api(nb, '/state')).settings.hands3d).toBe(true);
    expect(chunks).toEqual([]);

    await openPiece(page, 'u1-weisse-tasten');
    expect(chunks.length).toBe(1);
    const panel = page.getByTestId('hands3d');
    expect(await panel.getAttribute('data-open')).toBe('true');
    expect(await panel.getAttribute('aria-label')).toBe('3D-Hände');
    // the start position: right hand, thumb on c¹ … little finger on g¹, the thumb plays first
    expect(await attr(page, 'hands')).toBe('R');
    expect(await attr(page, 'keys-R')).toBe('60,62,64,65,67');
    expect(await attr(page, 'cue-R')).toBe('1');
    expect(await attr(page, 'anchor-R')).toBe('0.00');
    expect(await attr(page, 'tips-R')).toBe('0.00,1.00,2.00,3.00,4.00');
    // every fingertip reaches its key (inverse kinematics)
    expect(Number(await attr(page, 'reach-error'))).toBeLessThan(0.05);
    // a real picture: the canvas has the size of the stage and something is drawn on it
    const canvas = await stage(page).locator('canvas').evaluate((c: HTMLCanvasElement) => ({ w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight }));
    expect(canvas.w).toBeGreaterThanOrEqual(canvas.cw);
    expect(canvas.ch).toBeGreaterThan(140);
    expect(canvas.ch).toBeLessThanOrEqual(270);
    // the 2D hands are not drawn on the keyboard while the 3D hands are shown; the sentence stays
    expect(await page.getByTestId('hand-R').count()).toBe(0);
    expect(await page.getByTestId('hands-line').textContent()).toBe('Rechts: Daumen (1) auf c¹');
  });

  it('draws only while something moves and only while it can be seen', async () => {
    const page = nb.page;
    // at the top of the page of a 13" notebook the panel is below the music: nothing is drawn there
    await page.evaluate(() => window.scrollTo(0, 0));
    await stageAttr(page, 'seen', (v) => v === 'false');
    await stage(page).scrollIntoViewIfNeeded();
    await stageAttr(page, 'seen', (v) => v === 'true');
    // back in view: one frame is drawn, then it rests again
    await sleep(400);
    await atRest(page);
    const frames = Number(await attr(page, 'frames'));
    await sleep(700);
    await atRest(page);
    expect(Number(await attr(page, 'frames'))).toBe(frames);
  });

  it('follows the learner: the next finger, the tap, and the hand travels before a change of position', async () => {
    const page = nb.page;
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    // during a run the panel stays in view under the music and the cursor's line is above it
    await sleep(400);
    const box = (await page.getByTestId('hands3d').boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(720);
    const cursor = (await page.locator('.score-cursor').first().boundingBox())!;
    expect(cursor.y).toBeGreaterThan(50);
    expect(cursor.y + cursor.height).toBeLessThan(box.y);
    // the mascot button does not lie on the panel
    const launcher = await page.getByTestId('chat-launcher').boundingBox();
    if (launcher && launcher.width > 20) {
      const overlap = launcher.x < box.x + box.width && launcher.x + launcher.width > box.x && launcher.y < box.y + box.height && launcher.y + launcher.height > box.y;
      expect(overlap).toBe(false);
    }

    const frames = Number(await attr(page, 'frames'));
    await tap(60);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === '1');
    await stageAttr(page, 'cue-R', (v) => v === '2');
    await atRest(page);
    expect(Number(await attr(page, 'frames'))).toBeGreaterThan(frames);
    await tap(62);
    await stageAttr(page, 'cue-R', (v) => v === '3');
    expect(await attr(page, 'keys-R')).toBe('60,62,64,65,67');
    await atRest(page);
    await tap(64);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === '3');
    // before the f: the whole hand goes to the F position by itself, the thumb is next
    await stageAttr(page, 'keys-R', (v) => v === '65,67,69,71,72');
    expect(await attr(page, 'cue-R')).toBe('1');
    expect(await attr(page, 'moving')).toBe('true');
    expect(await page.getByTestId('hands-line').getAttribute('data-move')).toBe('shift');
    await atRest(page);
    expect(await attr(page, 'anchor-R')).toBe('3.00');
    expect(await attr(page, 'tips-R')).toBe('3.00,4.00,5.00,6.00,7.00');
    expect(Number(await attr(page, 'reach-error'))).toBeLessThan(0.05);
    // the camera has followed the hand
    expect(Number((await attr(page, 'camera')).split(',')[0])).toBeCloseTo(5, 1);
    await tap(65);
    await stageAttr(page, 'cue-R', (v) => v === '2');
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    // back in the start position (after the run the dock no longer sticks and the result may scroll it away: the
    // stage draws only while it is seen)
    await stageAttr(page, 'keys-R', (v) => v === '60,62,64,65,67');
    await stage(page).scrollIntoViewIfNeeded();
    await stageAttr(page, 'seen', (v) => v === 'true');
    // (data-moving reads "false" while nothing is drawn: wait for the hand itself to come back)
    await stageAttr(page, 'anchor-R', (v) => v === '0.00', 20_000);
  });
});

describe('3D hands in "Show me"', () => {
  it('plays the passage with the transport: jump, pressed fingers with the sound, pause and steps', async () => {
    const page = nb.page;
    await openPiece(page, 'u1-c-finden');
    expect(await attr(page, 'hands')).toBe('R,L');
    await page.getByTestId('simulate').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'sim');
    await waitAttr(page, 'sim', 'data-phase', (v) => v === 'press', 5000);
    // middle finger on c¹: the finger is down while the key sounds
    await stageAttr(page, 'active-R', (v) => v === '3');
    expect(await page.locator('.keyboard .key.held').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.pitch)))).toEqual([60]);
    expect(await attr(page, 'keys-R')).toBe('57,59,60,62,64');
    // the jump an octave up: the hand is on its way before the key goes down, then finger 3 presses c²
    await waitAttr(page, 'sim', 'data-index', (v) => v === '1', 8000);
    await stageAttr(page, 'keys-R', (v) => v === '69,71,72,74,76');
    expect(await attr(page, 'active-R')).toBe('');
    await waitAttr(page, 'sim', 'data-phase', (v) => v === 'press', 5000);
    await stageAttr(page, 'active-R', (v) => v === '3');
    // pause: the hand comes to rest where the jump ended, a whole octave further right
    await page.getByTestId('sim-play').click();
    await waitAttr(page, 'sim', 'data-playing', (v) => v === 'false');
    await atRest(page);
    expect(await attr(page, 'anchor-R')).toBe('5.00');
    expect(await attr(page, 'active-R')).toBe('');
    // grip by grip: back to c¹, then the left hand an octave lower
    await page.getByTestId('sim-next').click();
    await waitAttr(page, 'sim', 'data-index', (v) => v === '2');
    await waitAttr(page, 'sim', 'data-phase', (v) => v === 'press', 5000);
    await stageAttr(page, 'keys-R', (v) => v === '57,59,60,62,64');
    await page.getByTestId('sim-next').click();
    await waitAttr(page, 'sim', 'data-index', (v) => v === '3');
    await waitAttr(page, 'sim', 'data-phase', (v) => v === 'press', 5000);
    await stageAttr(page, 'active-L', (v) => v === '3');
    expect(await attr(page, 'keys-L')).toBe('52,50,48,47,45');
    await page.getByTestId('sim-close').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    await atRest(page);
    expect(await attr(page, 'active-L')).toBe('');
  });

  it('thumb under in a scale: the thumb goes under while the hand waits, then the hand follows', async () => {
    const page = nb.page;
    await openPiece(page, 'u11-c-dur-2-oktaven');
    await page.getByTestId('simulate').click();
    await waitAttr(page, 'sim', 'data-index', (v) => v === '3', 15_000);
    // c d e are played; before f the thumb is tucked under (the other fingers still over their keys)
    await stageAttr(page, 'crossing-R', (v) => v === 'thumb-under');
    expect((await attr(page, 'keys-R')).split(',')[0]).toBe('65');
    expect((await attr(page, 'keys-R')).split(',')[2]).toBe('64');
    await waitAttr(page, 'sim', 'data-phase', (v) => v === 'press', 5000);
    await stageAttr(page, 'active-R', (v) => v.split(',').includes('1'));
    // the thumb has landed: the hand glides into the F position
    await stageAttr(page, 'keys-R', (v) => v === '65,67,69,71,72');
    expect(await attr(page, 'crossing-R')).toBe('');
    await page.getByTestId('sim-close').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
  });
});

describe('3D hands with "Listen"', () => {
  it('plays the passage along at the tempo and returns to the start position', async () => {
    const page = nb.page;
    await openPiece(page, 'u1-weisse-tasten');
    if ((await page.getByTestId('demo').count()) === 0) await page.getByTestId('controls-more').click().catch(() => {});
    await page.getByTestId('demo').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'demo');
    await stageAttr(page, 'play', (v) => v === 'true');
    const seen = new Set<string>();
    let shifted = false;
    for (let i = 0; i < 1200 && !(shifted && seen.size >= 3) && (await page.getByTestId('practice').getAttribute('data-phase')) === 'demo'; i++) {
      const a = await attr(page, 'active-R');
      if (a) seen.add(a);
      if ((await attr(page, 'keys-R')) === '65,67,69,71,72') shifted = true;
      await sleep(40);
    }
    // fingers went down one after the other, and the hand went to the F position on the way
    expect(seen.size).toBeGreaterThanOrEqual(3);
    expect(shifted).toBe(true);
    // stopped in the middle: the hand travels back from where it is
    await page.getByTestId('stop').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');
    await stageAttr(page, 'play', (v) => v === 'false');
    await stageAttr(page, 'keys-R', (v) => v === '60,62,64,65,67');
    await atRest(page);
    expect(await attr(page, 'anchor-R')).toBe('0.00');
    expect(await attr(page, 'active-R')).toBe('');
  });
});

describe('a new piece', () => {
  it('needs nothing but its notes: no finger numbers, both hands, black keys, a chord – every grip comes from the rules', async () => {
    const page = nb.page;
    const source = "takt: 4/4\ntonart: D\ntempo: 90\nR: d'4 e' fis' g' | a'2 d''2 | <d' fis' a'>1 |\nL: d2 a,2 | d,4 fis, a, d | <d a>1 |";
    const created = await api(nb, '/scores', { method: 'POST', data: { title: 'Neu ohne Fingersatz', source } });
    const id: string = created.id ?? created.score?.id;
    expect(id).toBeTruthy();
    const state = await api(nb, '/state');
    const score: Score = state.customScores.find((c: { id: string }) => c.id === id).score;
    expect(score.notes.every((n) => !n.finger)).toBe(true);
    const plan = deriveHandPlan(score);
    const events = buildEvents(score, {});

    await openPiece(page, id);
    expect(await attr(page, 'hands')).toBe('R,L');
    await page.getByTestId('simulate').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'sim');
    await page.getByTestId('sim-play').click();
    await waitAttr(page, 'sim', 'data-playing', (v) => v === 'false');
    // grip by grip: what the 3D hands show is the plan derived from the notes
    for (let i = 0; i < events.length; i++) {
      if (i > 0 || (await page.getByTestId('sim').getAttribute('data-phase')) !== 'press') {
        await page.getByTestId('sim-next').click();
        await waitAttr(page, 'sim', 'data-index', (v) => v === String(i));
      }
      await waitAttr(page, 'sim', 'data-phase', (v) => v === 'press', 6000);
      const e = plan.events[i];
      for (const h of ['R', 'L'] as const) {
        const f = e.hands[h]!;
        const fingers = f.plays.map((p) => p.finger).sort().join(',');
        await stageAttr(page, `active-${h}`, (v) => v === fingers, 6000);
        if (f.playing) expect(await attr(page, `keys-${h}`), `grip ${i} ${h}`).toBe(f.pose.join(','));
      }
      await atRest(page);
      // at rest every playing fingertip is over the key it played, and the fingers can reach
      for (const h of ['R', 'L'] as const) {
        const f = e.hands[h]!;
        if (!f.playing || f.pose.some((k, j) => k !== f.after[j])) continue;
        const tips = (await attr(page, `tips-${h}`)).split(',').map(Number);
        for (const p of f.plays) expect(tips[p.finger - 1], `tip ${i} ${h}${p.finger}`).toBeCloseTo(keyX(p.pitch), 1);
      }
      expect(Number(await attr(page, 'reach-error')), `reach ${i}`).toBeLessThan(0.3);
    }
    await page.getByTestId('sim-close').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');

    // learn mode with the right hand only: the left hand is not shown
    await page.goto(`${server.url}/ueben/${id}?haende=R`);
    await scoreReady(page);
    await stage(page).waitFor();
    await stageAttr(page, 'ready', (v) => v === 'true');
    await stageAttr(page, 'hands', (v) => v === 'R');
  });
});

describe('folding away, the setting and the fallback', () => {
  it('folded away the 2D hands are back; the choice is kept; the stage is freed', async () => {
    const page = nb.page;
    await openPiece(page, 'u1-weisse-tasten');
    await page.getByTestId('hands3d-fold').click();
    await page.getByTestId('hand-R').waitFor();
    expect(await stage(page).count()).toBe(0);
    expect(await page.getByTestId('hands3d').getAttribute('data-open')).toBe('false');
    expect(await page.getByTestId('hand-R').getAttribute('data-keys')).toBe('60,62,64,65,67');
    await page.reload();
    await scoreReady(page);
    await page.getByTestId('hand-R').waitFor();
    expect(await stage(page).count()).toBe(0);
    // open and close a few times: every scene is disposed (no context is left behind, no error)
    for (let i = 0; i < 4; i++) {
      await page.getByTestId('hands3d-fold').click();
      await stage(page).waitFor();
      await stageAttr(page, 'ready', (v) => v === 'true');
      if (i < 3) await page.getByTestId('hands3d-fold').click();
    }
    await atRest(page);
    expect(await page.getByTestId('hand-R').count()).toBe(0);
    expect(await attr(page, 'keys-R')).toBe('60,62,64,65,67');
  });

  it('the setting "3D hands" off: the 2D hands as before, and it is saved', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/einstellungen`);
    await page.getByTestId('hands-3d').click();
    for (let i = 0; i < 40 && (await api(nb, '/state')).settings.hands3d !== false; i++) await sleep(50);
    expect((await api(nb, '/state')).settings.hands3d).toBe(false);
    await page.goto(`${server.url}/ueben/u1-weisse-tasten`);
    await scoreReady(page);
    await page.getByTestId('hand-R').waitFor();
    expect(await page.getByTestId('hands3d').count()).toBe(0);
    await api(nb, '/settings', { method: 'PUT', data: { hands3d: true } });
  });

  it('without WebGL the page falls back to the 2D hands silently', async () => {
    const plain = await openNotebook(server.url, { sub: `${sub}-plain`, name: 'Plain' }, { viewport: { width: 1280, height: 720 } });
    watchErrors(plain, 'plain');
    try {
      const page = plain.page;
      expect((await api(plain, '/state')).settings.hands3d).toBe(true);
      await page.goto(`${server.url}/ueben/u1-weisse-tasten`);
      await scoreReady(page);
      await page.getByTestId('hand-R').waitFor();
      expect(await page.getByTestId('hand-R').getAttribute('data-keys')).toBe('60,62,64,65,67');
      expect(await page.getByTestId('hands3d').count()).toBe(0);
      expect(await page.locator('canvas').count()).toBe(0);
    } finally {
      await plain.close();
    }
  });
});

describe('phone and reduced motion', () => {
  it('a phone gets a smaller stage inside the keyboard block; the tone comes from the setting', async () => {
    const phone = await openNotebook(server.url, { sub, name: 'Hands3D' }, { viewport: { width: 390, height: 844 }, mobile: true, webgl: true, midi: false });
    watchErrors(phone, 'phone');
    try {
      const page = phone.page;
      await openPiece(page, 'u1-weisse-tasten', false);
      const box = (await stage(page).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(130);
      expect(box.height).toBeLessThanOrEqual(180);
      expect(box.width).toBeGreaterThan(330);
      expect(await page.locator('.keyboard-wrap [data-testid="hands3d"]').count()).toBe(1);
      expect(await attr(page, 'keys-R')).toBe('60,62,64,65,67');
      // the on-screen keys play too: the learner's key goes down and the hand goes on
      await page.getByTestId('start').click();
      await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
      await page.locator('.keyboard .key[data-pitch="60"]').tap();
      await stageAttr(page, 'cue-R', (v) => v === '2');
    } finally {
      await phone.close();
    }
  });

  it('reduced motion: the camera stands still on the whole passage while the hand moves', async () => {
    const calm = await openNotebook(server.url, { sub, name: 'Hands3D' }, { viewport: { width: 1280, height: 720 }, webgl: true, reducedMotion: true });
    watchErrors(calm, 'calm');
    try {
      const page = calm.page;
      await openPiece(page, 'u1-weisse-tasten');
      const camera = await attr(page, 'camera');
      await page.getByTestId('start').click();
      await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
      for (const p of [60, 62, 64]) {
        await tap(p);
        await sleep(150);
      }
      await stageAttr(page, 'keys-R', (v) => v === '65,67,69,71,72');
      await atRest(page);
      expect(await attr(page, 'anchor-R')).toBe('3.00');
      expect(await attr(page, 'camera')).toBe(camera);
    } finally {
      await calm.close();
    }
  });
});
