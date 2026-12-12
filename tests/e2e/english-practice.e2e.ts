// English UI of the practice page and the trainers, end to end with the MIDI keyboard emulator: the language
// is switched with the selector in the settings, then a play-mode run, a learn-mode run, a rhythm pattern and
// a note-reading round are done and their texts are checked. The German UI is covered by the other suites.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getScore } from '../../src/shared/curriculum';
import { generateRhythm } from '../../src/shared/rhythm';
import { buildEvents } from '../../src/shared/score';
import { nowEpoch, MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { expectEnglishPage } from './english';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

const SUB = `e2e-english-${randomUUID()}`;
let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const api = async <T = any>(path: string, init?: { method?: string; data?: unknown }): Promise<T> => {
  const res = await nb.page.request.fetch(`${server.url}/api${path}`, { method: init?.method ?? 'GET', data: init?.data as never });
  if (!res.ok()) throw new Error(`${path}: HTTP ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
};

const scoreReady = () => nb.page.getByTestId('score-view').and(nb.page.locator('[data-rendered="true"]')).first().waitFor();

/** German words of the practice page and the trainers that must not show up once the language is English. */
const GERMAN = /Sauber|Durchl[aä]uf|Töne|Tönen|Takt|Stufe|Runde|richtig|daneben|verpasst|perfekt|Noch |Nächste|Abbrechen|Verlauf|Lernen|Spielen|Hände|Wiederholen|Vorspielen|Fällige|Karten/;

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 23 }).open();
  nb = await openNotebook(server.url, { sub: SUB, name: 'English Tester' });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  const page = nb.page;
  await page.goto(`${server.url}/einstellungen`);
  await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
  // the browser locale of the harness is de-DE: the app starts in German and is switched by the learner
  await page.waitForFunction(() => document.documentElement.lang === 'de');
  await page.getByTestId('language').locator('button[data-value="en"]').click();
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  for (let i = 0; i < 100 && (await api('/state')).settings.language !== 'en'; i++) await sleep(50);
  expect((await api('/state')).settings.language).toBe('en');
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
  const errors = server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? [];
  expect(errors).toEqual([]);
});

describe('practice page and trainers in English', () => {
  it('play mode: controls, count-in run, result panel and history are English', async () => {
    const page = nb.page;
    const score = getScore('u2-treppauf')!;
    await page.goto(`${server.url}/ueben/u2-treppauf?modus=spiel&tempo=100`);
    await scoreReady();
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
    expect(await page.getByTestId('tempo-value').textContent()).toBe('100%');
    expect(await page.getByTestId('start').textContent()).toBe('Start playing');
    expect(await page.getByTestId('demo').textContent()).toBe('Demo');
    expect(await page.getByTestId('mode').locator('button').allTextContents()).toEqual(['Learn', 'Play', 'Echo']);
    expect(await page.getByTestId('mode').getAttribute('aria-label')).toBe('Mode');
    expect(await page.getByTestId('focus-toggle').getAttribute('aria-label')).toBe('Focus');
    const controls = (await page.locator('section.controls').textContent())!;
    for (const label of ['Tempo', 'Ladder: 60%', 'Loop (bars)', 'Note names', 'Highlight keys', 'Counts', 'Metronome', 'Play again and again']) expect(controls, label).toContain(label);
    expect(controls).not.toMatch(GERMAN);
    expect(await page.getByLabel('from bar').count()).toBe(1);
    expect(await page.locator('.practice-head').textContent()).toContain('4/4 time · target tempo ♩ = 80');
    // the quarter note is drawn (no fallback-font gap before the "="); the character stays for screen readers
    expect(await page.locator('.practice-head .note-glyph svg').count()).toBe(1);
    expect(await page.locator('.score-host svg').first().getAttribute('aria-label')).toMatch(/^Score: /);
    const guide = page.getByTestId('quick-guide');
    expect(await guide.locator('summary').textContent()).toBe('Quick guide: how to practise here');
    expect(await guide.textContent()).toContain('Three clean runs in a row unlock the next step');
    expect(await guide.textContent()).not.toMatch(GERMAN);
    expect(await page.locator('section.history').textContent()).toContain('No attempts yet.');
    await expectEnglishPage(page, 'Practice before the run');

    // a run with one late and one wrong note
    await page.getByTestId('start').click();
    const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
    const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
    expect(epoch).toBeGreaterThan(nowEpoch());
    expect(await page.getByTestId('stop').textContent()).toBe('Cancel');
    await emu.playScore(score, { bpm: 60_000 / beatMs, startAt: epoch, offsetMs: (_n, i) => (i === 5 ? 260 : 0), replacePitch: (_n, i) => (i === 7 ? 61 : undefined) });
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
    const result = page.getByTestId('result');
    expect(await result.getAttribute('data-clean')).toBe('false');
    expect(await result.locator('h2').textContent()).toBe('Not clean yet');
    expect(await result.locator('.chips .chip').allTextContents()).toEqual([
      `${await result.getAttribute('data-perfekt')} perfect`, `${await result.getAttribute('data-gut')} good`, `${await result.getAttribute('data-ok')} ok`,
      `${await result.getAttribute('data-verpasst')} missed`, '1 wrong key',
    ]);
    const text = (await result.textContent())!;
    for (const part of ['Notes hit', 'Timing', 'Tendency', '1× clearly too late.', 'Marked orange (early) or violet (late) in the score.', 'Wrong keys: ', 'A loop is worthwhile here', 'Clean means: nothing missed, nothing wrong and at least']) {
      expect(text, part).toContain(part);
    }
    expect(text).toMatch(/Practise bar \d+/);
    expect(text).toMatch(/Wrong keys: \S+ \(bar \d+\)/);
    expect(text).not.toMatch(GERMAN);
    expect(await page.getByTestId('score-legend').locator('li').allTextContents()).toEqual(['perfect', 'good', 'ok', 'too early', 'too late', 'missed', '×wrong key']);
    expect(await page.getByTestId('score-legend').getAttribute('aria-label')).toBe('Colours in the score');

    // the attempt is listed in the history, with an English date and badge
    const history = page.getByTestId('history');
    await history.locator('tbody tr').first().waitFor();
    expect(await history.locator('thead th').allTextContents()).toEqual(['When', 'Mode', 'Tempo', 'Result', '']);
    const row = (await history.locator('tbody tr').first().locator('td').allTextContents()).map((s) => s.trim());
    expect(row[1]).toBe('Play');
    expect(row[2]).toBe('100% · names'); // note names were on during the run
    expect(row[3]).toMatch(/^Timing \d+%$/);
    expect(row[4]).toBe('Listen');
    expect(row[0]).toMatch(/^\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec),? \d{2}:\d{2}$/);
    await expectEnglishPage(page, 'Practice with play result');

    // a problem bar becomes a loop: the hint line names it in English
    await page.getByTestId('problem-measure').first().click();
    const info = (await page.getByTestId('passage-info').textContent())!;
    await expectEnglishPage(page, 'Practice with a loop');
    expect(info).toMatch(/^Loop \(bar \d+\): its own small ladder – step 60%, 0 of 3 clean runs in play mode\. Stars are awarded for the whole piece with all bars\.$/);
  });

  it('play mode: a clean run says what comes next', async () => {
    const page = nb.page;
    const score = getScore('u2-treppauf')!;
    await page.goto(`${server.url}/ueben/u2-treppauf?modus=spiel&tempo=60`);
    await scoreReady();
    await page.getByTestId('start').click();
    const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
    const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
    await emu.playScore(score, { bpm: 60_000 / beatMs, startAt: epoch });
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
    const result = page.getByTestId('result');
    expect(await result.getAttribute('data-clean')).toBe('true');
    expect(await result.locator('h2').textContent()).toBe('Clean run');
    expect(await result.locator('.chips .chip').last().textContent()).toBe('0 wrong keys');
    expect(await page.getByTestId('next-step').textContent()).toBe('2 more clean runs in a row until the next step.');
    expect(await result.textContent()).not.toMatch(GERMAN);
    await expectEnglishPage(page, 'Practice with clean result');
  });

  it('learn mode: progress line, result and the hint towards play mode are English', async () => {
    const page = nb.page;
    const score = getScore('u2-treppauf')!;
    await page.goto(`${server.url}/ueben/u2-treppauf?modus=lern`);
    await scoreReady();
    expect(await page.getByTestId('start').textContent()).toBe('Start learning');
    await page.getByTestId('start').click();
    await waitAttr(page, 'practice', 'data-phase', (v) => v === 'running');
    const events = buildEvents(score);
    expect(await page.getByTestId('learn-progress').textContent()).toBe(`0 / ${events.length} · wrong keys: 0`);
    for (let i = 0; i < events.length; i++) {
      if (i === 3) {
        await emu.playNote(events[i].notes[0].pitch + 1, { holdMs: 50 });
        await waitAttr(page, 'learn-progress', 'data-wrong', (v) => v === '1');
        expect(await page.getByTestId('learn-progress').textContent()).toBe(`3 / ${events.length} · wrong keys: 1`);
      }
      for (const n of events[i].notes) emu.noteOn(n.pitch, emu.humanVelocity());
      if (i < events.length - 1) await waitAttr(page, 'learn-progress', 'data-index', (v) => v === String(i + 1));
      for (const n of events[i].notes) emu.noteOff(n.pitch);
      await sleep(30);
    }
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true');
    const result = page.getByTestId('result');
    expect(await result.getAttribute('data-mode')).toBe('learn');
    expect(await result.locator('h2').textContent()).toBe('Played through with few mistakes');
    const chips = await result.locator('.chips .chip').allTextContents();
    expect(chips[0]).toBe(`${score.notes.length} notes`);
    expect(chips[1]).toBe('1 wrong key');
    expect(chips[2]).toMatch(/^\d+ highlights?$/);
    expect(chips[3]).toMatch(/^\d+ s$/);
    const text = (await result.textContent())!;
    expect(text).toContain('A loop is worthwhile here');
    // one wrong key: once more without a slip before the metronome (the play-mode step stays on offer)
    expect(text).toMatch(/Almost: one wrong key\. Play it once more without a wrong key – then with the metronome at \d+%\./);
    expect(text).not.toMatch(GERMAN);
    await expectEnglishPage(page, 'Practice with learn result');
  });

  it('trainer hub and rhythm trainer: one pattern tapped to the metronome', async () => {
    const page = nb.page;
    await api('/lessons/u1-puls', { method: 'PUT', data: { completed: true } });
    await page.goto(`${server.url}/trainer`);
    const tile = page.getByTestId('tile-rhythmus');
    await tile.waitFor();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Trainers');
    expect(await tile.getAttribute('data-locked')).toBe('false');
    expect(await tile.locator('h2').textContent()).toBe('Rhythm trainer');
    expect(await tile.textContent()).toContain('Tap patterns on one key to the metronome.');
    expect(await tile.locator('.tile-meta').textContent()).toMatch(/^Stage 1\/7 · .+ · 0\/3 patterns clean$/);
    expect(await page.getByTestId('tile-noten').locator('h2').textContent()).toBe('Note-reading trainer');
    expect(await page.getByTestId('tile-blattspiel').locator('h2').textContent()).toBe('Sight-reading');
    expect(await page.getByTestId('tile-gehoer').locator('h2').textContent()).toBe('Listen and play back');
    expect(await page.getByTestId('tile-intervalle').locator('h2').textContent()).toBe('Intervals and chords');
    // locked trainers name the lesson that opens them, by its English title
    expect(await page.getByTestId('tile-noten').locator('.tile-meta').textContent()).toMatch(/unlocks with the lesson “Treble clef and landmark notes”/);
    await expectEnglishPage(page, 'Trainer hub');

    await tile.click();
    await waitAttr(page, 'rhythm', 'data-locked', (v) => v === 'false');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Rhythm trainer');
    expect(await page.locator('.crumbs').textContent()).toBe('Trainers');
    expect(await page.getByTestId('rhythm-count-hint').textContent()).toMatch(/^♩ = 60 · count out loud “.+”$/);
    expect(await page.getByTestId('rhythm-stage').locator('.label').textContent()).toBe('Stage 1 of 7 · 0/3 patterns clean at the first attempt');
    // only one stage is open: no stage picker, the stage box says where you are
    expect(await page.getByTestId('rhythm-levels').count()).toBe(0);
    expect(await page.getByTestId('trainer-lead').textContent()).toContain('Reading rhythm');
    expect(await page.getByTestId('trainer-howto').locator('summary').textContent()).toBe('How it works');
    expect(await page.getByTestId('answer-with').textContent()).toBe('Tap on any key of your piano.');
    expect(await page.getByTestId('rhythm-start').textContent()).toBe('Start');
    expect(await page.getByTestId('rhythm-stage').innerText()).toContain('Quarter and half notes');
    await expectEnglishPage(page, 'Rhythm trainer');

    const el = page.getByTestId('rhythm');
    const score = generateRhythm(Number(await el.getAttribute('data-level')), Number(await el.getAttribute('data-seed')));
    await page.getByTestId('rhythm-start').click();
    const epoch = Number(await waitAttr(page, 'rhythm', 'data-start-epoch', (v) => v !== ''));
    const beatMs = Number(await el.getAttribute('data-beat-ms'));
    await emu.playScore(score, { bpm: 60_000 / beatMs, startAt: epoch, offsetMs: () => -60 });
    await waitAttr(page, 'rhythm', 'data-saved', (v) => v === 'true', 40_000);
    const result = page.getByTestId('rhythm-result');
    expect(await result.getAttribute('data-clean')).toBe('true');
    expect(await result.locator('h2').textContent()).toBe('Clean and in time');
    expect((await result.locator('.chips .chip').allTextContents()).map((c) => c.replace(/^\d+ /, ''))).toEqual(['perfect', 'good', 'ok', 'missed', 'extra']);
    expect(await page.getByTestId('rhythm-tendency').textContent()).toMatch(/^Clean – on average a touch before the click \(\d+ ms\), no problem\.$/);
    expect(await page.getByTestId('rhythm-next').textContent()).toBe('Next pattern');
    expect(await page.getByTestId('rhythm-again').textContent()).toBe('Same one again');
    expect(await page.getByTestId('rhythm-counter').textContent()).toBe('1/3');
    await expectEnglishPage(page, 'Rhythm trainer with result');
  });

  it('note-reading trainer: a round with a wrong answer, summary with English numbers', async () => {
    const page = nb.page;
    await api('/lessons/u2-violinschluessel', { method: 'PUT', data: { completed: true } });
    await page.goto(`${server.url}/trainer/noten`);
    await waitAttr(page, 'reading', 'data-locked', (v) => v === 'false');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Note-reading trainer');
    const intro = (await page.locator('.trainer .card').first().textContent())!;
    expect(intro).toContain('A note appears on the staff.');
    expect(intro).toContain('Play the matching key – in the right octave.');
    expect(await page.getByTestId('trainer-lead').textContent()).toContain('Read instead of playing from memory');
    expect((await page.getByTestId('reading-mode').locator('button').allTextContents())).toEqual(['Notes', '♯ ♭ Black keys']);
    expect(intro).toContain('Stage 1 of 7');
    expect(intro).toMatch(/\d+ cards? due/);
    expect(intro).toContain('best streak: 0 right in a row');
    expect(await page.getByTestId('reading-start').textContent()).toBe('Start round');
    expect(intro).toContain('C position in the treble clef');
    await expectEnglishPage(page, 'Reading trainer intro');
    await page.getByRole('button', { name: '10 notes', exact: true }).click();
    await page.getByTestId('reading-start').click();
    const el = page.getByTestId('reading');
    for (let i = 0; i < 10; i++) {
      await waitAttr(page, 'reading', 'data-index', (v) => v === String(i));
      await waitAttr(page, 'reading', 'data-phase', (v) => v === 'question');
      const pitch = Number(await el.getAttribute('data-pitch'));
      if (i === 0) {
        expect(await page.locator('.flash-msg').textContent()).toBe('Which key?');
        expect(await page.locator('.progress-bar').getAttribute('aria-label')).toBe('1 of 10');
        expect(await page.getByTestId('round-progress').textContent()).toBe('1 of 10');
      }
      await sleep(150);
      if (i === 2) {
        // right name, wrong octave: the explanation is English
        await emu.playNote(pitch + 12, { holdMs: 60 });
        await waitAttr(page, 'reading', 'data-wrong', (v) => v === '1');
        expect(await page.locator('.flash-msg').textContent()).toMatch(/^That was \S+\. The note is \S+ – the highlighted key\. Right note, but a different octave\.$/);
        expect(await page.locator('.trainer .row.between span').first().textContent()).toBe('2 right · 1 wrong');
        expect(await page.getByRole('button', { name: 'End round' }).count()).toBe(1);
        await expectEnglishPage(page, 'Reading trainer after a wrong answer');
      }
      await emu.playNote(pitch, { holdMs: 60 });
    }
    await waitAttr(page, 'reading', 'data-phase', (v) => v === 'summary');
    await waitAttr(page, 'reading', 'data-saved', (v) => v === 'true');
    const summary = page.getByTestId('reading-summary');
    expect(await summary.locator('h2').textContent()).toBe('9 of 10 right');
    const facts = await summary.locator('dl.facts div').allTextContents();
    expect(facts[0]).toBe('Hit rate90%');
    expect(facts[1]).toMatch(/^Reaction time\d+\.\d s$/); // decimal point, not the German comma
    expect(facts[2]).toMatch(/^Streak\d+ \(best \d+\)$/);
    expect(await page.getByTestId('reading-pairs').textContent()).toMatch(/Mixed up \(wanted ↔ played\).*\(treble clef\) ↔ /);
    expect(await page.getByTestId('reading-again').textContent()).toBe('Another round');
    expect(await summary.getByRole('link', { name: 'Back to today’s plan' }).count()).toBe(1);
    // 90 % right: the next step is reading a new line
    expect(await page.getByTestId('reading-next').textContent()).toBe('Well read! Now put it to use: play a new line at sight.');
    expect(await page.getByTestId('reading-to-sightread').textContent()).toBe('To sight-reading');
    await expectEnglishPage(page, 'Reading trainer summary');
  });

  it('notation samples page renders in English without new errors', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/notation`);
    await page.getByTestId('notation-demo').waitFor();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Notation samples');
    await page.getByTestId('lesson-noten').first().waitFor();
    expect(await page.getByTestId('lesson-noten').count()).toBe(7);
    expect(await page.getByTestId('lesson-tastatur').count()).toBe(2);
    // only the two blocks that are broken on purpose
    expect(await page.getByTestId('lesson-block-error').count()).toBe(2);
    expect(await page.getByTestId('notation-demo').textContent()).toContain('Articulation and slurs');
    // the block that is broken on purpose reports its keyword of the figure format ("tasten: …")
    await expectEnglishPage(page, 'Notation samples', { allowed: ['tasten'] });
  });
});
