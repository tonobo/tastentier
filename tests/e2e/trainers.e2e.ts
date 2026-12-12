// The trainers end to end with the MIDI keyboard emulator: lesson gating, "Trotzdem öffnen", the rhythm
// ladder, sight-reading, ear training, intervals – and the per-item data they leave behind.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateRhythm, rhythmSignature } from '../../src/shared/rhythm';
import type { Score } from '../../src/shared/score';
import { generateSightread } from '../../src/shared/sightread';
import { nowEpoch, MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';
import { localDay } from '../../src/shared/dates';

const SUB = `e2e-trainer-${randomUUID()}`;
let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const api = async <T = any>(path: string, init?: { method?: string; data?: unknown }): Promise<T> => {
  // like the page, the helper names the learner's local day (it differs from the UTC day around midnight)
  const res = await nb.page.request.fetch(`${server.url}/api${path}`, { method: init?.method ?? 'GET', data: init?.data as never, headers: { 'x-local-day': localDay() } });
  if (!res.ok()) throw new Error(`${path}: HTTP ${res.status()} ${await res.text()}`);
  return (await res.json()) as T;
};
const completeLesson = (id: string) => api(`/lessons/${id}`, { method: 'PUT', data: { completed: true } });

/** Start a metronome run on a trainer page and let the emulator play the generated score in sync. */
async function timedRun(testId: string, startButton: string, score: Score, opts: Parameters<MidiKeyboardEmulator['playScore']>[1] = {}) {
  const page = nb.page;
  await page.getByTestId(startButton).click();
  const epoch = Number(await waitAttr(page, testId, 'data-start-epoch', (v) => v !== ''));
  const beatMs = Number(await page.getByTestId(testId).getAttribute('data-beat-ms'));
  expect(epoch).toBeGreaterThan(nowEpoch());
  expect(Math.abs(60_000 / beatMs - score.tempo)).toBeLessThan(0.01);
  await emu.playScore(score, { ...opts, bpm: 60_000 / beatMs, startAt: epoch });
  await waitAttr(page, testId, 'data-saved', (v) => v === 'true', 40_000);
}

beforeAll(async () => {
  server = await startServer();
  emu = new MidiKeyboardEmulator({ seed: 11 }).open();
  nb = await openNotebook(server.url, { sub: SUB, name: 'Trainer Tester' });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  // the tests need the emulated piano as input
  await nb.page.goto(`${server.url}/einstellungen`);
  await waitAttr(nb.page, 'midi-pill', 'data-connected', (v) => v === 'true');
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
  const errors = server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? [];
  expect(errors).toEqual([]);
});

describe('trainers follow the curriculum', () => {
  it('locks every trainer on day one and names the lesson that opens it', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/trainer`);
    const lessons: Record<string, string> = {
      noten: 'Violinschlüssel und Leitnoten', rhythmus: 'Puls, Viertel, Halbe, Ganze', intervalle: 'Sprünge: die Terz', blattspiel: 'Schritte: die Sekunde', gehoer: 'Schritte: die Sekunde',
    };
    for (const [kind, lesson] of Object.entries(lessons)) {
      const tile = page.getByTestId(`tile-${kind}`);
      expect(await tile.getAttribute('data-locked'), kind).toBe('true');
      expect(await tile.textContent(), kind).toContain(`wird freigeschaltet mit Lektion „${lesson}“`);
    }
    for (const [path, testId] of [['rhythmus', 'rhythm'], ['intervalle', 'intervals'], ['blattspiel', 'sightread'], ['gehoer', 'ear'], ['noten', 'reading']]) {
      await page.goto(`${server.url}/trainer/${path}`);
      await waitAttr(page, testId, 'data-locked', (v) => v === 'true');
      expect(await page.getByTestId('gate').textContent()).toContain('wird freigeschaltet mit Lektion');
      await page.getByTestId('gate-override').waitFor();
    }
    expect((await api('/state')).reading).toMatchObject({ locked: true, due: 0 });
    // and the plan of day one schedules none of them
    await page.goto(server.url);
    await page.getByTestId('plan-item').first().waitFor();
    expect(await page.locator('[data-testid="plan-item"][data-ref^="drill:"]').count()).toBe(0);
    await page.goto(`${server.url}/trainer/noten`);
    await page.getByTestId('gate-override').waitFor();
    // "Trotzdem öffnen" on the reading trainer: the round can be started, the choice stays in the URL
    expect(await page.getByTestId('reading-start').count()).toBe(0);
    await page.getByTestId('gate-override').click();
    await waitAttr(page, 'reading', 'data-locked', (v) => v === 'false');
    expect(page.url()).toContain('offen=1');
    await page.getByTestId('reading-start').waitFor();
    expect(await page.locator('.stage-box').textContent()).toContain('Stufe 1 von 7');
    await page.reload();
    await page.getByTestId('reading-start').waitFor();
  });

  it('rhythm: opens with the pulse lesson, counts three different patterns at first sight and explains the new level', async () => {
    const page = nb.page;
    await completeLesson('u1-puls');
    // the lesson puts the rhythm trainer into the plan; the block leads to the trainer page
    await api('/plan/regenerate', { method: 'POST', data: {} });
    await page.goto(server.url);
    const block = page.locator('[data-testid="plan-item"][data-ref^="drill:"]');
    await block.waitFor();
    expect(await block.getAttribute('data-ref')).toBe('drill:rhythmus');
    expect(await block.getAttribute('data-kind')).toBe('rhythm');
    expect(await block.getAttribute('data-done')).toBe('false');
    expect(await block.textContent()).toContain('Rhythmus');
    await block.getByRole('link', { name: 'Start' }).click();
    await page.waitForURL(/\/trainer\/rhythmus$/);
    await waitAttr(page, 'rhythm', 'data-locked', (v) => v === 'false');
    expect(await page.getByTestId('gate').count()).toBe(0);
    expect(await page.getByTestId('rhythm-count-hint').textContent()).toContain('♩ = 60 · zähle laut „1 – 2 – 3 – 4“');
    expect(await page.getByTestId('rhythm-counter').textContent()).toBe('0/3');
    // only the first level is open: no level picker, the stage box says "Stufe 1 von 7"
    expect(await page.getByTestId('rhythm-levels').count()).toBe(0);
    expect(await page.getByTestId('rhythm-stage').textContent()).toContain('Stufe 1 von 7');

    const seen = new Set<string>();
    const freshPattern = async (level: number) => {
      for (let i = 0; i < 60; i++) {
        const el = page.getByTestId('rhythm');
        const score = generateRhythm(Number(await el.getAttribute('data-level')), Number(await el.getAttribute('data-seed')));
        expect(Number(await el.getAttribute('data-level'))).toBe(level);
        if (!seen.has(rhythmSignature(score))) {
          seen.add(rhythmSignature(score));
          return score;
        }
        const before = await el.getAttribute('data-seed');
        await page.getByRole('button', { name: /Anderes Muster|Nächstes Muster/ }).click();
        await waitAttr(page, 'rhythm', 'data-seed', (v) => v !== before);
      }
      throw new Error('no new pattern found');
    };

    // 1st pattern: clean, but everything a little early – no reproach
    let score = await freshPattern(0);
    await timedRun('rhythm', 'rhythm-start', score, { offsetMs: () => -60 });
    let result = page.getByTestId('rhythm-result');
    expect(await result.getAttribute('data-clean')).toBe('true');
    expect(await result.getAttribute('data-counted')).toBe('true');
    expect(await page.getByTestId('rhythm-tendency').textContent()).toMatch(/^Sauber – im Schnitt minimal vor dem Klick \(\d+ ms\), kein Problem\.$/);
    await waitAttr(page, 'rhythm', 'data-clean-count', (v) => v === '1');
    expect(await page.getByTestId('rhythm-counter').textContent()).toBe('1/3');
    // the finished pattern ticked the block of the plan
    expect((await api('/plan')).items.find((i: any) => i.ref.type === 'drill')).toMatchObject({ kind: 'rhythm', done: true, ref: { id: 'rhythmus' } });

    // the same pattern again is no longer "at first sight"
    await timedRun('rhythm', 'rhythm-again', score, { jitterMs: 6 });
    result = page.getByTestId('rhythm-result');
    expect(await result.getAttribute('data-clean')).toBe('true');
    expect(await result.getAttribute('data-first-try')).toBe('false');
    expect(await result.getAttribute('data-counted')).toBe('false');
    expect(await result.textContent()).toContain('zählt ein Muster nur im ersten Versuch');
    expect(await page.getByTestId('rhythm').getAttribute('data-clean-count')).toBe('1');

    // a sloppy pattern does not count either
    await page.getByTestId('rhythm-next').click();
    score = await freshPattern(0);
    await timedRun('rhythm', 'rhythm-start', score, { offsetMs: (_n, i) => (i === 1 ? 320 : 0) });
    expect(await page.getByTestId('rhythm-result').getAttribute('data-clean')).toBe('false');
    expect(await page.getByTestId('rhythm').getAttribute('data-clean-count')).toBe('1');

    // two more different patterns at first sight: the next level opens, with a sentence on what is new
    for (const want of ['2', '0']) {
      await page.getByTestId('rhythm-next').click();
      score = await freshPattern(0);
      await timedRun('rhythm', 'rhythm-start', score, { jitterMs: 6 });
      expect(await page.getByTestId('rhythm-result').getAttribute('data-clean')).toBe('true');
      await waitAttr(page, 'rhythm', 'data-clean-count', (v) => v === want);
    }
    const up = await page.getByTestId('rhythm-level-up').textContent();
    expect(up).toContain('Stufe 2 frei: Ganze Noten dazu.');
    expect(up).toContain('Die ganze Note füllt den Takt');
    await waitAttr(page, 'rhythm', 'data-reached', (v) => v === '1');
    await waitAttr(page, 'rhythm', 'data-level', (v) => v === '1');

    const state = await api('/state');
    expect(state.stats).toMatchObject({ rhythmLevel: 1, rhythmCleanPatterns: [], rhythmClean: true });
    const insights = await api('/trainer/insights');
    expect(insights.rhythm.levels).toEqual([expect.objectContaining({ level: 0, runs: 5, clean: 4, firstTryClean: 3 })]);
    expect(insights.rhythm.patterns).toHaveLength(4);
    expect(insights.rhythm.noteValues.reduce((s: number, v: { onsets: number }) => s + v.onsets, 0)).toBeGreaterThan(20);
    // the first run was 60 ms early throughout: its pattern shows the largest deviation among the clean ones
    expect(Math.abs(insights.rhythm.meanDeltaMs)).toBeLessThan(40);
    expect(insights.rhythm.levels[0].meanAbsDeltaMs).toBeGreaterThan(10);
  }, 240_000);

  it('rhythm: a level reached by practice waits for its lesson, "Trotzdem öffnen" opens it', async () => {
    const page = nb.page;
    // three clean patterns on level 2 (whole notes), sent straight to the API to save time
    const sigs = new Set<string>();
    for (let seed = 1; sigs.size < 3; seed++) {
      const score = generateRhythm(1, seed);
      if (sigs.has(rhythmSignature(score))) continue;
      sigs.add(rhythmSignature(score));
      const events = emu.scoreActions(score, { bpm: score.tempo }).map((a) => [Math.round(a.t), a.kind === 'on' ? 1 : 0, a.pitch, a.vel]);
      const o = await api('/drills', { method: 'POST', data: { clientId: randomUUID(), kind: 'rhythmus', durationMs: 20_000, total: 1, correct: 1, run: { level: 1, seed, firstTry: true, events } } });
      expect(o.result.clean).toBe(true);
    }
    expect((await api('/state')).stats.rhythmLevel).toBe(2);
    await page.goto(`${server.url}/trainer/rhythmus`);
    // eighth notes are reached, but their lesson (unit 4) is not done: stay on level 2 and say why
    await waitAttr(page, 'rhythm', 'data-level', (v) => v === '1');
    expect(await page.getByTestId('rhythm').getAttribute('data-reached')).toBe('2');
    expect(await page.getByTestId('locked-stages').textContent()).toContain('Achtel – wird freigeschaltet mit Lektion „Achtel“');
    // the picker lists the open levels only (1 and 2); level 3 waits for its lesson
    expect(await page.getByTestId('rhythm-levels').locator('button').allTextContents()).toEqual(['Stufe 1', 'Stufe 2']);
    await page.getByTestId('gate-override').click();
    await waitAttr(page, 'rhythm', 'data-level', (v) => v === '2');
    expect(await page.getByTestId('rhythm-count-hint').textContent()).toContain('1 und 2 und 3 und 4 und');
    expect(await page.getByTestId('rhythm-stage').textContent()).toContain('Achtel teilen den Schlag');
    expect(await page.getByTestId('locked-stages').count()).toBe(0);
    // with the lesson done no override is needed
    await completeLesson('u4-achtel');
    await page.goto(`${server.url}/trainer/rhythmus`);
    await waitAttr(page, 'rhythm', 'data-level', (v) => v === '2');
    expect(await page.getByTestId('locked-stages').count()).toBe(0);
    await page.goto(`${server.url}/trainer`);
    expect(await page.getByTestId('tile-rhythmus').textContent()).toContain('Stufe 3/7 · Achtel');
  });

  it('sight-reading: "Trotzdem öffnen", one pass with the metronome, then a new line', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/trainer/blattspiel`);
    await waitAttr(page, 'sightread', 'data-locked', (v) => v === 'true');
    await page.getByTestId('gate-override').click();
    await waitAttr(page, 'sightread', 'data-locked', (v) => v === 'false');
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    const el = page.getByTestId('sightread');
    const params = JSON.parse((await el.getAttribute('data-params'))!);
    // before the reading lessons: right hand, C position, steps only; the rhythm one level below the rhythm trainer (level 3)
    expect(params).toMatchObject({ hands: 'R', range: { R: [60, 67] }, difficulty: 1, maxLeap: 1 });
    expect(await page.getByTestId('sightread-info').textContent()).toContain('rechte Hand');
    const score = generateSightread(params);
    expect(score.notes.length).toBeGreaterThanOrEqual(5);

    // one wrong key, the rest in time
    await timedRun('sightread', 'sightread-start', score, { jitterMs: 6, replacePitch: (_n, i) => (i === 1 ? 72 : undefined) });
    const result = page.getByTestId('sightread-result');
    expect(await result.getAttribute('data-clean')).toBe('false');
    expect(await result.getAttribute('data-wrong')).toBe('1');
    expect(Number(await result.getAttribute('data-hit'))).toBe(score.notes.length - 1);
    expect(await page.locator('.score-host .mark-verpasst').count()).toBeGreaterThan(0);
    // no second try on the same line
    expect(await page.getByTestId('sightread-start').count()).toBe(0);
    const seed = await el.getAttribute('data-seed');
    await page.getByTestId('sightread-next').click();
    await waitAttr(page, 'sightread', 'data-seed', (v) => v !== seed);
    expect(await page.getByTestId('sightread-result').count()).toBe(0);

    // with the lessons of unit 2 thirds appear in the parameters; a clean pass
    await completeLesson('u2-schritte');
    await completeLesson('u2-terzen');
    await page.goto(`${server.url}/trainer/blattspiel`);
    await waitAttr(page, 'sightread', 'data-locked', (v) => v === 'false');
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    const p2 = JSON.parse((await el.getAttribute('data-params'))!);
    expect(p2).toMatchObject({ hands: 'R', maxLeap: 2, difficulty: 1 });
    await timedRun('sightread', 'sightread-start', generateSightread(p2), { jitterMs: 6 });
    expect(await page.getByTestId('sightread-result').getAttribute('data-clean')).toBe('true');
    expect(await page.getByTestId('sightread-result').textContent()).toContain('Sauber vom Blatt gespielt');
    expect(await el.getAttribute('data-lines')).toBe('1');

    const { sightread } = await api('/trainer/insights');
    expect(sightread.lines).toHaveLength(2);
    expect(sightread.lines[0]).toMatchObject({ seed: p2.seed, hands: 'R', clean: true, wrongNotes: 0 });
    expect(sightread.lines[1]).toMatchObject({ seed: params.seed, clean: false, wrongNotes: 1 });
    expect(sightread.notes[0]).toMatchObject({ pitch: score.notes[1].pitch, missed: 1 });
  }, 180_000);

  it('ear training: hear a short melody and play it back; results are stored per task', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/trainer/gehoer`);
    // unlocked by "Schritte: die Sekunde" and "Sprünge: die Terz" from the test before
    await waitAttr(page, 'ear', 'data-locked', (v) => v === 'false');
    expect(await page.getByTestId('ear-scope').textContent()).toContain('3–4 Töne mit Terzen');
    expect(await page.getByTestId('locked-stages').textContent()).toContain('Dur oder Moll? – wird freigeschaltet mit Lektion „a-Moll: der erste Moll-Klang“');
    await page.getByTestId('ear-start').click();
    const el = page.getByTestId('ear');
    for (let i = 0; i < 8; i++) {
      await waitAttr(page, 'ear', 'data-total', (v) => v === String(i));
      // keys pressed while the melody is still sounding are ignored
      if (i === 0) {
        await waitAttr(page, 'ear', 'data-step', (v) => v === 'listen');
        await emu.playNote(60, { holdMs: 40 });
      }
      await waitAttr(page, 'ear', 'data-step', (v) => v === 'answer');
      expect(await el.getAttribute('data-type')).toBe('melodie');
      const notes = (await el.getAttribute('data-notes'))!.split(',').map(Number);
      expect(notes.length).toBeGreaterThanOrEqual(3);
      expect(notes.length).toBeLessThanOrEqual(4);
      expect(notes.every((p) => [60, 62, 64, 65, 67].includes(p))).toBe(true);
      expect(await el.getAttribute('data-seq')).toBe('0');
      for (let k = 0; k < notes.length; k++) {
        if (i === 3 && k === 1) {
          // a key that is too low: the hint says which way to go, and the task no longer counts as "auf Anhieb"
          await emu.playNote(57, { holdMs: 50 });
          await page.getByText('Der Ton liegt höher.').waitFor();
        }
        await emu.playNote(notes[k], { holdMs: 50 });
        await waitAttr(page, 'ear', 'data-seq', (v) => v === String(k + 1));
      }
      await waitAttr(page, 'ear', 'data-step', (v) => v === 'done');
      await page.getByTestId('ear-next').click();
    }
    await waitAttr(page, 'ear', 'data-step', (v) => v === 'summary');
    await waitAttr(page, 'ear', 'data-saved', (v) => v === 'true');
    expect(await page.getByTestId('ear-summary').textContent()).toContain('7 von 8 auf Anhieb');
    const { ear } = await api('/trainer/insights');
    expect(ear.reduce((s: number, g: { seen: number }) => s + g.seen, 0)).toBe(8);
    expect(ear.reduce((s: number, g: { correct: number }) => s + g.correct, 0)).toBe(7);
    expect(ear.every((g: { group: string }) => /^melodie:[34]$/.test(g.group))).toBe(true);
  }, 180_000);

  it('intervals: only what the lessons covered, results per interval', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/trainer/intervalle`);
    await waitAttr(page, 'intervals', 'data-locked', (v) => v === 'false');
    expect(await page.getByTestId('intervals-scope').textContent()).toBe('Dabei: Sekunde, Terz – im Violinschlüssel');
    const locked = await page.getByTestId('locked-stages').textContent();
    expect(locked).toContain('Intervalle im Bassschlüssel – wird freigeschaltet mit Lektion „Bassschlüssel und Leitnoten“');
    expect(locked).toContain('Quarte und Quinte – wird freigeschaltet mit Lektion „Quarte und Quinte“');
    // chords are a later unit
    await page.getByTestId('intervals-mode').locator('[data-value="akkorde"]').click();
    await waitAttr(page, 'intervals', 'data-locked', (v) => v === 'true');
    expect(await page.getByTestId('gate').textContent()).toContain('F-Dur dazu: die drei Hauptakkorde');
    await page.getByTestId('intervals-mode').locator('[data-value="intervalle"]').click();

    await page.getByTestId('intervals-start').click();
    const el = page.getByTestId('intervals');
    const asked: number[] = [];
    for (let i = 0; i < 10; i++) {
      await waitAttr(page, 'intervals', 'data-total', (v) => v === String(i));
      await waitAttr(page, 'intervals', 'data-step', (v) => v === 'name');
      expect(await el.getAttribute('data-options')).toBe('2,3');
      const answer = Number(await el.getAttribute('data-answer'));
      asked.push(answer);
      const pitches = (await el.getAttribute('data-pitches'))!.split(',').map(Number);
      expect(pitches.every((p) => p >= 60)).toBe(true);
      // the second question is named wrongly first
      if (i === 1) await page.locator(`[data-option="${answer === 2 ? 3 : 2}"]`).click();
      await page.locator(`[data-option="${answer}"]`).click();
      await waitAttr(page, 'intervals', 'data-step', (v) => v === 'play');
      if ((await el.getAttribute('data-melodic')) === 'true') for (const p of pitches) await emu.playNote(p, { holdMs: 60 });
      else await emu.playChord(pitches, { holdMs: 150 });
      await waitAttr(page, 'intervals', 'data-step', (v) => v === 'done');
      await page.getByTestId('intervals-next').click();
    }
    await waitAttr(page, 'intervals', 'data-step', (v) => v === 'summary');
    await waitAttr(page, 'intervals', 'data-saved', (v) => v === 'true');
    expect(await page.getByTestId('intervals-summary').textContent()).toContain('9 von 10 auf Anhieb');
    // the summary leads back to today's plan, like a practice result
    expect(await page.getByTestId('trainer-to-plan').getAttribute('href')).toBe('/');
    expect(await page.getByTestId('trainer-to-plan').textContent()).toBe('Zurück zum Tagesplan');
    const wrong = asked[1];
    const line = await page.getByTestId('intervals-groups').locator(`[data-group="int:${wrong}"]`).textContent();
    const n = asked.filter((a) => a === wrong).length;
    expect(line).toContain(`${wrong === 2 ? 'Sekunde' : 'Terz'}: ${n - 1} von ${n}`);
    const { intervals } = await api('/trainer/insights');
    expect(intervals.reduce((s: number, g: { seen: number }) => s + g.seen, 0)).toBe(10);
    expect(intervals[0]).toMatchObject({ group: `int:${wrong}`, seen: n, correct: n - 1 });
  }, 120_000);

  it('note reading: opens with its lesson, the round matches the due cards, errors are classified and stored', async () => {
    const page = nb.page;
    await completeLesson('u2-violinschluessel');
    await page.goto(`${server.url}/trainer/noten`);
    await waitAttr(page, 'reading', 'data-locked', (v) => v === 'false');
    expect(await page.getByTestId('gate').count()).toBe(0);
    // five cards are due: the default round is the shortest one and says so
    expect(await page.getByRole('button', { name: 'Fällige · 10 Noten' }).getAttribute('class')).toBe('active');
    expect(await page.getByTestId('reading').getAttribute('data-size')).toBe('10');
    expect(await page.locator('.trainer .card').first().textContent()).toContain('5 Karten fällig');
    await page.getByTestId('reading-start').click();
    const el = page.getByTestId('reading');
    const NEIGHBOUR: Record<number, number> = { 60: 62, 62: 64, 64: 65, 65: 67, 67: 65 };
    for (let i = 0; i < 10; i++) {
      await waitAttr(page, 'reading', 'data-index', (v) => v === String(i));
      await waitAttr(page, 'reading', 'data-phase', (v) => v === 'question');
      const pitch = Number(await el.getAttribute('data-pitch'));
      expect([60, 62, 64, 65, 67]).toContain(pitch);
      await sleep(150);
      if (i === 2) {
        // right name, wrong octave
        await emu.playNote(pitch + 12, { holdMs: 60 });
        await page.getByText('Richtiger Ton, aber eine andere Oktave.').waitFor();
      } else if (i === 5 || i === 7) {
        // the neighbour within the C position: it should come back as a contrast pair
        await emu.playNote(NEIGHBOUR[pitch], { holdMs: 60 });
        await waitAttr(page, 'reading', 'data-wrong', (v) => Number(v) === (i === 5 ? 2 : 3));
      }
      await emu.playNote(pitch, { holdMs: 60 });
    }
    await waitAttr(page, 'reading', 'data-phase', (v) => v === 'summary');
    await waitAttr(page, 'reading', 'data-saved', (v) => v === 'true');
    const summary = await page.getByTestId('reading-summary').textContent();
    expect(summary).toContain('7 von 10 richtig');
    expect(summary).toMatch(/Reaktionszeit\d,\d s/); // German decimal comma
    expect(await page.getByTestId('reading-pairs').locator('li').count()).toBeGreaterThanOrEqual(2);
    expect(await page.getByTestId('reading-pairs').textContent()).toContain('↔');
    const classes = await page.getByTestId('reading-classes').textContent();
    expect(classes).toContain('1× richtiger Ton, falsche Oktave');
    expect(classes).toContain('eine Linie oder einen Zwischenraum daneben');

    // nothing is "learned" after one evening: all intervals stay below a day, the stage stays
    const { cards } = await api<{ cards: any[] }>('/srs');
    expect(cards.reduce((s, c) => s + c.seen, 0)).toBe(10);
    expect(cards.every((c) => c.intervalDays <= 1 && c.reps <= 2 && c.retained === 0)).toBe(true);
    const state = await api('/state');
    expect(state.reading).toMatchObject({ stage: 0, reached: 0, locked: false });
    const insights = await api('/trainer/insights');
    expect(insights.readingErrors.find((e: { errorClass: string }) => e.errorClass === 'octave')).toMatchObject({ clef: 'treble', count: 1 });
    expect(insights.readingErrors.reduce((s: number, e: { count: number }) => s + e.count, 0)).toBe(3);
    expect(insights.readingTrend).toEqual([expect.objectContaining({ clef: 'treble', answers: 10, accuracy: 0.7 })]);
    expect(insights.weakNotes.length).toBeGreaterThan(0);
    expect(insights.weakNotes[0].confusions.length).toBeGreaterThan(0);

    await page.goto(`${server.url}/trainer`);
    expect(await page.getByTestId('tile-noten').getAttribute('data-locked')).toBe('false');
    expect(await page.getByTestId('tile-noten').textContent()).toContain('Stufe 1/7 · C-Lage im Violinschlüssel');
  }, 120_000);

  it('accidentals set: ♯/♭ onto black keys, explained with the key, stored apart from the staged deck', async () => {
    const page = nb.page;
    const before = (await api('/state')).reading;
    await page.goto(`${server.url}/trainer`);
    await page.getByTestId('tile-noten').waitFor();
    // reading is the main path: recommended first, with the black-keys set next to it
    expect(await page.getByTestId('tile-noten').getByTestId('tile-recommended').count()).toBe(1);
    expect(await page.getByTestId('hub-reading').locator('[data-testid^="tile-"][data-locked]').evaluateAll((ts) => ts.map((t) => t.getAttribute('data-testid'))))
      .toEqual(['tile-noten', 'tile-vorzeichen', 'tile-blattspiel']);
    expect(await page.getByTestId('tile-vorzeichen').getAttribute('data-locked')).toBe('false');
    await page.getByTestId('tile-vorzeichen').click();
    await waitAttr(page, 'reading', 'data-set', (v) => v === 'vorzeichen');
    expect(page.url()).toContain('set=vorzeichen');
    expect(await page.getByTestId('acc-scope').textContent()).toContain('Violinschlüssel');
    expect(await page.getByTestId('acc-scope').textContent()).not.toContain('Bassschlüssel');
    expect(await page.getByTestId('reading').getAttribute('data-size')).toBe('10');
    await page.getByTestId('reading-start').click();
    const el = page.getByTestId('reading');
    let shownWayForNew = false;
    for (let i = 0; i < 10; i++) {
      await waitAttr(page, 'reading', 'data-index', (v) => v === String(i));
      await waitAttr(page, 'reading', 'data-phase', (v) => v === 'question');
      const id = (await el.getAttribute('data-card'))!;
      const pitch = Number(await el.getAttribute('data-pitch'));
      expect(id).toMatch(/^r:t:\d+[#b]$/);
      expect([1, 3, 6, 8, 10]).toContain(pitch % 12);
      // a card seen for the first time shows the way to the key before the answer
      if (await page.getByTestId('card-new').count()) {
        expect(await page.getByTestId('acc-way').count()).toBe(1);
        shownWayForNew = true;
      } else expect(await page.getByTestId('acc-rule').textContent()).toBe('♯ = eine Taste nach rechts · ♭ = eine Taste nach links');
      await sleep(120);
      if (i === 3) {
        // the white key the letter names: the accidental was overlooked
        const base = id.endsWith('#') ? pitch - 1 : pitch + 1;
        await emu.playNote(base, { holdMs: 60 });
        await waitAttr(page, 'reading', 'data-wrong', (v) => v === '1');
        const way = (await page.getByTestId('acc-way').textContent())!;
        expect(way).toMatch(id.endsWith('#') ? /mit ♯: die schwarze Taste rechts neben/ : /mit ♭: die schwarze Taste links neben/);
        expect(way).toMatch(/bei den (Zwillingen|Drillingen)/);
        expect(await page.getByTestId('acc-way').getByTestId('static-keyboard').locator(`[data-pitch="${pitch}"].marked`).count()).toBe(1);
        // the played key appears on the staff as a red ×
        expect(await page.getByTestId('reading-card').getByTestId('score-extras').locator(`[data-pitch="${base}"]`).count()).toBe(1);
      }
      await emu.playNote(pitch, { holdMs: 60 });
      // the answer names the note as written: Fis, Ges, Es …
      await waitAttr(page, 'reading', 'data-phase', (v) => v !== 'question');
    }
    expect(shownWayForNew).toBe(true);
    await waitAttr(page, 'reading', 'data-saved', (v) => v === 'true');
    expect(await page.getByTestId('reading-summary').textContent()).toContain('9 von 10 richtig');
    expect(await page.getByTestId('reading-classes').textContent()).toContain('Vorzeichen übersehen');
    expect(await page.getByTestId('reading-to-notes').count()).toBe(1);

    // stored as their own cards; stage, due count and the staged deck are untouched
    const { cards } = await api<{ cards: { id: string; seen: number; due: string }[] }>('/srs');
    const after = (await api('/state')).reading;
    const acc = cards.filter((c) => /[#b]$/.test(c.id));
    expect(acc.reduce((s, c) => s + c.seen, 0)).toBe(10);
    expect(cards.filter((c) => !/[#b]$/.test(c.id)).reduce((s, c) => s + c.seen, 0)).toBe(10);
    expect(after).toMatchObject({ stage: before.stage, reached: before.reached });
    // the due count is that of the five staged cards alone
    const staged = ['r:t:60', 'r:t:62', 'r:t:64', 'r:t:65', 'r:t:67'].map((id) => cards.find((c) => c.id === id));
    expect(after.due).toBe(staged.filter((c) => !c || Date.parse(c.due) <= Date.now()).length);
    const insights = await api('/trainer/insights');
    expect(insights.readingErrors.find((e: { errorClass: string }) => e.errorClass === 'accidental')).toMatchObject({ count: 1 });

    // the notes set is one click away
    await page.getByTestId('reading-to-notes').click();
    await waitAttr(page, 'reading', 'data-set', (v) => v === 'noten');
    expect(page.url()).not.toContain('set=');
  }, 120_000);
});
