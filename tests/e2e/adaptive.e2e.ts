// The adaptive layer end to end with the MIDI keyboard emulator: a piece is practised with the left hand coming in
// early in one measure → the session ends → the (stub) teacher's feedback appears on "Heute", the next day's
// plan loops that measure and says why, the practice page shows the tip, the sight-reading generator is biased.
//
// The teacher is the deterministic stand-in (TEACHER_STUB=1): the same tool loop as the real model – read the
// learner profile, give_feedback, set_focus – without a token.

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getScore, UNITS } from '../../src/shared/curriculum';
import { addDays, localDay } from '../../src/shared/dates';
import { nowEpoch, MidiKeyboardEmulator } from '../../tools/midi-keyboard-emulator';
import { learnPayload, playPayload } from '../helpers';
import { openNotebook, startServer, waitAttr, type Notebook, type ServerHandle } from './harness';

const SUB = `e2e-adaptive-${randomUUID()}`;
const PIECE = 'u3-mondschein';
let server: ServerHandle;
let emu: MidiKeyboardEmulator;
let nb: Notebook;

const api = async <T = any>(path: string, init?: { method?: string; data?: unknown }): Promise<T> => {
  // like the page, the helper names the learner's local day (it differs from the UTC day around midnight)
  const res = await nb.page.request.fetch(`${server.url}/api${path}`, { method: init?.method ?? 'GET', data: init?.data as never, headers: { 'x-local-day': localDay() } });
  if (!res.ok()) throw new Error(`${path}: HTTP ${res.status()} ${await res.text()}`);
  return res.status() === 204 ? (undefined as T) : ((await res.json()) as T);
};

/** The left hand comes in a third of a second early on every note of measure 3 (index 2). */
const early = (n: { measure: number }) => (n.measure === 2 ? -330 : 0);

beforeAll(async () => {
  // a session is over after three seconds without a note, and any amount of practice is worth a review
  server = await startServer({ TEACHER_STUB: '1', TEACHER_SESSION_IDLE_MIN: '0.05', TEACHER_SESSION_MIN_MIN: '0', TEACHER_TICK_SEC: '1' });
  emu = new MidiKeyboardEmulator({ seed: 23 }).open();
  nb = await openNotebook(server.url, { sub: SUB, name: 'Ada Adaptiv' });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  for (const id of UNITS.filter((u) => u.n <= 3).flatMap((u) => u.lessons.map((l) => l.id))) await api(`/lessons/${id}`, { method: 'PUT', data: { completed: true } });
  await nb.page.goto(`${server.url}/einstellungen`);
  await waitAttr(nb.page, 'midi-pill', 'data-connected', (v) => v === 'true');
});

afterAll(async () => {
  emu?.close();
  await nb?.close();
  await server?.stop();
  expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
});

describe('adaptive teacher with the MIDI keyboard emulator', () => {
  it('reports the stub teacher as running and both automatic switches as on', async () => {
    const page = nb.page;
    expect(await api('/teacher/status')).toMatchObject({ mode: 'lokal', enabled: true, model: 'stub', auto: { reviewsToday: 0, reviewsPerDay: 3, last: null } });
    await page.goto(`${server.url}/einstellungen`);
    expect(await page.getByTestId('auto-review').isChecked()).toBe(true);
    expect(await page.getByTestId('auto-weekly').isChecked()).toBe(true);
    expect(await page.getByTestId('auto-status').textContent()).toMatch(/Heute 0 von höchstens 3 automatischen Auswertungen/);
    // this learner ends sessions with "Fertig für heute" (the idle review has its own scenario below)
    await page.getByTestId('auto-review').click();
    await expect.poll(async () => (await api('/state')).settings.autoReview).toBe(false);
  });

  it('practises a piece with the left hand early in measure 3, ends the session and reads the teacher\'s feedback on Heute', async () => {
    const page = nb.page;
    const score = getScore(PIECE)!;
    await api('/attempts', { method: 'POST', data: learnPayload(PIECE) });
    // one run on the real practice page with the emulated piano …
    await page.goto(`${server.url}/ueben/${PIECE}?modus=spiel&tempo=60`);
    await page.getByTestId('score-view').and(page.locator('[data-rendered="true"]')).waitFor();
    expect(await page.getByTestId('piece-tip').count()).toBe(0);
    await page.getByTestId('start').click();
    const epoch = Number(await waitAttr(page, 'practice', 'data-start-epoch', (v) => v !== ''));
    const beatMs = Number(await page.getByTestId('practice').getAttribute('data-beat-ms'));
    expect(epoch).toBeGreaterThan(nowEpoch());
    await emu.playScore(score, { bpm: 60_000 / beatMs, startAt: epoch, offsetMs: early });
    await waitAttr(page, 'result', 'data-saved', (v) => v === 'true', 40_000);
    const result = page.getByTestId('result');
    expect(await result.getAttribute('data-clean')).toBe('false');
    expect(Number(await result.getAttribute('data-early'))).toBe(4);
    expect(Number(await result.getAttribute('data-wrong'))).toBe(0);
    // … and two more of the same kind, recorded the way the page records them
    for (let i = 0; i < 2; i++) await api('/attempts', { method: 'POST', data: playPayload(PIECE, { tempoPct: 60, offsetMs: early }) });

    // the learner model has found the spot
    const { profile } = await api('/learner/profile');
    expect(profile.weakSpots.measures[0]).toMatchObject({ scoreId: PIECE, label: 'Takt 3', hand: 'L', nature: 'early', errors: 12, notes: 12, attempts: 3 });

    // "Fertig für heute" → the teacher reviews in the background → the card appears
    await page.goto(server.url);
    expect(await page.getByTestId('mascot-line').getAttribute('data-from')).toBe('template');
    await page.getByTestId('end-session').click();
    await page.locator('[data-testid="today-feedback"] [data-testid="feedback"]').waitFor({ timeout: 30_000 });
    const card = page.getByTestId('today-feedback');
    const fb = card.getByTestId('feedback');
    expect(await fb.getAttribute('data-kind')).toBe('session');
    expect(await fb.getAttribute('data-source')).toBe('teacher');
    const text = (await card.textContent())!;
    expect(text).toContain('Takt 3 in „Au clair de la lune (Anfang, linke Hand)“ braucht eine Schleife');
    expect(text).toContain('12 von 12 Tönen gingen daneben (zu früh)');
    expect(text).toContain('vom Lehrer');
    expect(await card.getByTestId('feedback-tips').locator('li').count()).toBe(1);
    expect(await card.getByTestId('feedback-question').textContent()).toMatch(/Frage an dich:.*locker oder fest\?.*Dem Lehrer antworten/);
    // the tip leads to the passage, and the mascot passes it on
    expect(await card.getByTestId('feedback-tips').getByRole('link', { name: 'Stelle üben' }).getAttribute('href')).toBe(`/ueben/${PIECE}?von=3&bis=3&haende=L`);
    expect(await page.getByTestId('mascot-line').getAttribute('data-from')).toBe('feedback');
    expect(await page.getByTestId('mascot-line').textContent()).toContain('Takt 3, linke Hand: zuerst allein in der Schleife');

    // stored: one job, one feedback, the teacher's directive
    expect((await api('/teacher/status')).auto).toMatchObject({ reviewsToday: 1, last: { kind: 'session', status: 'done', source: 'teacher' } });
    const { directives } = await api('/directives');
    expect(directives.filter((d: any) => d.source === 'teacher')).toEqual([expect.objectContaining({ kind: 'focus', title: 'Au clair de la lune (Anfang, linke Hand)', payload: expect.objectContaining({ scoreId: PIECE, measures: [2, 2], measureLabel: 'Takt 3', hands: 'L' }) })]);

    // read: the card goes away and stays in the history
    await card.getByTestId('feedback-seen').click();
    await page.getByTestId('today-feedback').waitFor({ state: 'detached' });
    expect((await api('/feedback/latest')).feedback).toBeNull();
    // the session was reviewed once: the idle scheduler (three seconds) does not add a second review
    await new Promise((r) => setTimeout(r, 5000));
    expect((await api('/feedback')).feedback).toHaveLength(1);
  });

  it('plans the next day around that measure and says why – from the teacher, and from the rules once the learner lifts the directive', async () => {
    const page = nb.page;
    const tomorrow = addDays(localDay(), 1);
    const plan = await api(`/plan?day=${tomorrow}`);
    expect(plan.source).toBe('auto');
    const piece = plan.items.find((i: any) => i.kind === 'piece');
    expect(piece).toMatchObject({ ref: { type: 'score', id: PIECE }, fromMeasure: 2, toMeasure: 2, hands: 'L' });
    expect(piece.reason).toBe('Vorgabe des Lehrers: Takt 3: 12 von 12 Tönen daneben – diese Stelle zuerst allein.');
    expect(piece.instruction).toMatch(/^Nur Takt 3, linke Hand: in der Schleife/);

    // the Lehrer page shows the directive with its reason, the feedback history and lets the learner lift it
    await page.goto(`${server.url}/lehrer`);
    await waitAttr(page, 'directives', 'data-count', (v) => Number(v) >= 1);
    const teacherDirective = page.locator('[data-testid="directive"][data-source="teacher"]');
    expect(await teacherDirective.textContent()).toMatch(/Schwerpunkt.*„Au clair de la lune \(Anfang, linke Hand\)“, Takt 3, linke Hand.*12 von 12 Tönen daneben.*vom Lehrer · gilt bis/s);
    expect(await waitAttr(page, 'feedback-history', 'data-count', (v) => v === '1')).toBe('1');
    expect(await page.getByTestId('feedback-history').textContent()).toContain('Takt 3 in „Au clair de la lune (Anfang, linke Hand)“ braucht eine Schleife');
    await teacherDirective.getByRole('button', { name: /aufheben/ }).click();
    await page.locator('[data-testid="directive"][data-source="teacher"]').waitFor({ state: 'detached' });

    // without the teacher's directive the learner model steers the same way, with its own reason
    const again = await api(`/plan/regenerate?day=${tomorrow}`, { method: 'POST' });
    const loop = again.items.find((i: any) => i.kind === 'piece');
    expect(loop).toMatchObject({ ref: { id: PIECE }, fromMeasure: 2, toMeasure: 2, hands: 'L' });
    expect(loop.reason).toBe('Takt 3 in „Au clair de la lune (Anfang, linke Hand)“: zuletzt 12 von 12 Tönen daneben (die Töne kommen zu früh) – heute zuerst diese Stelle als Schleife mit der linken Hand allein.');
    expect((await api(`/directives?day=${tomorrow}`)).directives.map((d: any) => [d.source, d.kind])).toContainEqual(['rules', 'focus']);
  });

  it('shows the reason on the plan block ("Warum?") and the teacher\'s tip on the practice page', async () => {
    const page = nb.page;
    // today's plan was not started: it is rebuilt with the rule directive
    await api('/plan/regenerate', { method: 'POST' });
    await page.goto(server.url);
    const reason = page.locator(`[data-testid="plan-item"][data-ref="score:${PIECE}"] [data-testid="plan-reason"]`);
    await reason.waitFor();
    expect(await reason.textContent()).toMatch(/^Takt 3 in „Au clair de la lune \(Anfang, linke Hand\)“: zuletzt 12 von 12 Tönen daneben/);
    expect(await reason.evaluate((el) => getComputedStyle(el, '::before').content)).toContain('Warum?');
    const link = await page.locator(`[data-testid="plan-item"][data-ref="score:${PIECE}"]`).getAttribute('data-link');
    expect(link).toBe(`/ueben/${PIECE}?modus=spiel&tempo=60&von=3&bis=3&haende=L`);

    await page.goto(`${server.url}/ueben/${PIECE}`);
    const tip = page.getByTestId('piece-tip');
    await tip.waitFor();
    expect(await tip.getAttribute('data-source')).toBe('teacher');
    expect(await tip.textContent()).toMatch(/Tipp deines Lehrers.*Takt 3, linke Hand: zuerst allein in der Schleife, langsam und laut mitzählen\./);
    expect(await page.getByTestId('piece-tip-open').getAttribute('href')).toBe(`/ueben/${PIECE}?von=3&bis=3&haende=L`);
  });

  it('biases the sight-reading generator towards the notes that went wrong', async () => {
    const page = nb.page;
    // g¹ is answered wrongly four times in the reading trainer
    await api('/drills', {
      method: 'POST',
      data: {
        clientId: randomUUID(), kind: 'noten', durationMs: 60_000, total: 8, correct: 4,
        reviews: [...[0, 1, 2, 3].map(() => ({ cardId: 'r:t:67', correct: false, rtMs: 3200, answered: 65 })), ...[0, 1, 2, 3].map(() => ({ cardId: 'r:t:60', correct: true, rtMs: 1300 }))],
      },
    });
    const coach = await api('/learner/coach');
    expect(coach.bias.sightread.focusNotes).toEqual([67]);
    await page.goto(`${server.url}/trainer/blattspiel`);
    const params = JSON.parse(await waitAttr(page, 'sightread', 'data-params', (v) => v.includes('focusNotes')));
    expect(params.focusNotes).toEqual([67]);
    expect(await page.getByTestId('coach-bias').textContent()).toMatch(/Heute mit Schwerpunkt: mehr g¹ \(gingen zuletzt öfter daneben\)\./);
    await page.goto(`${server.url}/trainer/noten`);
    expect(await page.getByTestId('coach-bias').textContent()).toMatch(/Heute öfter dabei: g¹ \(Violinschlüssel\)\./);
  });

  it('shows the skill overview with trend text and problem spots on Fortschritt', async () => {
    const page = nb.page;
    await page.goto(`${server.url}/fortschritt`);
    await waitAttr(page, 'skills', 'data-measured', (v) => Number(v) >= 3);
    const timing = page.locator('[data-testid="skill"][data-skill="timing-L"]');
    // a third of a second early in one measure: the spread is large, the score low – but it is measured
    expect(await timing.getAttribute('data-score')).toMatch(/^\d+$/);
    expect(await timing.getByRole('meter').getAttribute('aria-valuetext')).toMatch(/^\d+ Prozent$/);
    expect(await timing.textContent()).toMatch(/Timing linke Hand.*Streuung \d+ ms über 3 Durchläufe/s);
    expect(await page.locator('[data-testid="skill"][data-skill="ear"]').textContent()).toContain('Noch keine Höraufgabe gelöst.');
    expect(await page.getByTestId('weak-spots').textContent()).toMatch(/Takt 3 in „Au clair de la lune \(Anfang, linke Hand\)“, linke Hand: 12 von 12 Tönen daneben – meist zu früh\./);
    expect(await page.getByTestId('behaviour').textContent()).toMatch(/Übeverhalten: 1 Übetag in vier Wochen/);
  });

  it('reviews a session by itself once it has been idle, without "Fertig für heute"', async () => {
    // a second learner practises and simply leaves
    const other = await openNotebook(server.url, { sub: `e2e-adaptive-idle-${randomUUID()}`, name: 'Ida Idle' }, { midi: false });
    try {
      const post = async (path: string, data: unknown) => expect((await other.page.request.post(`${server.url}/api${path}`, { data: data as never })).ok()).toBe(true);
      await post('/attempts', learnPayload(PIECE));
      for (let i = 0; i < 3; i++) await post('/attempts', playPayload(PIECE, { tempoPct: 60, offsetMs: early }));
      await other.page.goto(server.url);
      // nothing clicked: the scheduler notices the idle session (three seconds) and the open page shows the card on its next look
      const deadline = Date.now() + 30_000;
      let latest: any = null;
      while (!latest && Date.now() < deadline) {
        latest = (await (await other.page.request.get(`${server.url}/api/feedback/latest`)).json()).feedback;
        if (!latest) await new Promise((r) => setTimeout(r, 500));
      }
      expect(latest).toMatchObject({ kind: 'session', source: 'teacher', title: 'Takt 3 in „Au clair de la lune (Anfang, linke Hand)“ braucht eine Schleife' });
      await other.page.reload();
      await other.page.locator('[data-testid="today-feedback"] [data-testid="feedback"]').waitFor();
    } finally {
      await other.close();
    }
  });

  it('keeps touch targets at 44 px: quick guide summary, crumbs and feedback actions on a phone', async () => {
    const phone = await openNotebook(server.url, { sub: SUB, name: 'Ada Adaptiv' }, { midi: false, viewport: { width: 390, height: 844 }, mobile: true, deviceScaleFactor: 2 });
    try {
      const page = phone.page;
      const heights = (selector: string) => page.locator(selector).evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => Math.round(e.getBoundingClientRect().height)));
      await page.goto(`${server.url}/ueben/${PIECE}`);
      await page.getByTestId('quick-guide').waitFor();
      expect(Math.min(...(await heights('[data-testid="quick-guide"] > summary')))).toBeGreaterThanOrEqual(44);
      expect(Math.min(...(await heights('[data-testid="piece-tip"] .btn')))).toBeGreaterThanOrEqual(44);
      await page.goto(`${server.url}/trainer/blattspiel`);
      await page.getByTestId('sightread').waitFor();
      const links = await heights('main a');
      expect(links.length).toBeGreaterThan(0);
      expect(Math.min(...links)).toBeGreaterThanOrEqual(44);
      await page.goto(`${server.url}/lehrer`);
      await waitAttr(page, 'feedback-history', 'data-count', (v) => Number(v) >= 1);
      expect(Math.min(...(await heights('[data-testid="feedback-history"] .btn, [data-testid="directives"] .btn')))).toBeGreaterThanOrEqual(44);
      // no horizontal scrolling on the new sections
      for (const path of ['/', '/lehrer', '/fortschritt']) {
        await page.goto(`${server.url}${path}`);
        await page.waitForLoadState('networkidle');
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(1);
      }
    } finally {
      await phone.close();
    }
  });
});
