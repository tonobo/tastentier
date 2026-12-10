// Notation (package A) in the real app: figures in lesson texts, enharmonic spelling, repeats,
// articulation. No piano needed.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openNotebook, openPracticeOptions, startServer, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let nb: Notebook;
const errors: string[] = [];

const rendered = async (n: Notebook) => {
  await n.page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
  await n.page.waitForFunction(() => Array.from(document.querySelectorAll('[data-testid="score-view"]')).every((e) => e.getAttribute('data-rendered') === 'true'));
};
const labels = (n: Notebook, cls: string) => n.page.locator(`.score-host text.score-label.${cls}`).allTextContents();

beforeAll(async () => {
  server = await startServer();
  nb = await openNotebook(server.url, { sub: `notation-${randomUUID()}`, name: 'Noten Tester' }, { midi: false });
  nb.page.on('pageerror', (e) => errors.push(e.message));
});

afterAll(async () => {
  await nb?.close();
  await server?.stop();
});

describe('notation and lesson figures', () => {
  it('shows real notation with counts in the pulse lesson instead of Unicode symbols', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/lernpfad/u1-puls`);
    await rendered(nb);
    const fig = page.getByTestId('lesson-noten');
    expect(await fig.count()).toBe(1);
    expect(await fig.locator('.vf-notehead').count()).toBe(7); // 4 quarters, 2 halves, 1 whole
    expect(await labels(nb, 'count')).toEqual(['1', '2', '3', '4', '1', '2', '3', '4', '1', '2', '3', '4']);
    expect(await labels(nb, 'lyric')).toEqual(['Viertel', 'Halbe', 'Ganze']);
    expect(await page.getByTestId('lesson').textContent()).not.toMatch(/♩|[\u{1D100}-\u{1D1FF}]/u);
    expect(await page.getByTestId('lesson-block-error').count()).toBe(0);
  });

  it('renders every directive on phone, tablet and desktop widths without overflow; broken blocks show a box', async () => {
    for (const viewport of [{ width: 412, height: 860 }, { width: 820, height: 1180 }, { width: 1280, height: 900 }]) {
      const page = nb.page;
      await page.setViewportSize(viewport);
      await page.goto(`${server.url}/notation`);
      await rendered(nb);
      expect(await page.getByTestId('lesson-noten').count(), `${viewport.width}`).toBe(7);
      expect(await page.getByTestId('lesson-tastatur').count()).toBe(2);
      expect(await page.getByTestId('lesson-block-error').count()).toBe(2);
      expect(await page.getByTestId('lesson-block-error').first().textContent()).toContain('3 statt 4 Viertel');
      // marked keys with finger numbers and with note names in the spelling of the block (Dis, not Es)
      const kb = page.getByTestId('static-keyboard');
      expect(await kb.first().locator('.k.marked b').allTextContents()).toEqual(['1', '2', '3', '4', '5']);
      // the thumb on middle C carries its name as a small second line
      expect(await kb.first().locator('.k.marked i.sub').allTextContents()).toEqual(['c¹']);
      expect(await kb.nth(1).locator('.k.marked.g1').allTextContents()).toEqual(['Cis', 'Dis']);
      expect(await kb.nth(1).locator('.k.marked.g2').allTextContents()).toEqual(['Fis', 'Gis', 'Ais']);
      expect(await labels(nb, 'notename')).toEqual(['c¹', 'g¹']);
      expect(await page.locator('.score-host svg[data-slurs="2"]').count()).toBe(1);
      expect(await page.locator('.score-host line.hairpin').count()).toBe(4);
      expect(await labels(nb, 'pedal')).toEqual(['Ped.', 'Ped.', 'Ped.']);
      expect((await labels(nb, 'fermata')).length).toBe(2);
      // nothing sticks out of the page or of its figure
      const overflow = await page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) out.push('page');
        for (const f of document.querySelectorAll<HTMLElement>('.lesson-figure')) {
          const fr = f.getBoundingClientRect();
          for (const svg of f.querySelectorAll('svg')) {
            const r = svg.getBoundingClientRect();
            if (r.left < fr.left - 1 || r.right > fr.right + 1) out.push('svg');
          }
        }
        return out;
      });
      expect(overflow, `${viewport.width}`).toEqual([]);
    }
    await nb.page.setViewportSize({ width: 1280, height: 900 });
    expect(errors).toEqual([]);
  });

  it('writes Für Elise with Dis and beams the 3/8 measures', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u16-elise`);
    await rendered(nb);
    await openPracticeOptions(page);
    await page.getByTestId('toggle-names').check();
    await page.waitForFunction(() => document.querySelectorAll('.score-host text.notename').length > 10);
    const names = await labels(nb, 'notename');
    expect(names.slice(0, 4)).toEqual(['E', 'Dis', 'E', 'Dis']);
    expect(names).not.toContain('Es');
    expect(names).toContain('Gis');
  });

  it('octave names where a piece is about one note in several octaves', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/ueben/u1-c-finden`);
    await rendered(nb);
    await openPracticeOptions(page);
    await page.getByTestId('toggle-names').check();
    await page.waitForFunction(() => document.querySelectorAll('.score-host text.notename').length > 3);
    expect(new Set(await labels(nb, 'notename'))).toEqual(new Set(['c¹', 'c²', 'c', 'C']));
  });

  it('engraves repeats once and plays them twice', async () => {
    const page = nb.page;
    const res = await page.request.post(`${server.url}/api/scores`, {
      data: { title: 'Wiederholung', source: "R: |: c'4-1-. d'-. e'( f') | [1 g'2-5 e'2 :| [2 g'2 c'2-^ |\nL: |: c1-5 | [1 g1 :| [2 <c e g>1 |" },
    });
    expect(res.ok()).toBe(true);
    const score = (await res.json()) as { id: string; score: { notes: unknown[]; repeats: { order: number[] } } };
    expect(score.score.repeats.order).toEqual([0, 1, 0, 2]);
    expect(score.score.notes).toHaveLength(18);
    await page.goto(`${server.url}/ueben/${score.id}`);
    await rendered(nb);
    // three written measures on the page, four played measures in the loop selector
    expect(await page.locator('.score-host .vf-notehead').count()).toBe(13);
    expect(await page.getByTestId('to-measure').locator('option').count()).toBe(4);
    // … which are named as printed: the repeat of measure 1 is not "measure 3"
    expect(await page.getByTestId('to-measure').locator('option').allTextContents()).toEqual(['1', '2', '1 (Wdh.)', '3']);
    expect(await page.getByTestId('from-measure').locator('option').allTextContents()).toEqual(['1', '2', '1 (Wdh.)', '3']);
    expect(errors).toEqual([]);
  });
});
