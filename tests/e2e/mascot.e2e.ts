// The animated Tastentier: the gallery shows every move, Today greets and reacts to petting, the companion in
// the corner celebrates a clean run (while staying calm during the attempt), and the setting switches it off.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import { MOVE_NAMES, MOVES, REACTIONS } from '../../src/web/mascot/moves';
import { MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const SCORE = 'u2-leitnoten';

/** Records every data-move value an element shows (moves can be short). */
async function recordMoves(n: Notebook, selector: string) {
  await n.page.evaluate(`(() => {
    window.__moves = [];
    const seen = () => {
      const el = document.querySelector(${JSON.stringify(selector)});
      const m = el && el.getAttribute('data-move');
      if (m && window.__moves[window.__moves.length - 1] !== m) window.__moves.push(m);
    };
    new MutationObserver(seen).observe(document.body, { subtree: true, attributes: true, childList: true, attributeFilter: ['data-move'] });
    seen();
  })()`);
}
const moves = (n: Notebook) => n.page.evaluate('window.__moves') as Promise<string[]>;

async function playClean(n: Notebook) {
  const page = n.page;
  await page.getByTestId('start').click();
  const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
  const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
  await emu.playScore(getScore(SCORE)!, { bpm: 60_000 / beatMs, startAt: epoch, jitterMs: 6 });
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
  expect(await page.getByTestId('result').getAttribute('data-clean')).toBe('true');
}

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 11 }).open();
  nb = await openNotebook(server.url, { sub: `e2e-mascot-${randomUUID()}`, name: 'Mia' });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
});

describe('the animated mascot', () => {
  it('greets on Today, reacts to petting and honours "reduce motion"', async () => {
    const page = nb.page;
    await page.goto(server.url);
    await page.getByTestId('today-mascot').waitFor();
    await recordMoves(nb, '[data-testid="today-mascot"]');
    // first visit of the day: the signature greeting (fireworks at the turn of the year)
    // predicates as functions, not strings: a string is eval'd in the page, which the app's CSP forbids
    await page.waitForFunction(() => {
      const m = (window as unknown as { __moves: string[] }).__moves;
      return m.includes('wave') || m.includes('fireworks');
    });
    expect(await page.getByTestId('today-mascot').getAttribute('data-motion')).toBe('full');
    // petting: a little reaction with a speech bubble
    await sleep(2000);
    await page.getByTestId('today-mascot-pet').click();
    await page.getByTestId('mascot-bubble').waitFor();
    const praise = REACTIONS.praise.variants.map((v) => (Array.isArray(v[0]) ? v[0][0] : v[0]));
    expect(praise).toContain(await page.getByTestId('today-mascot').getAttribute('data-move'));
    // a second visit the same day does not greet again
    await page.reload();
    await page.getByTestId('today-mascot').waitFor();
    await recordMoves(nb, '[data-testid="today-mascot"]');
    await sleep(900);
    expect(await moves(nb)).toEqual(['idle']);
    // the system preference wins over "full"
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await waitAttr(page, 'today-mascot', 'data-motion', (v) => v === 'reduced', 5000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await waitAttr(page, 'today-mascot', 'data-motion', (v) => v === 'full', 5000);
  });

  it('shows every move in the gallery', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/fortschritt`);
    await page.getByTestId('mascot-gallery-link').click();
    await page.getByTestId('mascot-gallery').waitFor();
    expect(Number(await page.getByTestId('mascot-gallery').getAttribute('data-move-count'))).toBeGreaterThanOrEqual(30);
    await page.locator('[data-testid="gallery-stage"] [data-value="5"]').click();
    for (const m of MOVE_NAMES) {
      await page.locator(`[data-move-button="${m}"]`).click();
      await waitAttr(page, 'gallery-mascot', 'data-move', (v) => v === m, 3000);
    }
    // loops keep going, one-off moves return to rest
    await page.locator('[data-move-button="dance"]').click();
    await sleep(1500);
    expect(await page.getByTestId('gallery-mascot').getAttribute('data-move')).toBe('dance');
    await page.locator('[data-move-button="hop"]').click();
    await waitAttr(page, 'gallery-mascot', 'data-move', (v) => v === 'idle', MOVES.hop.ms + 2000);
    // reactions pick one of their variants and say something
    await page.locator('[data-event-button="goodRun"]').click();
    const first = REACTIONS.goodRun.variants.map((v) => (Array.isArray(v[0]) ? v[0][0] : v[0]));
    expect(first).toContain(await page.getByTestId('gallery-mascot').getAttribute('data-move'));
    await page.getByTestId('mascot-bubble').waitFor();
    // the key teeth light up with played notes
    await page.getByTestId('gallery-melody').click();
    await page.locator('[data-testid="gallery-mascot"] .m-glow.lit').first().waitFor();
    // stage-gated moves are disabled below their stage
    await page.locator('[data-testid="gallery-stage"] [data-value="0"]').click();
    expect(await page.locator('[data-move-button="hatTip"]').isDisabled()).toBe(true);
  });

  it('keeps time calmly during an attempt and celebrates a clean run in the corner', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/${SCORE}?modus=spiel&tempo=100`);
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    const companion = page.getByTestId('mascot-companion');
    expect(await companion.getAttribute('data-visible')).toBe('false');
    // the first clean run may also bring a star or a milestone (surprise first, then a bigger move);
    // the signature move of a clean run is the celebration
    let seen: string[] = [];
    let all: string[] = [];
    for (let run = 0; run < 3 && !all.includes('celebrate'); run++) {
      await recordMoves(nb, '[data-testid="mascot-companion"]');
      await playClean(nb);
      if (run === 0) {
        // the reaction belongs to the result: it sits in the card's free top right corner and covers neither the
        // buttons that lead on nor the music
        await page.locator('[data-testid="mascot-companion"][data-visible="true"][data-ambient="false"]').waitFor({ timeout: 15_000 });
        await page.getByTestId('result-actions').waitFor();
        const boxes = await page.evaluate(() => {
          const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect().toJSON() as { left: number; right: number; top: number; bottom: number };
          return { companion: r('[data-testid="mascot-companion"]'), result: r('[data-testid="result"]'), actions: r('[data-testid="result-actions"]'), score: r('.practice .score-card') };
        });
        const overlaps = (a: typeof boxes.result, b: typeof boxes.result) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        expect(boxes.companion.right).toBeLessThanOrEqual(boxes.result.right);
        expect(boxes.companion.top).toBeGreaterThanOrEqual(boxes.result.top);
        expect(boxes.companion.left).toBeGreaterThan(boxes.result.left + 200);
        expect(overlaps(boxes.companion, boxes.actions)).toBe(false);
        expect(overlaps(boxes.companion, boxes.score)).toBe(false);
      }
      await page.waitForFunction(() => {
        const m = (window as unknown as { __moves: string[] }).__moves;
        return m.some((x) => x !== 'idle' && x !== 'tailMetronome') && m[m.length - 1] === 'idle';
      }, undefined, { timeout: 15_000 });
      seen = await moves(nb);
      all = [...all, ...seen];
      // during the attempt only the calm tail metronome ran; the reaction came afterwards
      expect(seen.slice(0, 3)).toEqual(['idle', 'tailMetronome', 'idle']);
    }
    expect(all).toContain('celebrate');
    expect(['cleanRun', 'star', 'milestone']).toContain(await companion.getAttribute('data-last-reaction'));
    expect(server.logs.join('')).not.toContain('PAGEERROR');
  });

  it('can be switched off in the settings', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/einstellungen`);
    await page.locator('[data-testid="mascot-motion"] [data-value="off"]').click();
    await page.waitForFunction(`document.querySelector('[data-testid="mascot-motion"] [data-value="off"]').getAttribute('aria-pressed') === 'true'`);
    const state = await (await page.request.get(`${server.url}/api/state`)).json();
    expect(state.settings.mascotMotion).toBe('off');
    // no companion at all, and a clean run brings no reaction
    await page.goto(`${server.url}/ueben/${SCORE}?modus=spiel&tempo=100`);
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    expect(await page.getByTestId('mascot-companion').count()).toBe(0);
    await playClean(nb);
    await sleep(3000);
    expect(await page.getByTestId('mascot-companion').count()).toBe(0);
    // Today shows the still figure; petting is not offered
    await page.goto(server.url);
    await page.getByTestId('today-mascot').waitFor();
    expect(await page.getByTestId('today-mascot').getAttribute('data-motion')).toBe('off');
    expect(await page.getByTestId('today-mascot').getAttribute('data-move')).toBe('idle');
    expect(await page.getByTestId('today-mascot-pet').count()).toBe(0);
    // reduced: faces and poses only
    await page.goto(`${server.url}/einstellungen`);
    await page.locator('[data-testid="mascot-motion"] [data-value="reduced"]').click();
    await page.waitForFunction(`document.querySelector('[data-testid="mascot-motion"] [data-value="reduced"]').getAttribute('aria-pressed') === 'true'`);
    await page.goto(server.url);
    await waitAttr(page, 'today-mascot', 'data-motion', (v) => v === 'reduced', 5000);
  });
});
