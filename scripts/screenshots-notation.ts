// Screenshots of the notation features (package A): lesson figures, articulation, slurs, repeats,
// whole rests, compound meters, enharmonic spelling and the result view with wrong notes.
// Phone (412×860), tablet (820×1180) and desktop (1280×900).
//   npm run build && node scripts/with-postgres.mjs npx tsx scripts/screenshots-notation.ts [output-dir]
// SHOTS=muster,elise limits the pages (substring match on the shot name).

import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { getScore } from '../src/shared/curriculum/index.js';
import { openNotebook, sleep, startServer, waitAttr, type Notebook } from '../tests/e2e/harness.js';
import { MidiKeyboardEmulator } from '../tools/midi-keyboard-emulator.js';

const out = process.argv[2] ?? 'screenshots-notation';
mkdirSync(out, { recursive: true });
const only = process.env.SHOTS?.split(',').filter(Boolean);
const want = (name: string) => !only || only.some((o) => name.includes(o));

const server = await startServer();
const sub = `notation-${randomUUID()}`;

const CUSTOM: Record<string, string> = {
  Artikulation: "tempo: 80\nR: c'4-1( d' e' f') | g'4-5-. g'-. g'-> g'-- | g'4( f' e' d') | c'8-1-. r c'-. r c'2-^ |\nL: c1-5 | <c e g>2-. <c e g>-. | <h, f g>1 | <c e g>1-^ |",
  Wiederholung: "tempo: 80\nR: |: c'4-1 d' e' f' | [1 g'2-5 e'2 :| [2 g'2 c'2 | e'4 e' d' d' | c'1 |\nL: |: c1-5 | [1 g1 :| [2 <c e g>1 | g1 | c1 |\nA: |: C:1 | [1 G:1 :| [2 C:1 | G7:1 | C:1",
  Barcarole: "takt: 6/8\ntonart: G\ntempo: 60\nR: g'8-1( a' h' d''4-5 h'8) | a'4. g'4 r8 | r2. | h'8-3 a' g' fis'4-2 a'8 | g'2.-1-^ |\nL: g4.-5 d'4.-1 | g4. d'4. | g8 h d' g h d' | r2. | <g h d'>2. |\nD: p:2. | cresc:2. | f:2. | dim:2. | p:2. |\nP: ped:2. | ped:2. | _:2. | ped:2. | ped:2. |",
};

const SIZES: Record<string, { viewport: { width: number; height: number }; mobile?: boolean; deviceScaleFactor?: number }> = {
  phone: { viewport: { width: 412, height: 860 }, mobile: true, deviceScaleFactor: 2 },
  tablet: { viewport: { width: 820, height: 1180 }, mobile: true, deviceScaleFactor: 1.5 },
  desktop: { viewport: { width: 1280, height: 900 } },
};

const shot = async (n: Notebook, name: string, fullPage = true) => {
  await sleep(450);
  await n.page.screenshot({ path: `${out}/${name}.png`, fullPage });
  const overflow = await n.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  console.log(`shot ${name}${overflow > 0 ? `  !! horizontal overflow ${overflow}px` : ''}`);
};
const ready = async (n: Notebook) => {
  await n.page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();
  await n.page.waitForFunction(() => Array.from(document.querySelectorAll('[data-testid="score-view"]')).every((e) => e.getAttribute('data-rendered') === 'true'));
};
const scoreOnly = async (n: Notebook, name: string) => {
  await sleep(450);
  await n.page.locator('.score-card').first().screenshot({ path: `${out}/${name}.png` });
  console.log(`shot ${name}`);
};

let seeded = false;
for (const [tag, size] of Object.entries(SIZES)) {
  const n = await openNotebook(server.url, { sub, name: 'Alex' }, { midi: false, ...size });
  const page = n.page;
  const go = (p: string) => page.goto(`${server.url}${p}`);
  if (!seeded) {
    seeded = true;
    for (const [title, source] of Object.entries(CUSTOM)) {
      const r = await page.request.post(`${server.url}/api/scores`, { data: { title, source } });
      if (!r.ok()) throw new Error(`${title}: ${r.status()} ${await r.text()}`);
    }
  }
  if (want(`muster-${tag}`)) { await go('/notation'); await ready(n); await shot(n, `01-muster-${tag}`); }
  if (want(`puls-${tag}`)) { await go('/lernpfad/u1-puls'); await ready(n); await shot(n, `02-lektion-puls-${tag}`); }
  const practice = async (name: string, id: string, names: boolean) => {
    if (!want(`${name}-${tag}`)) return;
    await go(`/ueben/${id}`);
    await ready(n);
    const more = page.getByTestId('controls-more');
    if (await more.isVisible().catch(() => false)) await more.click();
    const toggle = page.getByTestId('toggle-names');
    if (names) await toggle.check();
    else await toggle.uncheck();
    const backdrop = page.locator('.controls-backdrop');
    if (await backdrop.isVisible().catch(() => false)) await backdrop.click({ position: { x: 5, y: 5 } });
    await sleep(300);
    await scoreOnly(n, `${name}-${tag}`);
  };
  await practice('03-elise', 'u16-elise', true);
  await practice('04-artikulation', 'eigen-artikulation', false);
  await practice('05-wiederholung', 'eigen-wiederholung', false);
  await practice('06-barcarole', 'eigen-barcarole', false);
  await practice('07-ganze-pausen', 'u3-zwei-c', false);
  await practice('08-saints', 'u7-saints', false);
  await practice('09-alle-c', 'u1-c-finden', true);
  await practice('10-schwarze-tasten', 'u1-schwarze-tasten', true);
  await practice('11-arpeggio', 'u11-arpeggio-c', false);
  await n.close();
}

// result view with marks, legend and wrong notes (needs the MIDI keyboard emulator on snd-virmidi)
if (want('ergebnis')) {
  let emu: MidiKeyboardEmulator | null = null;
  try {
    emu = new MidiKeyboardEmulator().open();
  } catch (e) {
    console.warn(`no emulator, skipping the result shots: ${(e as Error).message}`);
  }
  if (emu) {
    for (const tag of ['desktop', 'phone'] as const) {
      const n = await openNotebook(server.url, { sub, name: 'Alex' }, SIZES[tag]);
      const page = n.page;
      const freude = getScore('u4-freude-beide')!;
      await page.goto(`${server.url}/ueben/u4-freude-beide?modus=spiel&tempo=100`);
      await ready(n);
      await page.getByTestId('start').click();
      const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
      const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
      await emu.playScore(freude, {
        bpm: 60_000 / beatMs, startAt: epoch + 18, jitterMs: 14,
        offsetMs: (nn, i) => (i === 9 ? 110 : i === 14 ? 240 : i === 22 ? -200 : nn.hand === 'L' ? 45 : 0),
        replacePitch: (_n, i) => (i === 27 ? 66 : i === 5 ? 63 : undefined), skip: (_n, i) => i === 31,
      });
      await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(n, `12-ergebnis-${tag}`);
      await scoreOnly(n, `12-ergebnis-noten-${tag}`);
      await n.close();
    }
    emu.close();
  }
}

await server.stop();
