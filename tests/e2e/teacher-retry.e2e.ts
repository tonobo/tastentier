// The settings show when the teacher will try a failed background job again – in German and in English.
// The job is put into the database the way a failed run leaves it (status 'retry', due in an hour), so no model
// has to fail for real.

import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDay } from '../../src/shared/dates';
import { openNotebook, startServer, type Notebook, type ServerHandle } from './harness';

const SUB = `e2e-retry-${randomUUID()}`;
let server: ServerHandle;
let nb: Notebook;
let sql: postgres.Sql;

beforeAll(async () => {
  server = await startServer({ TEACHER_STUB: '1' });
  nb = await openNotebook(server.url, { sub: SUB, name: 'Rita Retry' }, { midi: false });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
});

afterAll(async () => {
  await sql?.end({ timeout: 2 });
  await nb?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

describe('teacher retry state in the settings', () => {
  it('names the next try, the attempt and that the automatic review stands until then', async () => {
    const page = nb.page;
    // the first visit creates the account
    expect((await page.request.get(`${server.url}/api/state`)).ok()).toBe(true);
    await sql`
      INSERT INTO teacher_jobs (user_id, kind, job_key, day, trigger, status, source, attempts, error_code, error, error_at, next_run_at, payload)
      VALUES (${SUB}, 'session', 'e2e-retry', ${localDay()}, 'explicit', 'retry', 'auto', 1, 'timeout', 'timed out', now(), now() + interval '1 hour', '{}')`;
    await page.goto(`${server.url}/einstellungen`);
    const retry = page.getByTestId('auto-retry');
    await retry.waitFor();
    expect(await retry.textContent()).toMatch(/^Der Lehrer versucht es noch einmal \(Session-Rückblick\): .+, Versuch 2 von 3\. Bis dahin gilt die automatische Auswertung\.$/);
    expect(await page.getByTestId('auto-status').textContent()).toMatch(/Zuletzt: Session-Rückblick am .+ – wartet auf einen neuen Versuch\./);
    expect(await page.getByTestId('auto-error').textContent()).toBe('Der Lehrer war gerade nicht erreichbar – er versucht es gleich noch einmal.');

    const res = await page.request.put(`${server.url}/api/settings`, { data: { language: 'en' } });
    expect(res.ok()).toBe(true);
    await page.goto(`${server.url}/einstellungen`);
    await page.getByTestId('auto-retry').waitFor();
    await expect.poll(async () => page.getByTestId('auto-retry').textContent()).toMatch(/^The teacher will try again \(session review\): .+, attempt 2 of 3\. Until then the automatic review stands\.$/);
    expect(await page.getByTestId('auto-status').textContent()).toMatch(/Latest: session review on .+ – waiting for another try\./);
    expect(await page.getByTestId('auto-error').textContent()).toBe('The teacher could not be reached just now – it will try again shortly.');
    // the job is not due yet: nobody has touched it
    const [job] = await sql`SELECT status, attempts FROM teacher_jobs WHERE user_id = ${SUB}`;
    expect(job).toMatchObject({ status: 'retry', attempts: 1 });
    await sql`DELETE FROM teacher_jobs WHERE user_id = ${SUB}`;
  });
});
