// First run and the app shell: a brand-new learner gets a short welcome on Today (name, language, piano, how a
// day works) that leads into the first lesson; the next songs of the path are visible; the MIDI chip says plainly
// whether a piano is connected; toasts can be closed; a skip link leads past the navigation.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openNotebook, sleep, startServer, type Notebook, type ServerHandle } from './harness';

let server: ServerHandle;
let nb: Notebook;

const api = async (path: string, init: { method?: string; data?: unknown } = {}) => {
  const r = await nb.page.request.fetch(`${server.url}/api${path}`, { method: init.method ?? 'GET', data: init.data as never });
  expect(r.ok()).toBe(true);
  return r.json();
};

beforeAll(async () => {
  server = await startServer();
  nb = await openNotebook(server.url, { sub: `e2e-welcome-${randomUUID()}`, name: 'login-name' }, { midi: false });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
});

afterAll(async () => {
  await nb?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

describe('first run', () => {
  it('welcomes a new learner, takes the name and leads into the first lesson', async () => {
    const { page } = nb;
    await page.goto(server.url);
    const welcome = page.getByTestId('welcome');
    await welcome.waitFor();
    expect(await welcome.locator('h2').textContent()).toBe('Willkommen bei Tastentier!');
    expect(await welcome.locator('[data-step]').evaluateAll((els) => els.map((e) => e.getAttribute('data-step')))).toEqual(['name', 'piano', 'how']);
    // without a piano: the on-screen keyboard is offered, and there is a button to connect one
    expect(await page.getByTestId('welcome-piano').textContent()).toContain('Bildschirmtastatur');
    expect(await page.getByTestId('welcome-connect').count()).toBe(1);
    // the welcome replaces the instrument tile; one primary action on the page
    expect(await page.getByTestId('today-instrument').count()).toBe(0);
    expect(await page.locator('.today .btn.primary').count()).toBe(1);
    expect(await page.getByTestId('continue').getAttribute('class')).not.toContain('primary');

    await page.getByTestId('welcome-name').fill('Kim');
    await page.getByTestId('welcome-name').press('Enter');
    await page.waitForFunction(() => document.querySelector('.hero h1')?.textContent === 'Hallo Kim');
    expect((await api('/state')).settings.welcomeDone).toBe(false);

    const href = await page.getByTestId('welcome-start').getAttribute('href');
    expect(href).toBe('/lernpfad/u1-haltung');
    await page.getByTestId('welcome-start').click();
    await page.getByTestId('lesson').waitFor();
    for (let i = 0; i < 50 && !(await api('/state')).settings.welcomeDone; i++) await sleep(50);
    expect((await api('/state')).settings).toMatchObject({ welcomeDone: true, name: 'Kim' });

    await page.goto(server.url);
    await page.getByTestId('plan').waitFor();
    expect(await page.getByTestId('welcome').count()).toBe(0);
    expect(await page.getByTestId('today-instrument').count()).toBe(1);
    expect(await page.getByTestId('continue').getAttribute('class')).toContain('primary');
  });

  it('"Later" puts the welcome aside; the language can be chosen in it', async () => {
    const other = await openNotebook(server.url, { sub: `e2e-welcome-later-${randomUUID()}` }, { midi: false });
    try {
      const { page } = other;
      await page.goto(server.url);
      await page.getByTestId('welcome').waitFor();
      await page.getByTestId('welcome-language').locator('button[data-value="en"]').click();
      await page.waitForFunction(() => document.documentElement.lang === 'en');
      expect(await page.getByTestId('welcome').locator('h2').textContent()).toBe('Welcome to Tastentier!');
      await page.getByTestId('welcome-later').click();
      await page.getByTestId('welcome').waitFor({ state: 'detached' });
      await page.reload();
      await page.getByTestId('plan').waitFor();
      expect(await page.getByTestId('welcome').count()).toBe(0);
      const s = await (await page.request.fetch(`${server.url}/api/state`)).json();
      expect(s.settings).toMatchObject({ welcomeDone: true, language: 'en' });
    } finally {
      await other.close();
    }
  });

  it('shows the next songs of the path: the one in today\'s plan is up now, the others are coming', async () => {
    const { page } = nb;
    await page.goto(server.url);
    const songs = page.getByTestId('today-songs');
    await songs.waitFor();
    const rows = songs.locator('li[data-score]');
    expect(await rows.count()).toBe(4);
    const first = rows.first();
    expect(await first.getAttribute('data-score')).toBe('u1-schwarze-tasten');
    // "Schwarze Tasten" is in today's plan of a new learner
    expect(await first.getAttribute('data-status')).toBe('now');
    expect(await first.locator('a').getAttribute('href')).toBe('/ueben/u1-schwarze-tasten');
    const soon = songs.locator('li[data-status="soon"]').first();
    expect(await soon.locator('a').getAttribute('href')).toMatch(/^\/lernpfad\/u2-/);
    expect(await soon.innerText()).toMatch(/Einheit 2 · Lektion „/);
    expect(await songs.locator('a', { hasText: 'Alle Lieder' }).getAttribute('href')).toBe('/stuecke?filter=stueck');
  });
});

describe('app shell', () => {
  it('the MIDI chip says that no piano is connected and leads to the settings', async () => {
    const { page } = nb;
    await page.goto(server.url);
    const pill = page.getByTestId('midi-pill');
    await pill.waitFor();
    expect(await pill.getAttribute('data-connected')).toBe('false');
    expect(await pill.locator('span').textContent()).toBe('Kein Klavier');
    expect(await pill.getAttribute('aria-label')).toContain('Bildschirmtastatur');
    expect(await pill.getAttribute('href')).toBe('/einstellungen');
  });

  it('toasts can be closed', async () => {
    const { page } = nb;
    await page.goto(server.url);
    await page.getByTestId('plan').waitFor();
    // a plan item that cannot be saved (server down for this request) shows an error toast
    await page.route('**/api/plan/items/**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"internal","message":"kaputt"}' }));
    await page.getByTestId('plan-item').first().locator('input[type="checkbox"]').click();
    const toast = page.getByTestId('toast-error');
    await toast.waitFor();
    expect(await toast.getAttribute('role')).toBe('alert');
    await toast.getByTestId('toast-close').click();
    await toast.waitFor({ state: 'detached', timeout: 2000 });
    await page.unroute('**/api/plan/items/**');
  });

  it('a skip link jumps past the navigation to the content', async () => {
    const { page } = nb;
    await page.goto(server.url);
    await page.getByTestId('plan').waitFor();
    await page.keyboard.press('Tab');
    const skip = page.locator('.skip-link');
    expect(await skip.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await skip.isVisible()).toBe(true);
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('main');
  });
});
