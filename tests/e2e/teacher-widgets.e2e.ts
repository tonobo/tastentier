// The widgets of the teacher's chat answers in the browser (gallery page /teacher-widgets): keyboard diagram with
// finger numbers, score excerpt engraved with VexFlow, the "practise now" button that opens the practice page with
// hand, bars, tempo and mode preset (desktop and phone), and the change card with a working undo.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDay } from '../../src/shared/dates';
import { connect, type Sql } from '../../src/server/db';
import { callTeacherTool, type ToolContext } from '../../src/server/teacher/tools';
import { openNotebook, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

const SUB = `e2e-widgets-${randomUUID()}`;
let server: ServerHandle;
let nb: Notebook;
let sql: Sql;
let ctx: ToolContext;

beforeAll(async () => {
  server = await startServer();
  nb = await openNotebook(server.url, { sub: SUB, name: 'Wim Widget' }, { midi: false });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  sql = connect(process.env.DATABASE_URL!, 2);
  await nb.page.goto(`${server.url}/teacher-widgets`);
  await nb.page.getByTestId('widget-gallery').waitFor();
  // the teacher works with the learner's local day, as the page does
  ctx = { sql, userId: SUB, today: localDay() };
});

afterAll(async () => {
  await nb?.close();
  await sql?.end({ timeout: 2 });
  await server?.stop();
});

describe('teacher widgets', () => {
  it('draws the keyboard with finger numbers and the hand, and the bars of a piece with VexFlow', async () => {
    const page = nb.page;
    const kb = page.getByTestId('widget-keyboard').first();
    expect(await kb.getAttribute('data-notes')).toBe('60,62,64,65,67');
    const keys = kb.getByTestId('static-keyboard');
    for (const [pitch, finger] of [[60, '1'], [62, '2'], [64, '3'], [65, '4'], [67, '5']]) {
      expect(await keys.locator(`[data-pitch="${pitch}"].marked b`).textContent()).toBe(finger);
    }
    expect(await keys.getAttribute('aria-label')).toMatch(/Rechte Hand: Finger 1 auf c¹, Finger 2 auf d¹/);
    expect(await kb.getByTestId('hand-legend').textContent()).toContain('Rechte Hand');
    expect(await kb.locator('figcaption').textContent()).toContain('C-Lage');

    const ex = page.getByTestId('widget-excerpt');
    expect(await ex.getAttribute('data-bars')).toBe('7-8');
    await ex.locator('svg .vf-notehead').first().waitFor();
    // only the left hand of two bars: one stave, a handful of notes
    expect(await ex.locator('svg .vf-notehead').count()).toBeLessThan(12);
    expect(await ex.locator('figcaption').textContent()).toMatch(/Takt 7–8 aus „Hänschen klein.*linke Hand/);

    const final = page.getByTestId('gallery-change').getByTestId('widget-change');
    expect(await final.getAttribute('data-undone')).toBe('false');
    expect(await final.getByTestId('widget-change-undo').count()).toBe(0);
    expect(await final.textContent()).toContain('Lässt sich nicht rückgängig machen');
  });

  it('"Jetzt üben" opens the practice page with hand, bars, tempo and mode preset – visibly', async () => {
    const page = nb.page;
    const button = page.getByTestId('widget-practice').first().getByTestId('widget-practice-open');
    expect(await button.textContent()).toContain('Takt 7–8 links üben');
    expect(await page.getByTestId('widget-practice').first().textContent()).toContain('Takt 7–8 · linke Hand · Spielmodus · 60 %');
    await button.click();
    await page.waitForURL(/\/ueben\/u4-haenschen\?/);
    expect(new URL(page.url()).search).toBe('?mode=play&hands=L&bars=7-8&tempo=60&preset=teacher');
    const preset = page.getByTestId('practice-preset');
    await preset.waitFor();
    expect(await preset.isVisible()).toBe(true);
    expect(await preset.textContent()).toBe('Vom Lehrer eingestellt: Takt 7–8 · linke Hand · Spielmodus · 60 %. Du kannst alles jederzeit ändern.');
    expect(await page.getByTestId('practice').getAttribute('data-mode')).toBe('play');
    expect(await page.getByTestId('hands').locator('[data-value="L"]').getAttribute('aria-pressed')).toBe('true');
    expect(await page.getByTestId('tempo-value').textContent()).toBe('60 %');
    expect(await page.getByTestId('from-measure').inputValue()).toBe('6');
    expect(await page.getByTestId('to-measure').inputValue()).toBe('7');
    expect(await page.getByTestId('passage-info').textContent()).toMatch(/linke Hand, Takt 7–8/);
  });

  it('on a phone the presets are visible without opening the options', async () => {
    const phone = await openNotebook(server.url, { sub: SUB, name: 'Wim Widget' }, { midi: false, viewport: { width: 390, height: 844 }, mobile: true });
    try {
      const page = phone.page;
      await page.goto(`${server.url}/teacher-widgets`);
      const button = page.getByTestId('widget-practice').first().getByTestId('widget-practice-open');
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThan(300);
      await button.click();
      await page.waitForURL(/\/ueben\/u4-haenschen\?/);
      await page.getByTestId('practice-preset').waitFor();
      expect(await page.getByTestId('practice-preset').isVisible()).toBe(true);
      expect(await page.getByTestId('controls-more').textContent()).toMatch(/Links · 60 % · T\. 7–8/);
    } finally {
      await phone.close();
    }
  });

  it('a change card undoes the change once; a card whose change moved on says why', async () => {
    const page = nb.page;
    const focus = (await callTeacherTool('set_focus', { score_id: 'u4-haenschen', from_measure: 7, to_measure: 8, hand: 'left', reason: 'Takt 7–8 links: 5 von 12 Tönen daneben.' }, ctx)) as { id: number };
    const [change] = await sql`SELECT id, summary FROM teacher_changes WHERE user_id = ${SUB} ORDER BY id DESC LIMIT 1`;
    await page.goto(`${server.url}/teacher-widgets?change=${change.id}&summary=${encodeURIComponent(change.summary as string)}`);
    const card = page.locator(`[data-testid="widget-change"][data-change-id="${change.id}"]`);
    expect(await card.textContent()).toContain('Fokus bis');
    await card.getByTestId('widget-change-undo').click();
    await page.waitForFunction((id) => document.querySelector(`[data-change-id="${id}"]`)?.getAttribute('data-undone') === 'true', String(change.id));
    expect((await sql`SELECT status FROM teacher_directives WHERE id = ${focus.id}`)[0].status).toBe('revoked');
    expect(await card.getByTestId('widget-change-undo').count()).toBe(0);
    // after a reload the card knows it was undone
    await page.reload();
    await page.waitForFunction((id) => document.querySelector(`[data-change-id="${id}"]`)?.getAttribute('data-undone') === 'true', String(change.id));

    const pace = (await callTeacherTool('set_pace', { pace: 'slower', reason: 'Drei Stücke sind noch unsicher.' }, ctx)) as { id: number };
    const [second] = await sql`SELECT id FROM teacher_changes WHERE user_id = ${SUB} ORDER BY id DESC LIMIT 1`;
    const lifted = await page.request.delete(`${server.url}/api/directives/${pace.id}`, { headers: { 'x-local-day': localDay(), 'x-requested-with': 'tastentier' } });
    expect(lifted.status()).toBe(204);
    await page.goto(`${server.url}/teacher-widgets?change=${second.id}&summary=Tempo`);
    const card2 = page.locator(`[data-testid="widget-change"][data-change-id="${second.id}"]`);
    await card2.getByTestId('widget-change-undo').click();
    const error = card2.getByTestId('widget-change-error');
    await error.waitFor();
    expect(await error.textContent()).toMatch(/gilt schon nicht mehr/);
    expect(await card2.getAttribute('data-undone')).toBe('false');
    expect(server.logs.filter((l) => l.startsWith('PAGEERROR'))).toEqual([]);
  });
});
