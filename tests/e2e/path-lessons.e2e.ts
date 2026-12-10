// Learning path, lesson page and pieces library as a beginner meets them: one next step, the songs ahead,
// hand diagrams in the lessons, and lists that do not show everything at once. No piano needed.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openNotebook, startServer, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let nb: Notebook;
const errors: string[] = [];

const isOpen = (unitId: string) => nb.page.locator(`[data-testid="path"] [data-unit="${unitId}"] details`).evaluate((d) => (d as HTMLDetailsElement).open);
const noOverflow = () => nb.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

beforeAll(async () => {
  server = await startServer();
  nb = await openNotebook(server.url, { sub: `path-${randomUUID()}`, name: 'Pfad Tester' }, { midi: false });
  nb.page.on('pageerror', (e) => errors.push(e.message));
});

afterAll(async () => {
  await nb?.close();
  await server?.stop();
});

describe('learning path for a new learner', () => {
  it('shows one next step, the songs ahead and only the first units open', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/lernpfad`);
    await page.getByTestId('path-next').waitFor();
    expect(await page.locator('#path-next-title').textContent()).toBe('Sitzen und die lockere Hand');
    expect(await page.getByTestId('path-continue').textContent()).toBe('Lektion starten');
    // the road to the songs: the first piece is up next, the first real song follows
    const songs = await page.locator('[data-testid="song-road"] [data-song]').evaluateAll((els) => els.map((e) => e.getAttribute('data-song')));
    expect(songs.slice(0, 3)).toEqual(['u1-schwarze-tasten', 'u2-lamm', 'u2-freude']);
    expect(await page.locator('[data-testid="song-road"] li.next').innerText()).toContain('Zwillinge und Drillinge');
    // every unit names its songs, also when it is closed
    expect(await page.locator('[data-unit="u4"] .unit-songs').innerText()).toContain('Hänschen klein');
    expect(await isOpen('u1')).toBe(true);
    expect(await isOpen('u2')).toBe(true);
    expect(await isOpen('u3')).toBe(false);
    expect(await page.locator('[data-lesson="u3-c-lage-links"]').isVisible()).toBe(false);
    expect(await page.locator('[data-unit="u1"]').getAttribute('data-state')).toBe('current');
    expect(await page.locator('[data-lesson="u1-haltung"]').getAttribute('aria-current')).toBe('step');
    // a closed unit opens with a click on its head
    await page.locator('[data-unit="u3"] summary').click();
    await page.locator('[data-lesson="u3-c-lage-links"]').waitFor();
  });

  it('starts the lesson from the next step and offers the first exercise right away', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/lernpfad`);
    await page.getByTestId('path-continue').click();
    await page.getByTestId('lesson').waitFor();
    expect(await page.locator('.crumbs').innerText()).toContain('Lektion 1 von 4');
    expect(await page.getByTestId('lesson-start-practise').getAttribute('href')).toBe('/ueben/u1-finger-rechts');
    // the first hand position: right thumb on middle C, with its name under the finger
    const fig = page.getByTestId('lesson-tastatur').first();
    expect(await fig.getAttribute('data-hands')).toBe('R');
    expect(await fig.locator('.k.marked b').allTextContents()).toEqual(['1', '2', '3', '4', '5']);
    expect(await fig.locator('.k.marked i.sub').allTextContents()).toEqual(['c¹']);
    // once opened, the path says "continue"
    await page.goto(`${server.url}/lernpfad`);
    await page.locator('[data-testid="path-continue"]', { hasText: 'Lektion fortsetzen' }).waitFor();
  });

  it('shows where both hands go in the first piece, with a legend and a spoken description', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/lernpfad/u1-schwarze-tasten`);
    await page.getByTestId('lesson').waitFor();
    const hands = page.locator('[data-testid="lesson-tastatur"][data-hands="RL"]');
    expect(await hands.count()).toBe(1);
    expect(await hands.getByTestId('hand-legend').locator('li').allTextContents()).toEqual(['Rechte Hand', 'Linke Hand']);
    const label = (await hands.getByTestId('static-keyboard').getAttribute('aria-label'))!;
    expect(label).toMatch(/Rechte Hand: Finger 2 auf fis/);
    expect(label).toMatch(/Linke Hand: Finger 3 auf cis/);
    // right hand in the main colour, left hand in the second
    expect(await hands.locator('.k.marked.g1').allTextContents()).toEqual(['2', '3', '4']);
    expect(await hands.locator('.k.marked.g2').allTextContents()).toEqual(['3', '2']);
    expect(await page.getByTestId('lesson-block-error').count()).toBe(0);
    expect(await page.getByTestId('lesson').innerText()).toContain('♯ = eine Taste nach rechts');
  });

  it('the C position lesson shows both hands in the C position', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/lernpfad/u2-violinschluessel`);
    await page.getByTestId('lesson').waitFor();
    const both = page.locator('[data-testid="lesson-tastatur"][data-hands="RL"]');
    expect(await both.count()).toBe(1);
    expect(await both.locator('.k.marked.g2 b').allTextContents()).toEqual(['5', '4', '3', '2', '1']);
    expect(await both.locator('.k.marked.g1 b').allTextContents()).toEqual(['1', '2', '3', '4', '5']);
    expect(await page.getByTestId('lesson').innerText()).toContain('Liegt der Daumen immer auf C?');
  });

  it('leads from the songs on the path to the song filter of the library', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/lernpfad`);
    await page.locator('[data-testid="song-road"] a', { hasText: 'Alle Lieder' }).click();
    await page.getByTestId('pieces').waitFor();
    expect(await page.locator('[data-testid="pieces"] .segmented button.active').textContent()).toBe('Lieder');
    // the song book: every unit with songs is open, exercises are not listed
    expect(await page.locator('[data-score="u2-lamm"]').isVisible()).toBe(true);
    expect(await page.locator('[data-score="u2-treppauf"]').count()).toBe(0);
    expect(await page.locator('[data-score="u16-greensleeves"]').isVisible()).toBe(true);
  });

  it('pieces: the current units are open, later ones closed, the empty own list comes last', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/stuecke`);
    await page.getByTestId('pieces').waitFor();
    const open = (u: string) => page.locator(`[data-testid="pieces"] [data-unit="${u}"] details`).evaluate((d) => (d as HTMLDetailsElement).open);
    expect(await open('u1')).toBe(true);
    expect(await open('u2')).toBe(true);
    expect(await open('u5')).toBe(false);
    expect(await page.locator('[data-unit="u5"] .unit-meta').innerText()).toMatch(/Stücke · ★ 0\/\d+/);
    const last = page.locator('[data-testid="pieces"] > section.card').last();
    expect(await last.getAttribute('data-testid')).toBe('own-pieces');
    expect(await page.locator('[data-score="u1-finger-rechts"] .btn-goal').getAttribute('aria-pressed')).toBe('false');
  });

  it('fits a phone screen without sideways scrolling', async () => {
    const page = nb.page;
    await page.setViewportSize({ width: 390, height: 844 });
    for (const url of ['/lernpfad', '/lernpfad/u1-schwarze-tasten', '/lernpfad/u2-violinschluessel', '/stuecke']) {
      await page.goto(`${server.url}${url}`);
      await page.locator('main').waitFor();
      await page.waitForTimeout(200);
      expect(await noOverflow(), url).toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    expect(errors).toEqual([]);
  });
});
