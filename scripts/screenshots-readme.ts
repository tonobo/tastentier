// The screenshots of the README (docs/images): the app in English with neutral demo data.
//   npm run build && node scripts/with-postgres.mjs npx tsx scripts/screenshots-readme.ts [output-dir]
// Seeds two weeks of practice that gets better over time, lets the stub teacher (TEACHER_STUB=1) review the
// last session, and plays two runs on the MIDI keyboard emulator (needs snd-virmidi; without it the live
// practice shots are skipped). Images are written as WebP (converted in the browser, no extra tooling).
// Without SHOTS only the images the README uses are taken; SHOTS=all takes every shot, SHOTS=today,result those
// whose name contains one of the words. FORMAT=png keeps the PNG files.

import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { computeAndStoreProfile } from '../src/server/adaptive.js';
import { connect } from '../src/server/db.js';
import { getScore, UNITS } from '../src/shared/curriculum/index.js';
import { addDays, localDay } from '../src/shared/dates.js';
import { buildEvents } from '../src/shared/score.js';
import { learnPayload, playPayload } from '../tests/helpers.js';
import { openNotebook, sleep, startServer, waitAttr, type Notebook } from '../tests/e2e/harness.js';
import { MidiKeyboardEmulator } from '../tools/midi-keyboard-emulator.js';

const out = process.argv[2] ?? 'docs/images';
mkdirSync(out, { recursive: true });
// The images the README shows. SHOTS=all takes every shot the script knows (to pick new ones from).
const README_SET = ['today-desktop', 'lesson-desktop', 'practice-learn-desktop', 'practice-result-desktop', 'trainers-desktop', 'trainer-reading-desktop',
  'teacher-desktop', 'progress-desktop', 'practice-dark', 'today-phone', 'practice-phone', 'practice-result-phone'];
const only = process.env.SHOTS?.split(',').filter(Boolean);
const want = (name: string) => (!only ? README_SET.includes(name) : only.includes('all') || only.some((o) => name.includes(o)));
const webp = process.env.FORMAT !== 'png';

const server = await startServer({ TEACHER_STUB: '1' });
const sql = connect(process.env.DATABASE_URL!, 2);
const sub = `readme-${randomUUID()}`;
const today = localDay();
let emu: MidiKeyboardEmulator | null = null;
try {
  emu = new MidiKeyboardEmulator().open();
} catch (e) {
  console.warn(`no emulator, live practice shots are skipped: ${(e as Error).message}`);
}

const DESKTOP = { width: 1280, height: 860 };
const PHONE = { width: 412, height: 860 };
const NAME = 'Alex';

async function seed(n: Notebook) {
  const post = async (path: string, data: unknown, method = 'POST') => {
    const r = await n.page.request.fetch(`${server.url}/api${path}`, { method, data: data as never });
    if (!r.ok()) throw new Error(`${path}: ${r.status()} ${await r.text()}`);
  };
  await post('/settings', {
    language: 'en', naming: 'en', name: NAME, goals: 'Accompany a few songs with chords; one day the opening of Für Elise.', bossId: 'u16-elise',
    calibratedAt: new Date().toISOString(), latencyMs: 18, autoWeekly: false, autoReview: false,
  }, 'PUT');
  for (const id of UNITS.filter((u) => u.n <= 3).flatMap((u) => u.lessons.map((l) => l.id))) await post(`/lessons/${id}`, { completed: true }, 'PUT');
  for (const id of ['u1-finger-rechts', 'u1-c-finden', 'u1-weisse-tasten', 'u1-puls-viertel', 'u2-leitnoten', 'u2-schritte', 'u2-treppauf', 'u2-fuenfton', 'u2-terzen',
    'u2-lamm', 'u2-freude', 'u3-leitnoten-bass', 'u3-schritte-links', 'u3-mondschein', 'u3-frage-antwort', 'u4-lamm-beide', 'u4-haenschen']) await post('/attempts', learnPayload(id));
  // the tempo ladders of a few pieces, climbed cleanly a few runs per day
  const ladder = Object.entries({
    'u1-puls-viertel': [100], 'u2-treppauf': [80, 100, 100, 100], 'u2-fuenfton': [80, 90], 'u2-lamm': [60, 60, 60, 70, 70, 70, 80, 80, 80, 90, 90, 90, 100, 100, 100],
    'u3-mondschein': [60, 60, 60, 70, 70, 70, 80], 'u3-frage-antwort': [60, 60, 60], 'u4-lamm-beide': [60, 60, 60, 70],
  }).flatMap(([id, tempos]) => tempos.map((t) => [id, t] as const));

  // one practice day: timing spread and wrong answers shrink from `quality` 0 (two weeks ago) to 1 (today)
  const day = async (ago: number, quality: number) => {
    const jitter = (i: number, amp: number) => Math.sin(i * 7.3 + ago) * amp;
    const spread = 70 - quality * 45;
    for (const [id, t] of ladder.splice(0, ago === 0 ? ladder.length : 3)) await post('/attempts', playPayload(id, { tempoPct: t, offsetMs: (_n, i) => jitter(i, spread * 0.4) }));
    for (let k = 0; k < 2; k++) await post('/attempts', playPayload('u2-freude', { tempoPct: quality > 0.6 ? 80 : 60, offsetMs: (_n, i) => jitter(i + k, spread * 0.7) }));
    // the left hand comes in early in bar 3 of this piece – in two of three runs, every day
    for (let k = 0; k < 3; k++) {
      await post('/attempts', playPayload('u4-haenschen', { tempoPct: 60, offsetMs: (note, i) => (k < 2 && note.hand === 'L' && note.measure === 2 ? -320 : jitter(i + k, spread * 0.6) + (note.hand === 'L' ? -10 : 0)), velocity: (_n, i) => 70 + jitter(i, 22 - quality * 14) }));
    }
    const wrong = Math.round(4 - quality * 4);
    await post('/drills', {
      clientId: randomUUID(), kind: 'noten', durationMs: 120_000, total: 14, correct: 14 - wrong,
      reviews: [
        ...Array.from({ length: wrong }, () => ({ cardId: 'r:b:53', correct: false, rtMs: 3600, answered: 55 })),
        ...Array.from({ length: 6 - wrong }, () => ({ cardId: 'r:b:53', correct: true, rtMs: 3200 - quality * 1200 })),
        ...['r:t:60', 'r:t:62', 'r:t:64', 'r:t:65', 'r:t:67', 'r:b:48', 'r:t:60', 'r:t:64'].map((cardId) => ({ cardId, correct: true, rtMs: 2600 - quality * 1200 })),
      ],
    });
    if (ago % 3 === 0) await post('/drills', { clientId: randomUUID(), kind: 'rhythmus', durationMs: 90_000, total: 1, correct: 1, detail: { level: 0, cleanRuns: 1 } });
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

  await post('/scores', { title: 'Evening mood', source: "takt: 3/4\ntempo: 84\nR: e'4-3 g' e' | d'2. | c'4 e' g' | e'2. |\nL: c2.-5 | g,2. | c2. | c2. |" });
  await sql`INSERT INTO teacher_notes (user_id, topic, content) VALUES
    (${sub}, 'Goals', 'Wants to accompany two songs with chords by the end of the year. Long term: the opening of Für Elise.'),
    (${sub}, 'Left-hand timing', 'The left hand comes in early in two-handed pieces. Left hand alone with the metronome, then together at 60%.')`;
  await sql`INSERT INTO chat_messages (user_id, role, kind, content, tools) VALUES
    (${sub}, 'user', 'chat', 'My left little finger feels tense when I hold the long notes. Is that normal?', '[]'),
    (${sub}, 'assistant', 'chat', ${'That is typical, and it is good that you notice it. After the key is down, the finger can let go of almost all its weight – the key stays down with very little pressure.\n\nTry this while warming up tomorrow: play the note, then consciously relax without letting the key come up. I have made a note of it and will ask again in a few days.'}, '["get_learner_profile","add_teacher_note"]')`;

  // the review of today's session, written by the stub teacher, and the plan of the day built with it
  await post('/session/end', {});
  for (let i = 0; i < 60; i++) {
    const list = (await (await n.page.request.get(`${server.url}/api/feedback`)).json()).feedback as { kind: string }[];
    if (list.some((f) => f.kind === 'session')) break;
    await sleep(500);
  }
  await post('/plan/regenerate', {});
}

/** PNG → WebP in the browser (canvas), so no image tools are needed on the machine. */
async function toWebp(n: Notebook, png: string, target: string, quality = 0.9) {
  const p = await n.context.newPage();
  try {
    const data = await p.evaluate(async ({ b64, quality }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d')!.drawImage(img, 0, 0);
      return c.toDataURL('image/webp', quality).split(',')[1];
    }, { b64: readFileSync(png).toString('base64'), quality });
    writeFileSync(target, Buffer.from(data, 'base64'));
  } finally {
    await p.close();
  }
}

async function shot(n: Notebook, name: string, opts: { until?: string; maxHeight?: number } = {}) {
  if (!want(name)) return;
  await sleep(450);
  const png = `${out}/${name}.png`;
  const size = n.page.viewportSize()!;
  let clip: { x: number; y: number; width: number; height: number } | undefined;
  if (opts.until || opts.maxHeight) {
    // from the top of the page down to the end of the last element matching `until` (plus a margin)
    await n.page.evaluate(() => window.scrollTo(0, 0));
    const h = await n.page.evaluate((sel) => {
      const all = sel ? [...document.querySelectorAll(sel)] : [];
      const last = all[all.length - 1];
      return last ? Math.ceil(last.getBoundingClientRect().bottom + window.scrollY + 24) : document.documentElement.scrollHeight;
    }, opts.until ?? '');
    clip = { x: 0, y: 0, width: size.width, height: Math.min(h, opts.maxHeight ?? h) };
  }
  await n.page.screenshot({ path: png, fullPage: !!clip, ...(clip ? { clip } : {}) });
  if (webp) {
    await toWebp(n, png, `${out}/${name}.webp`);
    rmSync(png);
  }
  const overflow = await n.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  console.log(`shot ${name}${overflow > 0 ? `  !! horizontal overflow ${overflow}px` : ''}`);
}
const ready = (n: Notebook) => n.page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();

async function staticPages(n: Notebook, tag: string, all: boolean) {
  const page = n.page;
  const go = (p: string) => page.goto(`${server.url}${p}`);
  await go('/');
  await page.getByTestId('plan-item').first().waitFor();
  await shot(n, `today-${tag}`, { until: '[data-testid="plan"]' });
  if (!all) return;
  await go('/lernpfad');
  await page.locator('h1').first().waitFor();
  await shot(n, `path-${tag}`, { maxHeight: 1300 });
  await go('/lernpfad/u2-violinschluessel');
  await ready(n);
  await shot(n, `lesson-${tag}`, { until: '.lesson-figure' });
  await go('/ueben/u6-weihnachtsmann-akkorde');
  await ready(n);
  await shot(n, `practice-chords-${tag}`, { until: '[data-testid="keyboard"]' });
  await go('/trainer');
  await page.getByTestId('tile-noten').waitFor();
  await shot(n, `trainers-${tag}`, { until: '[data-testid^="tile-"]' });
  await go('/trainer/noten?offen=1');
  await page.getByTestId('reading-start').click();
  await waitAttr(page, 'reading', 'data-phase', (v) => v === 'question');
  await ready(n);
  await shot(n, `trainer-reading-${tag}`, { until: '[data-testid="keyboard"]' });
  await go('/trainer/rhythmus?offen=1');
  await ready(n);
  await shot(n, `trainer-rhythm-${tag}`, { maxHeight: 1000 });
  await go('/lehrer');
  await page.locator('[data-testid="feedback-history"] [data-testid="feedback"]').first().waitFor();
  await shot(n, `teacher-${tag}`, { until: '[data-testid="feedback-history"]' });
  await go('/fortschritt');
  await page.locator('[data-testid="skill"]').first().waitFor();
  await shot(n, `progress-${tag}`, { until: '[data-testid="skills"]' });
  await go('/stuecke');
  await page.getByTestId('new-piece').click();
  await page.locator('#piece-title').fill('My first song');
  await ready(n);
  await shot(n, `pieces-editor-${tag}`, { maxHeight: 1300 });
}

/** Learn mode halfway through and a play-mode run with deliberate mistakes, on the emulator. */
async function liveRuns(n: Notebook, tag: string) {
  if (!emu) return;
  const page = n.page;
  if (want(`practice-learn-${tag}`)) {
    const piece = getScore('u4-haenschen')!;
    await page.goto(`${server.url}/ueben/u4-haenschen?modus=lern`);
    await ready(n);
    await sleep(300);
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    const events = buildEvents(piece);
    for (let i = 0; i < 9; i++) {
      if (i === 5) await emu.playNote(66, { holdMs: 40 });
      for (const x of events[i].notes) emu.noteOn(x.pitch, 70);
      await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
      for (const x of events[i].notes) emu.noteOff(x.pitch);
    }
    await sleep(400);
    await shot(n, `practice-learn-${tag}`, tag === 'phone' ? {} : { until: '[data-testid="keyboard"]' });
    await page.getByTestId('stop').click();
    await sleep(500);
  }
  if (want(`practice-result-${tag}`) || want(`practice-play-${tag}`)) {
    const piece = getScore('u4-freude-beide')!;
    await page.goto(`${server.url}/ueben/u4-freude-beide?modus=spiel&tempo=100`);
    await ready(n);
    await page.getByTestId('start').click();
    const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
    const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
    const playing = emu.playScore(piece, {
      bpm: 60_000 / beatMs, startAt: epoch + 18, jitterMs: 14,
      offsetMs: (x, i) => (i === 9 ? 110 : i === 14 ? 240 : i === 22 ? -200 : x.hand === 'L' ? 45 : 0),
      replacePitch: (_x, i) => (i === 27 ? 66 : undefined), skip: (_x, i) => i === 31,
    });
    await sleep(Math.max(0, epoch - Date.now()) + beatMs * 14);
    await shot(n, `practice-play-${tag}`, tag === 'phone' ? {} : { until: '[data-testid="keyboard"]' });
    await playing;
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
    await sleep(300);
    await shot(n, `practice-result-${tag}`, tag === 'phone' ? {} : { until: '[data-testid="result"]' });
  }
}

try {
  const desktop = await openNotebook(server.url, { sub, name: NAME }, { midi: !!emu, viewport: DESKTOP });
  desktop.page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await seed(desktop);
  await staticPages(desktop, 'desktop', true);
  await liveRuns(desktop, 'desktop');
  await desktop.close();

  const dark = await openNotebook(server.url, { sub, name: NAME }, { midi: false, viewport: DESKTOP, colorScheme: 'dark' });
  await dark.page.goto(`${server.url}/ueben/u15-menuett`);
  await ready(dark);
  await shot(dark, 'practice-dark', { until: '[data-testid="keyboard"]' });
  await dark.page.goto(server.url);
  await dark.page.getByTestId('plan-item').first().waitFor();
  await shot(dark, 'today-dark', { until: '[data-testid="plan"]' });
  await dark.close();

  const phone = await openNotebook(server.url, { sub, name: NAME }, { midi: !!emu, viewport: PHONE, mobile: true, deviceScaleFactor: 2 });
  await phone.page.goto(server.url);
  await phone.page.getByTestId('plan-item').first().waitFor();
  await shot(phone, 'today-phone');
  await phone.page.goto(`${server.url}/trainer/noten?offen=1`);
  await phone.page.getByTestId('reading-start').click();
  await waitAttr(phone.page, 'reading', 'data-phase', (v) => v === 'question');
  await ready(phone);
  await shot(phone, 'trainer-reading-phone');
  await phone.page.goto(`${server.url}/ueben/u2-freude`);
  await ready(phone);
  await shot(phone, 'practice-phone');
  await liveRuns(phone, 'phone');
  await phone.close();
} finally {
  emu?.close();
  await sql.end({ timeout: 2 });
  await server.stop();
}
