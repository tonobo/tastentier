// Screenshots of the adaptive layer (phone and desktop): "Heute" with a feedback card, the Lehrer page with
// directives and feedback history, "Fortschritt" with the skill overview, the practice page with a tip.
//   npm run build && node scripts/with-postgres.mjs npx tsx scripts/screenshots-adaptive.ts [output-dir]
// Seeds two weeks of practice that gets better over time, with one measure that keeps breaking, and lets the
// stub teacher (TEACHER_STUB=1) review the last session and write the weekly letter.

import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { computeAndStoreProfile } from '../src/server/adaptive.js';
import { connect } from '../src/server/db.js';
import { UNITS } from '../src/shared/curriculum/index.js';
import { addDays, localDay } from '../src/shared/dates.js';
import { learnPayload, playPayload } from '../tests/helpers.js';
import { openNotebook, sleep, startServer, type Notebook } from '../tests/e2e/harness.js';

const out = process.argv[2] ?? 'screenshots-adaptive';
mkdirSync(out, { recursive: true });

const server = await startServer({ TEACHER_STUB: '1' });
const sql = connect(process.env.DATABASE_URL!, 2);
const sub = `adaptive-shots-${randomUUID()}`;
const today = localDay();

async function seed(n: Notebook) {
  const post = async (path: string, data: unknown, method = 'POST') => {
    const r = await n.page.request.fetch(`${server.url}/api${path}`, { method, data: data as never });
    if (!r.ok()) throw new Error(`${path}: ${r.status()} ${await r.text()}`);
  };
  await post('/settings', { goals: 'Weihnachtslieder begleiten.', calibratedAt: new Date().toISOString(), latencyMs: 18, name: 'Alex', autoWeekly: false, autoReview: false }, 'PUT');
  for (const id of UNITS.filter((u) => u.n <= 3).flatMap((u) => u.lessons.map((l) => l.id))) await post(`/lessons/${id}`, { completed: true }, 'PUT');
  for (const id of ['u2-lamm', 'u2-freude', 'u3-mondschein', 'u4-haenschen']) await post('/attempts', learnPayload(id));

  // one practice day: timing spread and wrong answers shrink from `quality` 0 (two weeks ago) to 1 (today)
  const day = async (ago: number, quality: number) => {
    const jitter = (i: number, amp: number) => Math.sin(i * 7.3 + ago) * amp;
    const spread = 70 - quality * 45;
    for (let k = 0; k < 2; k++) await post('/attempts', playPayload('u2-freude', { tempoPct: quality > 0.6 ? 80 : 60, offsetMs: (_n, i) => jitter(i + k, spread * 0.7) }));
    // "Hänschen klein": the left hand comes in early in measure 3 – every day
    for (let k = 0; k < 3; k++) {
      await post('/attempts', playPayload('u4-haenschen', { tempoPct: 60, offsetMs: (note, i) => (note.hand === 'L' && note.measure === 2 ? -320 : jitter(i + k, spread) + (note.hand === 'L' ? -25 : 0)), velocity: (_n, i) => 70 + jitter(i, 22 - quality * 14) }));
    }
    if (ago % 2 === 0) await post('/attempts', playPayload('u2-lamm', { tempoPct: 70, offsetMs: (_n, i) => jitter(i, spread * 0.5) }));
    const wrong = Math.round(5 - quality * 4);
    await post('/drills', {
      clientId: randomUUID(), kind: 'noten', durationMs: 120_000, total: 14, correct: 14 - wrong,
      reviews: [
        ...Array.from({ length: wrong }, () => ({ cardId: 'r:b:53', correct: false, rtMs: 3600, answered: 55 })),
        ...Array.from({ length: 6 - wrong }, () => ({ cardId: 'r:b:53', correct: true, rtMs: 3200 - quality * 1200 })),
        ...['r:t:60', 'r:t:62', 'r:t:64', 'r:t:65', 'r:t:67', 'r:b:48', 'r:t:60', 'r:t:64'].map((cardId) => ({ cardId, correct: true, rtMs: 2600 - quality * 1200 })),
      ],
    });
    if (ago === 0) return;
    // move what was just recorded back in time and keep that day's profile snapshot
    const then = addDays(today, -ago);
    await sql`UPDATE attempts SET day = ${then}, created_at = created_at - ${ago} * interval '1 day' WHERE user_id = ${sub} AND day = ${today}`;
    await sql`UPDATE attempt_notes SET day = ${then} WHERE user_id = ${sub} AND day = ${today}`;
    await sql`UPDATE drill_sessions SET day = ${then}, created_at = created_at - ${ago} * interval '1 day' WHERE user_id = ${sub} AND day = ${today}`;
    await sql`UPDATE trainer_items SET day = ${then}, at = at - ${ago} * interval '1 day' WHERE user_id = ${sub} AND day = ${today}`;
    await sql`UPDATE practice_days SET day = ${then} WHERE user_id = ${sub} AND day = ${today}`;
    await sql`DELETE FROM daily_plans WHERE user_id = ${sub}`;
    await computeAndStoreProfile(sql, sub, then);
  };
  const days = [16, 15, 13, 12, 10, 9, 8, 6, 5, 3, 2, 1, 0];
  for (const [i, ago] of days.entries()) await day(ago, i / (days.length - 1));

  // the weekly letter and the review of today's session, written by the stub teacher
  await post('/settings', { autoWeekly: true }, 'PUT');
  await n.page.request.get(`${server.url}/api/state`);
  await post('/session/end', {});
  for (let i = 0; i < 60; i++) {
    const list = (await (await n.page.request.get(`${server.url}/api/feedback`)).json()).feedback as { kind: string }[];
    if (list.some((f) => f.kind === 'week') && list.some((f) => f.kind === 'session')) break;
    await sleep(500);
  }
  // one more directive from the teacher, and the plan of the day built with all of it
  await post('/plan/regenerate', {});
}

const shot = async (n: Notebook, name: string, fullPage = true) => {
  await sleep(500);
  await n.page.screenshot({ path: `${out}/${name}.png`, fullPage });
  const overflow = await n.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  console.log(`shot ${name}${overflow > 0 ? `  !! horizontal overflow ${overflow}px` : ''}`);
};

async function pages(n: Notebook, tag: string) {
  const page = n.page;
  const go = (p: string) => page.goto(`${server.url}${p}`);
  await go('/');
  await page.locator('[data-testid="today-feedback"] [data-testid="feedback"]').waitFor();
  await page.getByTestId('plan-item').first().waitFor();
  await shot(n, `heute-${tag}`);
  await go('/lehrer');
  await page.locator('[data-testid="feedback-history"] [data-testid="feedback"]').first().waitFor();
  await shot(n, `lehrer-${tag}`);
  await go('/fortschritt');
  await page.locator('[data-testid="skill"]').first().waitFor();
  await shot(n, `fortschritt-${tag}`);
  await go('/ueben/u4-haenschen');
  await page.getByTestId('piece-tip').waitFor();
  await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
  await shot(n, `ueben-tipp-${tag}`, false);
  await go('/einstellungen');
  await page.getByTestId('teacher-section').scrollIntoViewIfNeeded();
  await shot(n, `einstellungen-lehrer-${tag}`, false);
}

try {
  const desktop = await openNotebook(server.url, { sub, name: 'Alex' }, { midi: false, viewport: { width: 1280, height: 900 } });
  await seed(desktop);
  await pages(desktop, 'desktop');
  await desktop.close();
  const phone = await openNotebook(server.url, { sub, name: 'Alex' }, { midi: false, viewport: { width: 412, height: 860 }, mobile: true, deviceScaleFactor: 2 });
  await pages(phone, 'phone');
  await phone.close();
  const dark = await openNotebook(server.url, { sub, name: 'Alex' }, { midi: false, viewport: { width: 1280, height: 900 }, colorScheme: 'dark' });
  await dark.page.goto(`${server.url}/fortschritt`);
  await dark.page.locator('[data-testid="skill"]').first().waitFor();
  await shot(dark, 'fortschritt-desktop-dark');
  await dark.page.goto(server.url);
  await dark.page.locator('[data-testid="today-feedback"] [data-testid="feedback"]').waitFor();
  await shot(dark, 'heute-desktop-dark');
  await dark.close();
} finally {
  await sql.end({ timeout: 2 });
  await server.stop();
}
