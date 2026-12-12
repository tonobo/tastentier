// Real teacher run through the Claude Agent SDK. Costs tokens, therefore opt-in:
//   TEACHER_E2E=1 npm run test:e2e
// Uses the credentials of the locally logged-in Claude CLI (TEACHER_LOCAL_AUTH=1) or
// ANTHROPIC_API_KEY / CLAUDE_CODE_OAUTH_TOKEN if set, with a small model.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDay } from '../../src/shared/dates';
import { learnPayload, playPayload } from '../helpers';
import { openNotebook, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

const enabled = process.env.TEACHER_E2E === '1';

describe.skipIf(!enabled)('Claude teacher (real model call)', () => {
  let server: ServerHandle;
  let nb: Notebook;

  beforeAll(async () => {
    const env: Record<string, string> = { TEACHER_MODEL: process.env.TEACHER_E2E_MODEL ?? 'claude-haiku-5-5', TEACHER_TIMEOUT_MS: '240000', LOG_LEVEL: 'info' };
    if (process.env.ANTHROPIC_API_KEY) env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
    else if (process.env.TEACHER_E2E_OAUTH_TOKEN) env.CLAUDE_CODE_OAUTH_TOKEN = process.env.TEACHER_E2E_OAUTH_TOKEN;
    else env.TEACHER_LOCAL_AUTH = '1';
    server = await startServer(env);
    nb = await openNotebook(server.url, { sub: `teacher-e2e-${randomUUID()}`, name: 'Alex' }, { midi: false });
  });
  afterAll(async () => {
    await nb?.close();
    await server?.stop();
  });

  it('evaluates a practice session: reads the data through tools and writes feedback for the start page', async () => {
    const page = nb.page;
    const post = async (path: string, data: unknown) => {
      const r = await page.request.post(`${server.url}/api${path}`, { data: data as never });
      expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    };
    // today's session: one piece learned, one clean run, one run with a dragging left hand and a missed note
    await post('/attempts', learnPayload('u4-haenschen'));
    await post('/attempts', playPayload('u4-haenschen', { tempoPct: 60 }));
    await post('/attempts', playPayload('u4-haenschen', { tempoPct: 60, offsetMs: (n) => (n.hand === 'L' ? 95 : 0), skip: (n) => n.hand === 'R' && n.start === 9 }));

    await page.goto(`${server.url}/lehrer`);
    expect(await waitAttr(page, 'teacher', 'data-enabled', (v) => v === 'true')).toBe('true');
    await page.getByTestId('evaluate').click();
    await waitAttr(page, 'teacher', 'data-busy', (v) => v === 'true');
    await waitAttr(page, 'teacher', 'data-busy', (v) => v === 'false', 250_000);

    const error = await page.getByTestId('teacher-error').textContent({ timeout: 500 }).catch(() => null);
    expect(error, `teacher error: ${error}\n${server.logs.slice(-5).join('')}`).toBeNull();

    const answer = page.locator('[data-testid="messages"] .msg.assistant').last();
    const tools = ((await answer.getAttribute('data-tools')) ?? '').split(',');
    expect(tools.some((t) => t.startsWith('get_'))).toBe(true);
    expect(tools).toContain('give_feedback');
    expect(((await answer.textContent()) ?? '').length).toBeGreaterThan(80);

    // the feedback is on the start page, tied to today
    const latest = (await (await page.request.get(`${server.url}/api/feedback/latest`)).json()).feedback;
    expect(latest).toMatchObject({ kind: 'session', source: 'teacher', day: localDay() });
    expect(latest.body.length).toBeGreaterThan(80);
    // tomorrow's plan is generated from the learner model and whatever directives the teacher set
    const tomorrow = addDays(localDay(), 1);
    const plan = await (await page.request.get(`${server.url}/api/plan?day=${tomorrow}`)).json();
    expect(plan.day).toBe(tomorrow);
    expect(plan.items.length).toBeGreaterThanOrEqual(1);

    const msgs = (await (await page.request.get(`${server.url}/api/teacher/messages`)).json()).messages;
    expect(msgs.map((m: any) => m.role)).toEqual(['user', 'assistant']);
    expect(msgs[0].content).toBe('Session auswerten');
  }, 300_000);
});
