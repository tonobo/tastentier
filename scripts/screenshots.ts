// Takes screenshots of the main pages with realistic demo data.
//   npm run build && node scripts/with-postgres.mjs npx tsx scripts/screenshots.ts [output-dir]
// Uses the MIDI keyboard emulator when snd-virmidi is available (for live practice shots).

import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import postgres from 'postgres';
import { getScore } from '../src/shared/curriculum/index.js';
import { addDays, localDay } from '../src/shared/dates.js';
import { buildEvents } from '../src/shared/score.js';
import { learnPayload, playPayload } from '../tests/helpers.js';
import { openNotebook, sleep, startServer, waitAttr, type Notebook } from '../tests/e2e/harness.js';
import { MidiKeyboardEmulator } from '../tools/midi-keyboard-emulator.js';

const out = process.argv[2] ?? 'screenshots';
mkdirSync(out, { recursive: true });

const server = await startServer();
const sub = `demo-${randomUUID()}`;
let emu: MidiKeyboardEmulator | null = null;
try {
  emu = new MidiKeyboardEmulator().open();
} catch (e) {
  console.warn(`no emulator: ${(e as Error).message}`);
}

const nb = await openNotebook(server.url, { sub, name: 'Alex' }, { midi: !!emu });
const page = nb.page;
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
const post = async (path: string, data: unknown, method = 'POST') => {
  const r = await page.request.fetch(`${server.url}/api${path}`, { method, data: data as never });
  if (!r.ok()) throw new Error(`${path}: ${r.status()} ${await r.text()}`);
  return r.status() === 204 ? null : r.json();
};
const shot = async (n: Notebook, name: string, fullPage = true) => {
  await sleep(350);
  await n.page.screenshot({ path: `${out}/${name}.png`, fullPage });
  console.log(`shot ${name}`);
};
const ready = (n: Notebook) => n.page.locator('[data-testid="score-view"][data-rendered="true"]').first().waitFor();

// ---- demo data: three weeks of practice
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
await post('/drills', { clientId: randomUUID(), kind: 'rhythmus', durationMs: 90_000, total: 1, correct: 1, detail: { level: 0, cleanRuns: 1 } });
await post('/scores', { title: 'Abendstimmung', source: "takt: 3/4\ntempo: 84\nR: e'4-3 g' e' | d'2. | c'4 e' g' | e'2. |\nL: c2.-5 | g,2. | c2. | c2. |" });

// spread the practice over the last three weeks (demo only: rewrite the days directly)
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
const today = localDay();
await sql`DELETE FROM practice_days WHERE user_id = ${sub}`;
for (let d = 0; d < 24; d++) {
  if ([3, 8, 9, 15, 16, 20].includes(d)) continue;
  await sql`INSERT INTO practice_days (user_id, day, seconds, sessions) VALUES (${sub}, ${addDays(today, -d)}, ${Math.round(600 + rng() * 1100)}, 2)`;
}
await sql`UPDATE drill_sessions SET day = (${today}::date - ((id % 6) * 4)::int), created_at = now() - ((id % 6) * 4) * interval '1 day' WHERE user_id = ${sub}`;
await sql`UPDATE attempts SET day = (${today}::date - (id % 20)::int) WHERE user_id = ${sub}`;
await sql`INSERT INTO teacher_notes (user_id, topic, content) VALUES
  (${sub}, 'Ziele', 'Möchte bis Weihnachten zwei Lieder mit Akkorden begleiten. Langfristig: Anfang von Für Elise.'),
  (${sub}, 'Timing linke Hand', 'Linke Hand schleppt bei zweihändigen Stücken um 80–90 ms. Links allein mit Metronom, dann zusammen bei 60 %.')`;
await sql`INSERT INTO chat_messages (user_id, role, kind, content, tools) VALUES
  (${sub}, 'user', 'evaluation', 'Stunde auswerten', '[]'),
  (${sub}, 'assistant', 'evaluation', ${'Heute hast du „Kleines Lamm mit Grundtönen“ zweimal im Spielmodus bei 60 % gespielt – einmal sauber, einmal nicht.\n\n- **Gut:** Die rechte Hand sitzt. Im sauberen Durchlauf waren alle 34 Töne „perfekt“, der Anschlag gleichmäßig.\n- **Baustelle:** Im zweiten Durchlauf kam die linke Hand im Schnitt 85 ms zu spät, und in Takt 4 fehlte rechts ein Ton. Das passt zu meiner Notiz von letzter Woche.\n\nFür morgen: zuerst links allein mit Metronom, dann Takt 3–4 in der Schleife, dann das Ganze. Lieber drei ruhige Durchläufe als fünf hastige.\n\nEine Frage, die ich aus den Daten nicht sehe: Fühlt sich die linke Hand beim Halten der Ganzen locker an, oder drückst du nach?'}, '["get_profile","get_recent_attempts","update_teacher_note","set_daily_plan"]'),
  (${sub}, 'user', 'chat', 'Eher verkrampft, vor allem der kleine Finger.', '[]'),
  (${sub}, 'assistant', 'chat', ${'Das ist typisch und gut, dass du es merkst. Nach dem Anschlag darf der Finger fast alles Gewicht loslassen – die Taste bleibt auch mit wenig Druck unten. Probier morgen beim Aufwärmen: Ton anschlagen, dann bewusst locker lassen, ohne dass die Taste hochkommt. Ich habe es mir notiert und frage in ein paar Tagen nach.'}, '["add_teacher_note"]')`;
await sql.end();
await post('/plan/regenerate', {});

// ---- pages
await page.goto(server.url);
await page.getByTestId('plan-item').first().waitFor();
await shot(nb, '01-heute');
await page.goto(`${server.url}/lernpfad`);
await shot(nb, '02-lernpfad');
await page.goto(`${server.url}/lernpfad/u6-g7`);
await shot(nb, '03-lektion');
await page.goto(`${server.url}/lernpfad/u1-puls`);
await ready(nb);
await shot(nb, '03b-lektion-notenbild');
await page.goto(`${server.url}/ueben/u6-weihnachtsmann-akkorde`);
await ready(nb);
await shot(nb, '04-ueben-akkorde');

if (emu) {
  // learn mode, halfway through
  const hk = getScore('u4-haenschen')!;
  await page.goto(`${server.url}/ueben/u4-haenschen?modus=lern`);
  await ready(nb);
  await sleep(300);
  await page.getByTestId('start').click();
  await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
  const events = buildEvents(hk);
  for (let i = 0; i < 9; i++) {
    if (i === 5) await emu.playNote(66, { holdMs: 40 });
    for (const n of events[i].notes) emu.noteOn(n.pitch, 70);
    await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
    for (const n of events[i].notes) emu.noteOff(n.pitch);
  }
  emu.noteOn(61, 60);
  await sleep(120);
  await shot(nb, '05-ueben-lernmodus');
  emu.noteOff(61);
  await page.getByTestId('stop').click();

  // play mode with deliberate mistakes → result view
  const freude = getScore('u4-freude-beide')!;
  await page.goto(`${server.url}/ueben/u4-freude-beide?modus=spiel&tempo=100`);
  await ready(nb);
  await page.getByTestId('toggle-names').uncheck();
  await page.getByTestId('start').click();
  const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
  const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
  await sleep(900);
  await shot(nb, '06-ueben-einzaehler', false);
  await emu.playScore(freude, {
    bpm: 60_000 / beatMs, startAt: epoch + 18, jitterMs: 14,
    offsetMs: (n, i) => (i === 9 ? 110 : i === 14 ? 240 : i === 22 ? -200 : n.hand === 'L' ? 45 : 0),
    replacePitch: (_n, i) => (i === 27 ? 66 : undefined), skip: (_n, i) => i === 31,
  });
  await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
  await shot(nb, '07-ueben-ergebnis');
}

await page.goto(`${server.url}/trainer`);
await shot(nb, '08-trainer');
await page.goto(`${server.url}/trainer/noten?offen=1`);
await page.getByTestId('reading-start').click();
await waitAttr(page, 'reading', 'data-phase', (v) => v === 'question');
await shot(nb, '09-notenlesen');
await page.goto(`${server.url}/trainer/rhythmus?offen=1`);
await ready(nb);
await shot(nb, '10-rhythmus');
await page.goto(`${server.url}/trainer/intervalle?offen=1`);
await page.getByTestId('intervals-start').click();
await ready(nb);
await shot(nb, '11-intervalle');
await page.goto(`${server.url}/trainer/blattspiel?offen=1`);
await ready(nb);
await shot(nb, '11b-blattspiel');
await page.goto(`${server.url}/trainer/gehoer?offen=1`);
await page.getByTestId('ear').waitFor();
await shot(nb, '11c-gehoer');
await page.goto(`${server.url}/stuecke`);
await page.getByTestId('new-piece').click();
await page.locator('#piece-title').fill('Mein erstes Lied');
await ready(nb);
await shot(nb, '12-stuecke');
await page.goto(`${server.url}/lehrer`);
await page.locator('.msg.assistant').first().waitFor();
await shot(nb, '13-lehrer');
await page.goto(`${server.url}/fortschritt`);
await page.getByTestId('progress-pieces').waitFor();
await shot(nb, '14-fortschritt');
await page.goto(`${server.url}/einstellungen`);
await shot(nb, '15-einstellungen');

// dark mode and tablet width
const dark = await openNotebook(server.url, { sub, name: 'Alex' }, { midi: false, colorScheme: 'dark' });
await dark.page.goto(server.url);
await dark.page.getByTestId('plan-item').first().waitFor();
await shot(dark, '16-heute-dunkel');
await dark.page.goto(`${server.url}/ueben/u15-menuett`);
await ready(dark);
await shot(dark, '17-ueben-dunkel');
await dark.page.goto(`${server.url}/fortschritt`);
await dark.page.getByTestId('progress-pieces').waitFor();
await shot(dark, '18-fortschritt-dunkel');
await dark.close();
const tablet = await openNotebook(server.url, { sub, name: 'Alex' }, { midi: false, viewport: { width: 820, height: 1100 } });
await tablet.page.goto(server.url);
await tablet.page.getByTestId('plan-item').first().waitFor();
await shot(tablet, '19-heute-tablet');
await tablet.page.goto(`${server.url}/ueben/u16-elise`);
await ready(tablet);
await shot(tablet, '20-ueben-tablet');
await tablet.close();

emu?.close();
await nb.close();
await server.stop();
