// "With English as the language a learner sees no German anywhere": a learner with practice data, milestones,
// a teacher (the deterministic stand-in) and feedback visits every page, and each page is scanned as a whole –
// visible text, accessible names, tooltips and the text inside the scores (see ./english.ts).
// The second part switches the language at runtime, de → en → de, without reloading the page: everything
// re-renders, including the texts the server writes (plan, milestones, statistics).
//
// Intentional German that stays: original song titles next to the English ones, "Für Elise", the keywords of
// the piece text format, and texts stored in German before the switch (old feedback, the learner's own input).

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getLesson, getScore, localized, scoreTitle } from '../../src/shared/curriculum';
import { generateSightread } from '../../src/shared/sightread';
import { nowEpoch, MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { learnPayload, playPayload } from '../helpers';
import { germanWords } from '../support/german';
import { expectEnglishPage, readableText } from './english';
import { openNotebook, sleep, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';
import { localDay } from '../../src/shared/dates';

const PIECE = 'u3-mondschein';
/** The left hand comes in a third of a second early on every note of bar 3. */
const early = (n: { measure: number }) => (n.measure === 2 ? -330 : 0);
/** Header keywords of the piece text format: the same in every language. */
const FORMAT_KEYWORDS = ['auftakt:', 'tonart:', 'takt:'];

let server: ServerHandle;
let emu: MidiKeyboardEmulator;

function apiOf(nb: () => Notebook) {
  return async <T = any>(path: string, init?: { method?: string; data?: unknown }): Promise<T> => {
    // like the page, the helper names the learner's local day (it differs from the UTC day around midnight)
    const res = await nb().page.request.fetch(`${server.url}/api${path}`, { method: init?.method ?? 'GET', data: init?.data as never, headers: { 'x-local-day': localDay() } });
    if (!res.ok()) throw new Error(`${path}: HTTP ${res.status()} ${await res.text()}`);
    return res.status() === 204 ? (undefined as T) : ((await res.json()) as T);
  };
}

async function waitLang(nb: Notebook, lang: 'de' | 'en') {
  await nb.page.waitForFunction((l) => document.documentElement.lang === l, lang);
  const api = apiOf(() => nb);
  for (let i = 0; i < 100 && (await api('/state')).settings.language !== lang; i++) await sleep(50);
  expect((await api('/state')).settings.language).toBe(lang);
}

const scoreReady = (nb: Notebook) => nb.page.getByTestId('score-view').and(nb.page.locator('[data-rendered="true"]')).first().waitFor();

beforeAll(async () => {
  server = await startServer({ TEACHER_STUB: '1' });
  emu = new MidiKeyboardEmulator({ seed: 31 }).open();
});

afterAll(async () => {
  emu?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

describe('every page in English, for a learner with data', () => {
  let nb: Notebook;
  const api = apiOf(() => nb);
  const completeLesson = (id: string) => api(`/lessons/${id}`, { method: 'PUT', data: { completed: true } });

  beforeAll(async () => {
    nb = await openNotebook(server.url, { sub: `e2e-english-pages-${randomUUID()}`, name: 'Paige Turner' });
    nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
    const page = nb.page;
    await page.goto(`${server.url}/einstellungen`);
    await waitAttr(page, 'midi-pill', 'data-connected', (v) => v === 'true');
    await page.waitForFunction(() => document.documentElement.lang === 'de');
    await page.getByTestId('language').locator('button[data-value="en"]').click();
    await waitLang(nb, 'en');

    // lessons that open every trainer, a learned piece with stars, and a piece with a problem spot
    for (const id of ['u1-haltung', 'u1-puls', 'u2-violinschluessel', 'u2-schritte', 'u2-terzen', 'u2-stuecke', 'u3-bassschluessel']) await completeLesson(id);
    await api('/attempts', { method: 'POST', data: learnPayload('u2-treppauf') });
    for (let i = 0; i < 3; i++) await api('/attempts', { method: 'POST', data: playPayload('u2-treppauf', { tempoPct: 60 }) });
    await api('/attempts', { method: 'POST', data: learnPayload(PIECE) });
    for (let i = 0; i < 3; i++) await api('/attempts', { method: 'POST', data: playPayload(PIECE, { tempoPct: 60, offsetMs: early }) });
  });

  afterAll(async () => {
    await nb?.close();
  });

  it('the server answers in English: milestones, plan, learner profile, statistics', async () => {
    const state = await api('/state');
    expect(state.milestones.length).toBeGreaterThanOrEqual(2);
    expect(state.milestones.map((m: any) => m.title)).toEqual(expect.arrayContaining(['First note', 'First star']));
    const plan = await api('/plan');
    const profile = (await api('/learner/profile')).profile;
    expect(profile.weakSpots.measures[0]).toMatchObject({ scoreId: PIECE, label: 'bar 3', title: scoreTitle(PIECE, 'en') });
    const stats = await api('/stats');
    const texts: string[] = [
      ...state.milestones.flatMap((m: any) => [m.title, m.description]),
      state.mascot.name,
      ...plan.items.flatMap((i: any) => [i.title, i.instruction, i.reason]),
      ...(plan.notes ?? []),
      ...profile.skills.flatMap((k: any) => [k.label, k.detail]),
      ...profile.weakSpots.measures.flatMap((m: any) => [m.label, m.title]),
      profile.pace.reason,
      ...stats.compare.flatMap((c: any) => [c.label, c.unit]),
    ].filter((x) => typeof x === 'string' && x !== '');
    expect(texts.length).toBeGreaterThan(20);
    expect(germanWords(texts.join('\n'))).toEqual([]);
  });

  it('today: plan with reasons, mascot, streak – and the teacher\'s feedback after "Done for today"', async () => {
    const page = nb.page;
    await page.goto(server.url);
    await page.getByTestId('plan-item').first().waitFor();
    const before = await expectEnglishPage(page, 'Today');
    expect(before).toContain('Hello Paige');
    // plan items name lessons and pieces by their English titles
    const plan = await api('/plan');
    const items = (await page.getByTestId('plan-item').allInnerTexts()).join('\n');
    for (const item of plan.items) expect(items).toContain(item.title);

    await page.getByTestId('end-session').click();
    await page.locator('[data-testid="today-feedback"] [data-testid="feedback"]').waitFor({ timeout: 30_000 });
    const card = await page.getByTestId('today-feedback').innerText();
    expect(card).toContain(`Bar 3 in “${scoreTitle(PIECE, 'en')}” needs a loop`);
    expect(card).toContain('How does your hand feel at this spot – relaxed or tight?');
    expect(card).toContain('Practise this passage');
    await expectEnglishPage(page, 'Today with feedback');
  });

  it('learning path: all units and lessons, a lesson with notation and keyboard figures, one with a checklist', async () => {
    const page = nb.page;
    await page.locator('.topnav a', { hasText: 'Path' }).click();
    await page.getByTestId('path').waitFor();
    const path = await expectEnglishPage(page, 'Path');
    expect(path).toContain(localized(getLesson('u2-violinschluessel')!, 'en').title);
    expect(path).not.toContain(getLesson('u2-violinschluessel')!.title);
    expect(await page.locator('.strand-legend .tag').allTextContents()).toEqual(['Reading', 'Rhythm', 'Technique', 'Accompaniment', 'Theory']);

    await page.locator('[data-lesson="u2-violinschluessel"]').click();
    await page.getByTestId('lesson').waitFor();
    await scoreReady(nb);
    expect(await page.getByTestId('lesson-noten').count()).toBeGreaterThan(0);
    expect(await page.getByTestId('lesson-tastatur').count()).toBeGreaterThan(0);
    expect(await page.getByTestId('lesson-block-error').count()).toBe(0);
    const lesson = await expectEnglishPage(page, 'lesson u2-violinschluessel');
    expect(lesson).toContain(localized(getLesson('u2-violinschluessel')!, 'en').title);
    expect(lesson).toContain(localized(getLesson('u2-violinschluessel')!, 'en').goals[0]);
    // the scores of the lesson carry English titles and kinds, the links to the neighbours English lesson titles
    expect(await page.locator('.piece-list li').first().innerText()).toMatch(/· (Exercise|Piece|Technique|Reading piece)/);

    for (const id of ['u1-haltung', 'u4-stuecke', 'u6-symbole']) {
      await page.goto(`${server.url}/lernpfad/${id}`);
      await page.getByTestId('lesson').waitFor();
      if (await page.getByTestId('score-view').count()) await scoreReady(nb);
      expect(await page.getByTestId('lesson-block-error').count()).toBe(0);
      await expectEnglishPage(page, `lesson ${id}`);
    }
  });

  it('pieces: the whole library, the editor with format help and an English parse error', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/stuecke`);
    await page.getByTestId('pieces').waitFor();
    const all = await expectEnglishPage(page, 'Pieces');
    expect(all).toContain(scoreTitle('u2-treppauf', 'en')!);
    expect(all).toMatch(/Unit 1/i);
    expect(await page.locator(`[data-score="${PIECE}"]`).innerText()).toMatch(/· (Reading|Rhythm|Technique|Accompaniment|Theory)/);

    await page.getByTestId('new-piece').click();
    await page.getByTestId('editor').waitFor();
    await page.locator('.format-help summary').click();
    await page.locator('#piece-source').fill("takt: 3/4\nR: c'4 d' e' f' |");
    expect(await page.getByTestId('parse-error').textContent()).toBe('Bar 1 (right hand): 4 instead of 3 quarter notes.');
    await expectEnglishPage(page, 'Pieces with editor', { allowed: FORMAT_KEYWORDS });
  });

  it('practice: head, teacher tip, licence line, a run with result and history', async () => {
    const page = nb.page;
    const score = getScore(PIECE)!;
    await page.goto(`${server.url}/ueben/${PIECE}?modus=spiel&tempo=60`);
    await scoreReady(nb);
    expect(await page.locator('.practice-head h1').textContent()).toBe(scoreTitle(PIECE, 'en'));
    expect(await page.getByTestId('piece-tip').innerText()).toMatch(/bar 3/i);
    await expectEnglishPage(page, 'Practice before the run');

    await page.getByTestId('start').click();
    const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
    const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
    expect(epoch).toBeGreaterThan(nowEpoch());
    await emu.playScore(score, { bpm: 60_000 / beatMs, startAt: epoch, offsetMs: early, replacePitch: (_n, i) => (i === 1 ? 61 : undefined) });
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
    await page.getByTestId('history').locator('tbody tr').first().waitFor();
    expect(await page.getByTestId('result').locator('h2').textContent()).toBe('Not clean yet');
    await expectEnglishPage(page, 'Practice with result');
    expect(await page.locator('.license').count()).toBe(1);

    // a piece with a translated licence line and words under the notes
    await page.goto(`${server.url}/ueben/u4-kuckuck`);
    await scoreReady(nb);
    await expectEnglishPage(page, 'Practice u4-kuckuck');
  });

  it('trainer hub, intervals, ear training and sight-reading', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/trainer`);
    await page.getByTestId('tile-noten').waitFor();
    const hub = await expectEnglishPage(page, 'Trainer hub');
    expect(hub).toContain('C position in the treble clef');
    expect(hub).toContain('Second and third');

    // intervals: intro, a question that is named wrongly first, the summary
    await page.getByTestId('tile-intervalle').click();
    await waitAttr(page, 'intervals', 'data-locked', (v) => v === 'false');
    expect(await page.getByTestId('intervals-scope').textContent()).toMatch(/^Included: Second, Third/);
    expect(await page.getByTestId('locked-stages').innerText()).toMatch(/Fourth and fifth – unlocks with the lesson “.+”\./);
    await expectEnglishPage(page, 'Intervals intro');
    await page.getByTestId('intervals-mode').locator('[data-value="akkorde"]').click();
    await waitAttr(page, 'intervals', 'data-locked', (v) => v === 'true');
    await expectEnglishPage(page, 'Intervals, chords locked');
    await page.getByTestId('intervals-mode').locator('[data-value="intervalle"]').click();
    await page.getByTestId('intervals-start').click();
    const iv = page.getByTestId('intervals');
    for (let i = 0; i < 10; i++) {
      await waitAttr(page, 'intervals', 'data-total', (v) => v === String(i));
      await waitAttr(page, 'intervals', 'data-step', (v) => v === 'name');
      const answer = Number(await iv.getAttribute('data-answer'));
      const options = (await iv.getAttribute('data-options'))!.split(',').map(Number);
      const pitches = (await iv.getAttribute('data-pitches'))!.split(',').map(Number);
      if (i === 0) {
        expect(await page.locator('[data-option]').allTextContents()).toEqual(options.map((o) => ({ 2: 'Second', 3: 'Third' })[o]));
        await page.locator(`[data-option="${options.find((o) => o !== answer)}"]`).click();
        await expectEnglishPage(page, 'Intervals question');
      }
      await page.locator(`[data-option="${answer}"]`).click();
      await waitAttr(page, 'intervals', 'data-step', (v) => v === 'play');
      if ((await iv.getAttribute('data-melodic')) === 'true') for (const p of pitches) await emu.playNote(p, { holdMs: 60 });
      else await emu.playChord(pitches, { holdMs: 150 });
      await waitAttr(page, 'intervals', 'data-step', (v) => v === 'done');
      if (i === 0) await expectEnglishPage(page, 'Intervals answer');
      await page.getByTestId('intervals-next').click();
    }
    await waitAttr(page, 'intervals', 'data-step', (v) => v === 'summary');
    await waitAttr(page, 'intervals', 'data-saved', (v) => v === 'true');
    expect(await page.getByTestId('intervals-summary').innerText()).toContain('9 of 10 right first time');
    await expectEnglishPage(page, 'Intervals summary');

    // ear training: intro, a melody with one wrong key, the summary
    await page.goto(`${server.url}/trainer/gehoer`);
    await waitAttr(page, 'ear', 'data-locked', (v) => v === 'false');
    expect(await page.getByTestId('ear-scope').textContent()).toContain('3–4 notes with thirds');
    await expectEnglishPage(page, 'Ear intro');
    await page.getByTestId('ear-start').click();
    const ear = page.getByTestId('ear');
    for (let i = 0; i < 8; i++) {
      await waitAttr(page, 'ear', 'data-total', (v) => v === String(i));
      await waitAttr(page, 'ear', 'data-step', (v) => v === 'answer');
      const notes = (await ear.getAttribute('data-notes'))!.split(',').map(Number);
      for (let k = 0; k < notes.length; k++) {
        if (i === 0 && k === 1) {
          await emu.playNote(57, { holdMs: 50 });
          await page.getByText('The note is higher.').waitFor();
          await expectEnglishPage(page, 'Ear question');
        }
        await emu.playNote(notes[k]!, { holdMs: 50 });
        await waitAttr(page, 'ear', 'data-seq', (v) => v === String(k + 1));
      }
      await waitAttr(page, 'ear', 'data-step', (v) => v === 'done');
      if (i === 0) await expectEnglishPage(page, 'Ear answer');
      await page.getByTestId('ear-next').click();
    }
    await waitAttr(page, 'ear', 'data-step', (v) => v === 'summary');
    await waitAttr(page, 'ear', 'data-saved', (v) => v === 'true');
    await expectEnglishPage(page, 'Ear summary');

    // sight-reading: the generated line, one pass with a wrong key
    await page.goto(`${server.url}/trainer/blattspiel`);
    await waitAttr(page, 'sightread', 'data-locked', (v) => v === 'false');
    await scoreReady(nb);
    await expectEnglishPage(page, 'Sight-reading before the run');
    const sr = page.getByTestId('sightread');
    const score = generateSightread(JSON.parse((await sr.getAttribute('data-params'))!), 'en');
    await page.getByTestId('sightread-start').click();
    const epoch = Number(await waitAttr(page, 'sightread', 'data-start-epoch', (v) => v !== ''));
    const beatMs = Number(await sr.getAttribute('data-beat-ms'));
    await emu.playScore(score, { bpm: 60_000 / beatMs, startAt: epoch, jitterMs: 6, replacePitch: (_n, i) => (i === 1 ? 72 : undefined) });
    await waitAttr(page, 'sightread', 'data-saved', (v) => v === 'true', 40_000);
    expect(await page.getByTestId('sightread-result').getAttribute('data-clean')).toBe('false');
    await expectEnglishPage(page, 'Sight-reading result');
  }, 300_000);

  it('teacher: chat with the stand-in teacher, directive, notes and feedback history', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/lehrer`);
    expect(await waitAttr(page, 'teacher', 'data-enabled', (v) => v === 'true')).toBe('true');
    await waitAttr(page, 'feedback-history', 'data-count', (v) => Number(v) >= 1);
    await page.getByTestId('chat-input').fill('Where should I start today?');
    await page.getByTestId('chat-send').click();
    const answer = page.locator('[data-testid="messages"] .msg.assistant').last();
    await answer.waitFor();
    await waitAttr(page, 'teacher', 'data-busy', (v) => v === 'false');
    expect(await answer.innerText()).toContain(`The most to gain right now is bar 3 in “${scoreTitle(PIECE, 'en')}”`);
    const all = await expectEnglishPage(page, 'Teacher');
    expect(all).toContain('needs a loop');
    expect(await page.getByTestId('directives').innerText()).toContain(`“${scoreTitle(PIECE, 'en')}”, Bar 3, left hand`);

    // the quick actions send their request in English
    await page.getByTestId('weekly').click();
    await waitAttr(page, 'teacher', 'data-busy', (v) => v === 'true').catch(() => '');
    await waitAttr(page, 'teacher', 'data-busy', (v) => v === 'false');
    await sleep(300);
    await expectEnglishPage(page, 'Teacher after the weekly review');
  });

  it('progress: statistics, skills with data, problem spots, pieces, mascot stages and milestones', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/fortschritt`);
    await page.getByTestId('progress').waitFor();
    await waitAttr(page, 'skills', 'data-measured', (v) => Number(v) > 0);
    await page.locator('.compare-item').first().waitFor();
    const all = await expectEnglishPage(page, 'Progress');
    expect(await page.locator('[data-milestone="erster-ton"]').getAttribute('data-earned')).toBe('true');
    expect(await page.locator('[data-milestone="erster-ton"]').innerText()).toMatch(/First note\s+Played the first exercise\. · \d/);
    expect(all).toContain(scoreTitle('u2-treppauf', 'en')!);
    expect(await page.getByTestId('weak-spots').innerText()).toContain(`bar 3 in “${scoreTitle(PIECE, 'en')}”, left hand`);
    expect(await page.locator('.mascot-stage strong').first().textContent()).not.toBe('');
  });

  it('settings: every section, with the teacher running', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/einstellungen`);
    await page.getByTestId('settings').waitFor();
    await page.getByTestId('teacher-status').waitFor().catch(() => {});
    await expectEnglishPage(page, 'Settings');
  });
});

describe('switching the language at runtime', () => {
  let nb: Notebook;
  const api = apiOf(() => nb);

  beforeAll(async () => {
    nb = await openNotebook(server.url, { sub: `e2e-language-switch-${randomUUID()}`, name: 'Wanda' }, { midi: false });
    nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  });
  afterAll(async () => {
    await nb?.close();
  });

  const nav = async (label: string, testId: string) => {
    await nb.page.locator('.topnav a', { hasText: label }).click();
    await nb.page.getByTestId(testId).waitFor();
  };
  const choose = async (lang: 'de' | 'en') => {
    await nb.page.getByTestId('language').locator(`button[data-value="${lang}"]`).click();
    await waitLang(nb, lang);
  };
  const planTexts = async () => (await nb.page.getByTestId('plan-item').allInnerTexts()).join('\n');

  it('de → en → de without a reload: plan, path, lesson, pieces, progress and trainers follow every time', async () => {
    const page = nb.page;
    // one page load for the whole test: from here on only client-side navigation
    let loads = 0;
    page.on('load', () => loads++);
    await page.goto(server.url);
    await page.getByTestId('plan-item').first().waitFor();
    await waitLang(nb, 'de');
    expect(loads).toBe(1);

    // German first: the plan is written in German and earns a milestone-free, untouched state
    const planDe = await planTexts();
    expect(germanWords(planDe).length).toBeGreaterThan(0);
    expect((await api('/plan')).items.map((i: any) => i.title).join('\n')).toBe((await page.locator('[data-testid="plan-item"] strong').allTextContents()).join('\n'));
    const mascotDe = await page.getByTestId('mascot-line').innerText();

    // → English
    await nav('Einstellungen', 'settings');
    await choose('en');
    await nav('Today', 'today');
    await page.getByTestId('plan-item').first().waitFor();
    // the server has written the untouched plan again, and the page shows the new texts without a reload
    await page.waitForFunction((de) => [...document.querySelectorAll('[data-testid="plan-item"]')].map((e) => (e as HTMLElement).innerText).join('\n') !== de, planDe);
    const planEn = await planTexts();
    expect(germanWords(planEn)).toEqual([]);
    expect(germanWords(JSON.stringify((await api('/plan')).items))).toEqual([]);
    expect(await page.getByTestId('mascot-line').innerText()).not.toBe(mascotDe);
    await expectEnglishPage(page, 'Today after the switch');

    await nav('Path', 'path');
    await expectEnglishPage(page, 'Path after the switch');
    await page.locator('[data-lesson="u1-tastatur"]').click();
    await page.getByTestId('lesson').waitFor();
    expect(await page.locator('[data-testid="lesson"] h1').innerText()).toContain(localized(getLesson('u1-tastatur')!, 'en').title);
    await expectEnglishPage(page, 'Lesson after the switch');
    await nav('Pieces', 'pieces');
    await expectEnglishPage(page, 'Pieces after the switch');
    await nav('Trainers', 'tile-noten');
    await expectEnglishPage(page, 'Trainers after the switch');
    await nav('Progress', 'progress');
    await page.getByTestId('skills').waitFor();
    await expectEnglishPage(page, 'Progress after the switch');
    expect(await page.locator('[data-milestone="erster-ton"] strong').textContent()).toBe('First note');

    // the lesson stays open while the language changes back: it re-renders in place
    await nav('Settings', 'settings');
    await choose('de');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Einstellungen');
    await nav('Heute', 'today');
    await page.getByTestId('plan-item').first().waitFor();
    await page.waitForFunction((en) => [...document.querySelectorAll('[data-testid="plan-item"]')].map((e) => (e as HTMLElement).innerText).join('\n') !== en, planEn);
    // German again, word for word what it was before
    expect(await planTexts()).toBe(planDe);
    expect(await page.getByTestId('mascot-line').innerText()).toBe(mascotDe);
    await nav('Lernpfad', 'path');
    expect(await page.locator('[data-lesson="u1-tastatur"] .lesson-title').textContent()).toBe(getLesson('u1-tastatur')!.title);
    expect(await page.locator('.strand-legend .tag').allTextContents()).toEqual(['Lesen', 'Rhythmus', 'Technik', 'Begleiten', 'Theorie']);
    await nav('Stücke', 'pieces');
    expect(await page.locator('[data-score="u2-treppauf"] strong').first().textContent()).toBe(getScore('u2-treppauf')!.title);
    await nav('Fortschritt', 'progress');
    expect(await page.locator('[data-milestone="erster-ton"] strong').textContent()).toBe('Erster Ton');
    await nav('Trainer', 'tile-noten');
    expect(await page.getByTestId('tile-noten').innerText()).toContain('wird freigeschaltet mit Lektion „Violinschlüssel und Leitnoten“');
    expect(loads).toBe(1);
  });

  it('a page that is open while the language changes re-renders in place', async () => {
    const page = nb.page;
    // the settings page itself: its own texts and the server's teacher status
    await nav('Einstellungen', 'settings');
    const de = await readableText(page, '[data-testid="settings"]');
    await choose('en');
    await page.waitForFunction(() => document.querySelector('[data-testid="settings"] h2')?.textContent === 'Connect your instrument');
    await expectEnglishPage(page, 'Settings switched in place');
    await choose('de');
    await page.waitForFunction(() => document.querySelector('[data-testid="settings"] h2')?.textContent !== 'Connect your instrument');
    expect(await readableText(page, '[data-testid="settings"]')).toBe(de);
  });
});
