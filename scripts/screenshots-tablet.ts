// Tablet screenshots (touch, portrait + landscape, light + dark) of every page, including the
// practice page before, during and after a run played by the MIDI keyboard emulator.
//   npm run build && node scripts/with-postgres.mjs npx tsx scripts/screenshots-tablet.ts [output-dir]
// Env: VIEWS=p,l,s (portrait 820×1180, landscape 1180×820, small 768×1024), SCHEMES=light,dark,
//      ONLY=<substring of shot names>, MIDI_EMU_DEV=/dev/snd/midiC1D2 (emulator port).

import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import postgres from 'postgres';
import { getScore } from '../src/shared/curriculum/index.js';
import { addDays, localDay } from '../src/shared/dates.js';
import { buildEvents } from '../src/shared/score.js';
import { learnPayload, playPayload } from '../tests/helpers.js';
import { openNotebook, sleep, startServer, waitAttr, type Notebook } from '../tests/e2e/harness.js';
import { MidiKeyboardEmulator } from '../tools/midi-keyboard-emulator.js';

const out = process.argv[2] ?? 'screenshots-tablet';
mkdirSync(out, { recursive: true });
const VIEWPORTS = { p: { width: 820, height: 1180 }, l: { width: 1180, height: 820 }, s: { width: 768, height: 1024 } } as const;
const views = (process.env.VIEWS ?? 'p,l,s').split(',') as (keyof typeof VIEWPORTS)[];
const schemes = (process.env.SCHEMES ?? 'light,dark').split(',') as ('light' | 'dark')[];
const only = process.env.ONLY;

const server = await startServer();
const sub = `demo-${randomUUID()}`;
let emu: MidiKeyboardEmulator | null = null;
try {
  emu = new MidiKeyboardEmulator().open();
} catch (e) {
  console.warn(`no emulator: ${(e as Error).message}`);
}

// ---- demo data (same as scripts/screenshots.ts)
{
  const seed = await openNotebook(server.url, { sub, name: 'Alex' }, { midi: false });
  const post = async (path: string, data: unknown, method = 'POST') => {
    const r = await seed.page.request.fetch(`${server.url}/api${path}`, { method, data: data as never });
    if (!r.ok()) throw new Error(`${path}: ${r.status()} ${await r.text()}`);
    return r.status() === 204 ? null : r.json();
  };
  await post('/settings', { goals: 'Weihnachtslieder begleiten; irgendwann den Anfang von Für Elise.', bossId: 'u16-elise', calibratedAt: new Date().toISOString(), latencyMs: 18 }, 'PUT');
  for (const l of ['u1-haltung', 'u1-schwarze-tasten', 'u1-tastatur', 'u1-puls', 'u2-violinschluessel', 'u2-schritte', 'u2-erstes-lied', 'u2-terzen', 'u3-klaviersystem']) await post(`/lessons/${l}`, { completed: true }, 'PUT');
  const learned = ['u1-finger-rechts', 'u1-c-finden', 'u1-weisse-tasten', 'u1-schwarze-tasten', 'u1-puls-viertel', 'u1-puls-links', 'u2-leitnoten', 'u2-schritte', 'u2-treppauf', 'u2-fuenfton', 'u2-terzen',
    'u2-lamm', 'u2-freude', 'u3-leitnoten-bass', 'u3-zwei-c', 'u3-schritte-links', 'u3-terzen-links', 'u3-fuenfton-links', 'u3-mondschein', 'u3-frage-antwort', 'u4-lamm-beide'];
  for (const id of learned) await post('/attempts', learnPayload(id));
  for (const [id, tempos] of Object.entries({
    'u2-lamm': [60, 60, 60, 70, 70, 70, 80, 80, 80, 90, 100], 'u2-freude': [60, 60, 60, 70, 80, 80], 'u2-treppauf': [80, 100, 100, 100], 'u2-fuenfton': [80, 90],
    'u3-mondschein': [60, 60, 60, 70, 70], 'u1-puls-viertel': [100], 'u3-frage-antwort': [60, 60], 'u4-lamm-beide': [60],
  })) for (const t of tempos) await post('/attempts', playPayload(id, { tempoPct: t }));
  await post('/attempts', playPayload('u4-lamm-beide', { tempoPct: 60, offsetMs: (n) => (n.hand === 'L' ? 85 : -15), skip: (n) => n.hand === 'R' && n.start === 13 }));
  const rng = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (let k = 0; k < 6; k++) {
    await post('/drills', { clientId: randomUUID(), kind: 'noten', durationMs: 150_000, total: 20, correct: 17,
      reviews: Array.from({ length: 20 }, (_, i) => ({ cardId: `r:t:${[60, 62, 64, 65, 67][i % 5]}`, correct: !(i % 5 === 3 && rng() < 0.6), rtMs: 2600 - k * 260 + rng() * 500, answered: 64 })) });
  }
  await post('/scores', { title: 'Abendstimmung', source: "takt: 3/4\ntempo: 84\nR: e'4-3 g' e' | d'2. | c'4 e' g' | e'2. |\nL: c2.-5 | g,2. | c2. | c2. |" });
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  const today = localDay();
  await sql`DELETE FROM practice_days WHERE user_id = ${sub}`;
  for (let d = 0; d < 24; d++) {
    if ([3, 8, 9, 15, 16, 20].includes(d)) continue;
    await sql`INSERT INTO practice_days (user_id, day, seconds, sessions) VALUES (${sub}, ${addDays(today, -d)}, ${Math.round(600 + rng() * 1100)}, 2)`;
  }
  await sql`UPDATE attempts SET day = (${today}::date - (id % 20)::int) WHERE user_id = ${sub}`;
  await sql`INSERT INTO teacher_notes (user_id, topic, content) VALUES
    (${sub}, 'Ziele', 'Möchte bis Weihnachten zwei Lieder mit Akkorden begleiten.'),
    (${sub}, 'Timing linke Hand', 'Linke Hand schleppt bei zweihändigen Stücken um 80–90 ms.')`;
  await sql`INSERT INTO chat_messages (user_id, role, kind, content, tools) VALUES
    (${sub}, 'user', 'evaluation', 'Stunde auswerten', '[]'),
    (${sub}, 'assistant', 'evaluation', ${'Heute hast du „Kleines Lamm mit Grundtönen“ zweimal im Spielmodus bei 60 % gespielt – einmal sauber, einmal nicht.\n\n- **Gut:** Die rechte Hand sitzt.\n- **Baustelle:** Die linke Hand kam im Schnitt 85 ms zu spät.\n\nFür morgen: zuerst links allein mit Metronom, dann Takt 3–4 in der Schleife, dann das Ganze.'}, '["get_profile","get_recent_attempts"]'),
    (${sub}, 'user', 'chat', 'Eher verkrampft, vor allem der kleine Finger.', '[]'),
    (${sub}, 'assistant', 'chat', ${'Das ist typisch und gut, dass du es merkst. Nach dem Anschlag darf der Finger fast alles Gewicht loslassen.'}, '["add_teacher_note"]')`;
  await sql.end();
  await post('/plan/regenerate', {});
  await seed.close();
}

const ready = (n: Notebook) => n.page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();

for (const scheme of schemes) {
  for (const v of views) {
    const tag = `${v}-${scheme}`;
    const want = (name: string) => !only || only.split(',').some((o) => `${name}-${tag}`.includes(o));
    const nb = await openNotebook(server.url, { sub, name: 'Alex' }, { midi: !!emu, viewport: VIEWPORTS[v], colorScheme: scheme, hasTouch: true });
    const page = nb.page;
    page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    const shot = async (name: string, fullPage = false) => {
      await sleep(350);
      await page.screenshot({ path: `${out}/${name}-${tag}.png` });
      // fullPage screenshots drop the touch emulation (pointer: coarse), so scroll instead
      if (fullPage) {
        const h = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
        for (let k = 1, y = 0; k <= 3 && y < h; k++) {
          y = Math.min(h, k * Math.round(VIEWPORTS[v].height * 0.85));
          await page.evaluate((top) => window.scrollTo(0, top), y);
          await sleep(250);
          await page.screenshot({ path: `${out}/${name}-${tag}-${k + 1}.png` });
        }
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      console.log(`shot ${name}-${tag}`);
    };
    const visit = async (name: string, path: string, wait?: () => Promise<unknown>, full = true) => {
      if (!want(name)) return;
      await page.goto(`${server.url}${path}`);
      if (wait) await wait();
      await shot(name, full);
    };

    // select the emulator's port so the app knows a piano is connected
    if (emu) {
      await page.goto(`${server.url}/einstellungen`);
      await waitAttr(page, 'midi-section', 'data-inputs', (x) => x.includes(emu!.device.portName));
      await page.getByTestId('midi-input-select').selectOption({ label: emu.device.portName });
      await waitAttr(page, 'midi-section', 'data-active', (x) => x === emu!.device.portName);
      await sleep(300);
    }

    await visit('01-heute', '/', () => page.getByTestId('plan-item').first().waitFor());
    await visit('02-lernpfad', '/lernpfad');
    await visit('03-lektion', '/lernpfad/u6-g7');
    await visit('03b-lektion-notenbild', '/lernpfad/u1-puls', () => ready(nb));
    await visit('04-ueben-akkorde', '/ueben/u6-weihnachtsmann-akkorde', () => ready(nb));
    await visit('04b-ueben-elise', '/ueben/u16-elise', () => ready(nb));

    if (emu && want('05-ueben-lernmodus')) {
      const hk = getScore('u4-haenschen')!;
      await page.goto(`${server.url}/ueben/u4-haenschen?modus=lern`);
      await ready(nb);
      await sleep(300);
      await shot('05a-ueben-vorher', false);
      await page.getByTestId('start').click();
      await waitAttr(page, 'practice', 'data-phase', (x) => x === 'running');
      const events = buildEvents(hk);
      for (let i = 0; i < 9; i++) {
        if (i === 5) await emu.playNote(66, { holdMs: 40 });
        for (const n of events[i].notes) emu.noteOn(n.pitch, 70);
        await waitAttr(page, 'learn-progress', 'data-index', (x) => x === String(i + 1));
        for (const n of events[i].notes) emu.noteOff(n.pitch);
      }
      emu.noteOn(61, 60);
      await sleep(120);
      await shot('05-ueben-lernmodus', false);
      emu.noteOff(61);
      await page.getByTestId('stop').click();
    }
    if (want('04c-ueben-optionen')) {
      await page.goto(`${server.url}/ueben/u4-lamm-beide`);
      await ready(nb);
      await page.getByTestId('controls-more').click();
      await shot('04c-ueben-optionen', false);
      await page.getByTestId('controls-more').click();
      await page.getByTestId('focus-toggle').click();
      await sleep(500);
      await shot('04d-ueben-fokus', false);
      await page.getByTestId('focus-toggle').click();
    }
    if (emu && want('07-ueben-ergebnis')) {
      const freude = getScore('u4-freude-beide')!;
      await page.goto(`${server.url}/ueben/u4-freude-beide?modus=spiel&tempo=100`);
      await ready(nb);
      if (await page.getByTestId('controls-more').isVisible()) await page.getByTestId('controls-more').click();
      await page.getByTestId('toggle-names').uncheck();
      if (await page.getByTestId('controls-more').isVisible()) await page.getByTestId('controls-more').click();
      await page.getByTestId('start').click();
      const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (x) => x !== ''));
      const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
      await sleep(900);
      await shot('06-ueben-einzaehler', false);
      const playing = emu.playScore(freude, {
        bpm: 60_000 / beatMs, startAt: epoch + 18, jitterMs: 14,
        offsetMs: (n, i) => (i === 9 ? 110 : i === 14 ? 240 : i === 22 ? -200 : n.hand === 'L' ? 45 : 0),
        replacePitch: (_n, i) => (i === 27 ? 66 : undefined), skip: (_n, i) => i === 31,
      });
      await sleep(4 * beatMs + 6 * beatMs);
      await shot('06b-ueben-spielmodus', false);
      await playing;
      await waitAttr(page, 'result', 'data-saved', (x) => x === 'true', 40_000);
      await shot('07-ueben-ergebnis', true);
    }

    await visit('08-trainer', '/trainer');
    if (want('09-notenlesen')) {
      await page.goto(`${server.url}/trainer/noten?offen=1`);
      await shot('09a-notenlesen-start', false);
      await page.getByTestId('reading-start').click();
      await waitAttr(page, 'reading', 'data-phase', (x) => x === 'question');
      await shot('09-notenlesen', false);
    }
    await visit('10-rhythmus', '/trainer/rhythmus?offen=1', () => ready(nb));
    if (want('11-intervalle')) {
      await page.goto(`${server.url}/trainer/intervalle?offen=1`);
      await page.getByTestId('intervals-start').click();
      await ready(nb);
      await shot('11-intervalle', true);
    }
    await visit('11b-blattspiel', '/trainer/blattspiel?offen=1', () => ready(nb), false);
    await visit('11c-gehoer', '/trainer/gehoer?offen=1', () => page.getByTestId('ear').waitFor(), false);
    if (want('12-stuecke')) {
      await page.goto(`${server.url}/stuecke`);
      await shot('12a-stuecke', true);
      await page.getByTestId('new-piece').click();
      await page.locator('#piece-title').fill('Mein erstes Lied');
      await ready(nb);
      await shot('12-stuecke-editor', true);
    }
    await visit('13-lehrer', '/lehrer', () => page.locator('.msg.assistant').first().waitFor());
    await visit('14-fortschritt', '/fortschritt', () => page.getByTestId('progress-pieces').waitFor());
    await visit('15-einstellungen', '/einstellungen');
    await nb.close();
  }
}

emu?.close();
await server.stop();
