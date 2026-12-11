// UX of the teacher, progress and settings pages: the MIDI checklist and folded settings cards, suggested questions,
// retry after a failed teacher run, the short feedback history, and the progress page's overview first.
// The teacher is the deterministic stand-in (TEACHER_STUB=1).

import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { learnPayload, playPayload } from '../helpers';
import { openNotebook, openSettingsGroup, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

const SUB = `e2e-ux-${randomUUID()}`;
let server: ServerHandle;
let nb: Notebook;
let sql: postgres.Sql;

beforeAll(async () => {
  server = await startServer({ TEACHER_STUB: '1' });
  nb = await openNotebook(server.url, { sub: SUB, name: 'Uma' }, { midi: false });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  const r = await nb.page.request.put(`${server.url}/api/settings`, { data: { autoReview: false, autoWeekly: false } });
  expect(r.ok()).toBe(true);
});

afterAll(async () => {
  await sql?.end({ timeout: 2 });
  await nb?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

describe('settings', () => {
  it('shows the MIDI connection as three steps and folds the rarely needed cards with their state in the title', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/einstellungen`);
    await page.getByTestId('midi-setup').waitFor();
    expect(await page.locator('[data-testid="midi-setup"] li').count()).toBe(3);
    // without MIDI permission: nothing found yet, so nothing is ticked off
    expect(await page.locator('[data-testid="midi-setup"] li[data-step="plug"]').getAttribute('data-done')).toBe('false');
    expect(await page.getByTestId('midi-setup').getAttribute('data-ready')).toBe('false');

    const timing = page.getByTestId('settings-timing');
    expect(await timing.getAttribute('open')).toBeNull();
    expect(await timing.locator('summary').innerText()).toContain('Noch nicht gemessen');
    expect(await page.getByTestId('calibrate').isVisible()).toBe(false);
    await openSettingsGroup(page, 'settings-timing');
    await page.getByTestId('calibrate').waitFor();

    const inst = page.getByTestId('settings-instrument');
    expect(await inst.locator('summary').innerText()).toMatch(/88 Tasten · Anschlagdynamik: Automatisch erkennen · Pedal: Wenn eins zu hören ist/);
    await openSettingsGroup(page, 'settings-instrument');
    await page.locator('[data-testid="pedal-mode"] [data-value="off"]').click();
    await expect.poll(async () => inst.locator('summary').innerText()).toContain('Pedal: Nein');

    // the goals live with name and practice goals now, and are still saved on leaving the field
    await page.locator('#goals').fill('Weihnachtslieder begleiten');
    await page.getByTestId('name').focus();
    await expect.poll(async () => (await (await page.request.get(`${server.url}/api/state`)).json()).settings.goals).toBe('Weihnachtslieder begleiten');
    expect(await page.getByTestId('settings-you').innerText()).toContain('Der Lehrer liest sie');
  });
});

describe('teacher', () => {
  it('offers suggested questions that send at once, and shows the answer', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/lehrer`);
    await waitAttr(page, 'teacher', 'data-enabled', (v) => v === 'true');
    // example questions belong to an empty chat (they show once it is clear that there are no messages)
    await page.getByTestId('suggestions').waitFor();
    const chips = page.locator('[data-testid="suggestions"] [data-suggestion]');
    expect(await chips.count()).toBe(4);
    const question = (await chips.first().textContent())!;
    await chips.first().click();
    await page.locator('[data-testid="messages"] .msg.user', { hasText: question }).waitFor();
    await waitAttr(page, 'teacher', 'data-busy', (v) => v === 'false');
    await page.locator('[data-testid="messages"] .msg.assistant').last().waitFor();
    expect(await page.getByTestId('chat-input').getAttribute('enterkeyhint')).toBe('send');
  });

  it('a failed run can be tried again with one click', async () => {
    const page = nb.page;
    // sending fails: the older endpoint or the harness one (POST /teacher/threads/:id/messages, or creating the thread)
    const sending = (url: URL) => /\/api\/teacher\/(run|threads(\/[^/]+\/messages)?)$/.test(url.pathname);
    await page.route(sending, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'teacher_unavailable', message: 'Der Lehrer ist gerade nicht erreichbar.' }) })
        : route.continue(),
    );
    await page.getByTestId('evaluate').click();
    await page.getByTestId('teacher-error').waitFor();
    expect(await page.getByTestId('teacher-error').innerText()).toContain('nicht erreichbar');
    await page.unroute(sending);
    // finished answers only (the answer being written shows as a pending bubble right away)
    const answers = page.locator('[data-testid="messages"] .msg.assistant:not(.pending)');
    const before = await answers.count();
    await page.getByTestId('teacher-retry').click();
    await expect.poll(async () => answers.count(), { timeout: 30_000 }).toBe(before + 1);
    expect(await page.getByTestId('teacher-error').count()).toBe(0);
    // the pending bubble counts as an answer at once: wait for the stored request itself
    await expect.poll(async () => page.locator('[data-testid="messages"] .msg.user').last().getAttribute('data-kind'), { timeout: 30_000 }).toBe('evaluation');
    await expect.poll(async () => page.locator('[data-testid="messages"] .msg.assistant:not(.pending)').count(), { timeout: 30_000 }).toBe(before + 1);
  });

  it('shows the three latest pieces of feedback and the rest on request', async () => {
    const page = nb.page;
    for (let i = 0; i < 5; i++) {
      await sql`INSERT INTO teacher_feedback (user_id, kind, source, day, title, body) VALUES (${SUB}, 'session', 'auto', ${`2026-11-0${i + 1}`}, ${`Rückblick ${i}`}, 'Text')`;
    }
    await page.reload();
    const history = page.getByTestId('feedback-history');
    const total = Number(await waitAttr(page, 'feedback-history', 'data-count', (v) => Number(v) >= 5));
    expect(await history.getByTestId('feedback').count()).toBe(3);
    await page.getByTestId('feedback-more').click();
    expect(await history.getByTestId('feedback').count()).toBe(total);
  });
});

describe('progress', () => {
  it('starts with the mascot, this week and the next milestones; details are folded', async () => {
    const page = nb.page;
    const post = async (path: string, data: unknown) => expect((await page.request.post(`${server.url}/api${path}`, { data: data as never })).ok()).toBe(true);
    await post('/attempts', learnPayload('u2-treppauf'));
    await post('/attempts', playPayload('u2-treppauf', { tempoPct: 60 }));
    await page.goto(`${server.url}/fortschritt`);
    const hero = page.getByTestId('progress-hero');
    await hero.waitFor();
    expect(await hero.innerText()).toMatch(/Diese Woche: 1 von 5 Übetagen/);
    expect(await hero.innerText()).toMatch(/Noch \d+ Meilensteine? bis „/);
    expect(await page.locator('[data-testid="week-dots"] .dots i').count()).toBe(7);
    expect(await page.locator('[data-testid="week-dots"] .dots i.on').count()).toBe(1);

    // earned milestones and the next three are in view, the others folded
    const visible = page.locator('[data-testid="milestones"] li');
    const earned = await page.locator('[data-testid="milestones"] li[data-earned="true"]').count();
    expect(earned).toBeGreaterThanOrEqual(1);
    expect(await visible.count()).toBe(earned + 3);
    expect(await page.locator('[data-testid="more-milestones"] li[data-earned="true"]').count()).toBe(0);
    expect(await page.getByTestId('more-milestones').getAttribute('open')).toBeNull();

    // skills without data are folded; measured ones stay visible
    await waitAttr(page, 'skills', 'data-measured', (v) => Number(v) > 0);
    const pending = page.getByTestId('skills-pending');
    expect(await pending.getAttribute('open')).toBeNull();
    expect(await pending.locator('[data-testid="skill"][data-score=""]').count()).toBeGreaterThan(0);
    expect(await page.locator('[data-testid="skills"] > .skill-groups [data-testid="skill"][data-score=""]').count()).toBe(0);
    expect(await page.getByTestId('more-stats').getAttribute('open')).toBeNull();
  });
});
