// Practice page screenshots: desktop (1280×800), tablet (1024×768, 820×1180) and phone (412×860), light
// and dark, idle, options open, during a run and with a result (driven by the MIDI keyboard emulator).
//   npm run build && flock <e2e.lock> node scripts/with-postgres.mjs npx tsx scripts/screenshots-practice.ts [output-dir]
// SHOTS=desktop,phone limits the shots (substring match on the shot name).

import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { getScore } from '../src/shared/curriculum/index.js';
import { buildEvents } from '../src/shared/score.js';
import { learnPayload, playPayload } from '../tests/helpers.js';
import { openNotebook, sleep, startServer, waitAttr, type Notebook } from '../tests/e2e/harness.js';
import { MidiKeyboardEmulator } from '../tools/midi-keyboard-emulator.js';

const out = process.argv[2] ?? 'screenshots-practice';
mkdirSync(out, { recursive: true });
const only = process.env.SHOTS?.split(',').filter(Boolean);
const want = (name: string) => !only || only.some((o) => name.includes(o));

const server = await startServer();
const emu = new MidiKeyboardEmulator({ seed: 3 }).open();

const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  tabletL: { width: 1024, height: 768 },
  tabletP: { width: 820, height: 1180 },
  phone: { width: 412, height: 860 },
} as const;

async function seed(n: Notebook, memorized: boolean) {
  const post = async (path: string, data: unknown, method = 'POST', headers: Record<string, string> = {}) => {
    const r = await n.page.request.fetch(`${server.url}/api${path}`, { method, data: data as never, headers });
    if (!r.ok()) throw new Error(`${path}: ${r.status()} ${await r.text()}`);
  };
  await post('/settings', { calibratedAt: new Date().toISOString(), latencyMs: 18, name: 'Alex' }, 'PUT');
  await post('/attempts', learnPayload('u4-haenschen'));
  for (const t of [60, 60]) await post('/attempts', playPayload('u4-haenschen', { tempoPct: t }));
  // played fluently from memory yesterday: the page suggests reading tasks after the next clean run
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  if (memorized) for (let i = 0; i < 3; i++) await post('/attempts', learnPayload('u1-finger-rechts', 0, { durationMs: 7000 }), 'POST', { 'x-local-day': yesterday });
}

async function learnRun(n: Notebook, scoreId: string) {
  const page = n.page;
  const events = buildEvents(getScore(scoreId)!);
  await page.getByTestId('start').click();
  await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
  await sleep(300);
  for (const ev of events) {
    for (const x of ev.notes) emu.noteOn(x.pitch, emu.humanVelocity());
    await sleep(90);
    for (const x of ev.notes) emu.noteOff(x.pitch);
    await sleep(60);
  }
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 20_000);
}

async function playRun(n: Notebook, scoreId: string, opts: { wrong?: boolean } = {}) {
  const page = n.page;
  await page.getByTestId('start').click();
  const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
  const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
  await emu.playScore(getScore(scoreId)!, { bpm: 60_000 / beatMs, startAt: epoch, ...(opts.wrong ? { wrongNoteRate: 0.15 } : {}) } as never);
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
}

async function shot(n: Notebook, name: string, fullPage = false) {
  if (!want(name)) return;
  await sleep(400);
  await n.page.screenshot({ path: `${out}/${name}.png`, fullPage });
  console.log(name);
}

for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
  for (const scheme of ['light', 'dark'] as const) {
    if (scheme === 'dark' && vpName !== 'desktop' && vpName !== 'phone') continue;
    const tag = `${vpName}-${scheme}`;
    if (only && !only.some((o) => tag.includes(o) || o.includes(tag))) continue;
    const n = await openNotebook(server.url, { sub: `shots-${randomUUID()}`, name: 'Alex' }, { viewport, colorScheme: scheme, mobile: vpName === 'phone', hasTouch: vpName.startsWith('tablet') || vpName === 'phone' });
    try {
      await seed(n, true);
      const page = n.page;
      // a piece never played
      await page.goto(`${server.url}/ueben/u2-lamm`);
      await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
      await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
      await shot(n, `${tag}-00-fresh`);
      // a piece learned yesterday
      await page.goto(`${server.url}/ueben/u1-finger-rechts?modus=lern`);
      await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
      await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
      await shot(n, `${tag}-01-idle-new`);
      await shot(n, `${tag}-02-idle-new-full`, true);
      const more = page.getByTestId('controls-more');
      if (await more.isVisible()) {
        await more.click();
        await shot(n, `${tag}-03-options`);
        await more.click();
      }
      await learnRun(n, 'u1-finger-rechts');
      await shot(n, `${tag}-04-learn-result`);
      await shot(n, `${tag}-05-learn-result-full`, true);
      // a piece in play mode
      await page.goto(`${server.url}/ueben/u4-haenschen`);
      await page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
      await shot(n, `${tag}-06-idle-play`);
      await page.getByTestId('start').click();
      await waitAttr(page, 'countin', 'aria-live', () => true).catch(() => {});
      await shot(n, `${tag}-07-countin`);
      await page.getByTestId('stop').click();
      await sleep(400);
      await playRun(n, 'u4-haenschen');
      await shot(n, `${tag}-08-play-result`);
      await shot(n, `${tag}-09-play-result-full`, true);
    } finally {
      await n.close();
    }
  }
}
emu.close();
await server.stop();
