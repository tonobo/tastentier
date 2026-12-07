// Phone screenshots: every page in portrait (412×860) and landscape (860×412), light and dark,
// plus the practice page before, during and after a run (driven by the MIDI keyboard emulator).
//   npm run build && node scripts/with-postgres.mjs npx tsx scripts/screenshots-phone.ts [output-dir]
// SHOTS=heute,ueben limits the pages (substring match on the shot name).

import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { getScore } from '../src/shared/curriculum/index.js';
import { buildEvents } from '../src/shared/score.js';
import { learnPayload, playPayload } from '../tests/helpers.js';
import { openNotebook, sleep, startServer, waitAttr, type Notebook } from '../tests/e2e/harness.js';
import { MidiKeyboardEmulator } from '../tools/midi-keyboard-emulator.js';

const out = process.argv[2] ?? 'screenshots-phone';
mkdirSync(out, { recursive: true });
const only = process.env.SHOTS?.split(',').filter(Boolean);
const want = (name: string) => !only || only.some((o) => name.includes(o));

const server = await startServer();
const sub = `phone-${randomUUID()}`;
let emu: MidiKeyboardEmulator | null = null;
try {
  emu = new MidiKeyboardEmulator().open();
} catch (e) {
  console.warn(`no emulator: ${(e as Error).message}`);
}

const PORTRAIT = { width: 412, height: 860 };
const LANDSCAPE = { width: 860, height: 412 };

async function seed(n: Notebook) {
  const post = async (path: string, data: unknown, method = 'POST') => {
    const r = await n.page.request.fetch(`${server.url}/api${path}`, { method, data: data as never });
    if (!r.ok()) throw new Error(`${path}: ${r.status()} ${await r.text()}`);
  };
  await post('/settings', { goals: 'Weihnachtslieder begleiten.', bossId: 'u16-elise', calibratedAt: new Date().toISOString(), latencyMs: 18, name: 'Alex' }, 'PUT');
  for (const l of ['u1-haltung', 'u1-schwarze-tasten', 'u1-tastatur', 'u1-puls', 'u2-violinschluessel', 'u2-schritte', 'u2-erstes-lied', 'u2-terzen', 'u3-klaviersystem']) await post(`/lessons/${l}`, { completed: true }, 'PUT');
  for (const id of ['u1-finger-rechts', 'u2-lamm', 'u2-freude', 'u3-mondschein', 'u4-lamm-beide', 'u4-haenschen', 'u4-freude-beide']) await post('/attempts', learnPayload(id));
  for (const [id, tempos] of Object.entries({ 'u2-lamm': [60, 60, 60, 70, 70], 'u2-freude': [60, 60], 'u4-lamm-beide': [60] })) {
    for (const t of tempos) await post('/attempts', playPayload(id, { tempoPct: t }));
  }
  await post('/scores', { title: 'Abendstimmung', source: "takt: 3/4\ntempo: 84\nR: e'4-3 g' e' | d'2. | c'4 e' g' | e'2. |\nL: c2.-5 | g,2. | c2. | c2. |" });
  await post('/plan/regenerate', {});
}

const shot = async (n: Notebook, name: string, fullPage = false) => {
  if (!want(name)) return;
  await sleep(350);
  await n.page.screenshot({ path: `${out}/${name}.png`, fullPage });
  const { overflow, small } = await n.page.evaluate(() => {
    // touch targets below 44 px (keys of the on-screen piano and links inside running text excepted)
    const small: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('button, a, select, input, summary, [role="button"]')) {
      if (el.closest('.keyboard, .prose, p, .crumbs, .opts-backdrop')) continue;
      const r = (el.closest('label') ?? el).getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > window.innerHeight) continue;
      if (r.height < 43.5 || r.width < 43.5) small.push(`${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).split(' ')[0] : ''} "${(el.textContent ?? '').trim().slice(0, 18)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return { overflow: document.documentElement.scrollWidth - window.innerWidth, small };
  });
  console.log(`shot ${name}${overflow > 0 ? `  !! horizontal overflow ${overflow}px` : ''}${small.length ? `\n   small targets: ${small.join(' | ')}` : ''}`);
};
const ready = (n: Notebook) => n.page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();

async function pages(n: Notebook, tag: string) {
  const page = n.page;
  const go = (p: string) => page.goto(`${server.url}${p}`);
  if (want(`heute-${tag}`)) {
    await go('/');
    await page.getByTestId('plan-item').first().waitFor();
    await shot(n, `01-heute-${tag}`);
    await shot(n, `01-heute-${tag}-full`, true);
  }
  if (want(`lernpfad-${tag}`)) { await go('/lernpfad'); await shot(n, `02-lernpfad-${tag}`); }
  if (want(`lektion-${tag}`)) { await go('/lernpfad/u6-g7'); await page.locator('h1').first().waitFor(); await shot(n, `03-lektion-${tag}`); await shot(n, `03-lektion-${tag}-full`, true); }
  if (want(`ueben-${tag}`)) {
    await go('/ueben/u6-weihnachtsmann-akkorde');
    await ready(n);
    await shot(n, `04-ueben-${tag}`);
    await shot(n, `04-ueben-${tag}-full`, true);
    if (await page.getByTestId('controls-more').isVisible().catch(() => false)) {
      await page.getByTestId('controls-more').click();
      await shot(n, `04-ueben-optionen-${tag}`);
    }
  }
  if (want(`notenbild-${tag}`)) { await go('/lernpfad/u1-puls'); await ready(n); await shot(n, `03b-lektion-notenbild-${tag}`); await shot(n, `03b-lektion-notenbild-${tag}-full`, true); }
  if (want(`trainer-${tag}`)) { await go('/trainer'); await shot(n, `08-trainer-${tag}`); }
  if (want(`notenlesen-${tag}`)) {
    await go('/trainer/noten?offen=1');
    await page.getByTestId('reading-start').click();
    await waitAttr(page, 'reading', 'data-phase', (v) => v === 'question');
    await ready(n);
    await shot(n, `09-notenlesen-${tag}`);
  }
  if (want(`rhythmus-${tag}`)) { await go('/trainer/rhythmus?offen=1'); await ready(n); await shot(n, `10-rhythmus-${tag}`); }
  if (want(`intervalle-${tag}`)) {
    await go('/trainer/intervalle?offen=1');
    await page.getByTestId('intervals-start').click();
    await ready(n);
    await shot(n, `11-intervalle-${tag}`);
  }
  if (want(`blattspiel-${tag}`)) { await go('/trainer/blattspiel?offen=1'); await ready(n); await shot(n, `11b-blattspiel-${tag}`); }
  if (want(`gehoer-${tag}`)) { await go('/trainer/gehoer?offen=1'); await page.getByTestId('ear').waitFor(); await shot(n, `11c-gehoer-${tag}`); }
  if (want(`stuecke-${tag}`)) {
    await go('/stuecke');
    await page.getByTestId('new-piece').waitFor();
    await shot(n, `12-stuecke-${tag}`);
    await page.getByTestId('new-piece').click();
    await page.locator('#piece-title').fill('Mein erstes Lied');
    await ready(n);
    await shot(n, `12-stuecke-editor-${tag}`);
  }
  if (want(`lehrer-${tag}`)) { await go('/lehrer'); await sleep(400); await shot(n, `13-lehrer-${tag}`); }
  if (want(`fortschritt-${tag}`)) { await go('/fortschritt'); await page.getByTestId('progress-pieces').waitFor(); await shot(n, `14-fortschritt-${tag}`); }
  if (want(`einstellungen-${tag}`)) { await go('/einstellungen'); await sleep(300); await shot(n, `15-einstellungen-${tag}`); }
}

async function practiceRuns(n: Notebook, tag: string, midi: boolean) {
  const page = n.page;
  if (!want(`run-${tag}`)) return;
  if (!midi || !emu) return virtualRuns(n, tag);
  // learn mode, halfway through
  const hk = getScore('u4-haenschen')!;
  await page.goto(`${server.url}/ueben/u4-haenschen?modus=lern`);
  await ready(n);
  await shot(n, `20-run-${tag}-before`);
  await page.getByTestId('start').click();
  await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
  const events = buildEvents(hk);
  for (let i = 0; i < 9; i++) {
    if (i === 5) await emu.playNote(66, { holdMs: 40 });
    for (const x of events[i].notes) emu.noteOn(x.pitch, 70);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
    for (const x of events[i].notes) emu.noteOff(x.pitch);
  }
  await sleep(500);
  await shot(n, `21-run-${tag}-lernen`);
  await page.getByTestId('stop').click();
  await waitAttr(page, 'practice', 'data-phase', (v) => v === 'idle');

  // play mode: count-in, mid-run and the result
  const freude = getScore('u4-freude-beide')!;
  await page.goto(`${server.url}/ueben/u4-freude-beide?modus=spiel&tempo=100`);
  await ready(n);
  await page.getByTestId('start').click();
  const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
  const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
  await sleep(900);
  await shot(n, `22-run-${tag}-einzaehler`);
  const playing = emu.playScore(freude, {
    bpm: 60_000 / beatMs, startAt: epoch + 18, jitterMs: 14,
    offsetMs: (x, i) => (i === 9 ? 110 : i === 14 ? 240 : i === 22 ? -200 : x.hand === 'L' ? 45 : 0),
    replacePitch: (_x, i) => (i === 27 ? 66 : undefined), skip: (_x, i) => i === 31,
  });
  await sleep(Math.max(0, epoch - Date.now()) + beatMs * 22);
  await shot(n, `23-run-${tag}-spielen`);
  await playing;
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
  await sleep(300);
  await shot(n, `24-run-${tag}-ergebnis`);
  await shot(n, `24-run-${tag}-ergebnis-full`, true);
}

/** Without a piano: learn mode with taps on the on-screen keyboard, play mode without input. */
async function virtualRuns(n: Notebook, tag: string) {
  const page = n.page;
  const tap = async (pitch: number) => {
    const key = page.locator(`[data-testid="keyboard"] [data-pitch="${pitch}"]`);
    await key.dispatchEvent('pointerdown', { pointerId: 7, isPrimary: true });
    await key.dispatchEvent('pointerup', { pointerId: 7, isPrimary: true });
  };
  const hk = getScore('u4-haenschen')!;
  await page.goto(`${server.url}/ueben/u4-haenschen?modus=lern`);
  await ready(n);
  await shot(n, `20-run-${tag}-before`);
  const events = buildEvents(hk, { hands: 'R', fromMeasure: 0, toMeasure: 3 });
  await page.getByTestId('controls-more').click();
  await page.getByTestId('hands').locator('[data-value="R"]').click();
  await shot(n, `20-run-${tag}-optionen`);
  await page.getByTestId('controls-more').click();
  await page.getByTestId('start').click();
  await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
  for (let i = 0; i < 7; i++) {
    for (const x of events[i].notes) await tap(x.pitch);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
  }
  await sleep(500);
  await shot(n, `21-run-${tag}-lernen`);
  await page.getByTestId('stop').click();
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
  await shot(n, `24-run-${tag}-ergebnis`);
  await page.goto(`${server.url}/ueben/u2-lamm?modus=spiel&tempo=150`);
  await ready(n);
  await page.getByTestId('start').click();
  await sleep(700);
  await shot(n, `22-run-${tag}-einzaehler`);
  await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
  await sleep(2500);
  await shot(n, `23-run-${tag}-spielen`);
}

try {
  for (const [tag, viewport, colorScheme, midi] of [
    ['hoch-hell', PORTRAIT, 'light', true],
    ['quer-hell', LANDSCAPE, 'light', true],
    ['hoch-dunkel', PORTRAIT, 'dark', false],
    ['quer-dunkel', LANDSCAPE, 'dark', false],
  ] as const) {
    const skip = only && !only.some((o) => o.includes(tag) || !/hoch|quer/.test(o));
    if (skip && tag !== 'hoch-hell') continue;
    const n = await openNotebook(server.url, { sub, name: 'Alex' }, { midi: midi && !!emu, viewport, colorScheme, mobile: true, deviceScaleFactor: 2 });
    n.page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    if (tag === 'hoch-hell') await seed(n);
    if (skip) {
      await n.close();
      continue;
    }
    try {
      await pages(n, tag);
      await practiceRuns(n, tag, midi && !!emu);
    } finally {
      await n.close();
    }
  }
} finally {
  emu?.close();
  await server.stop();
}
