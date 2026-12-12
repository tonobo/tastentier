// English UI of the app shell, the learner pages (Today, Path, Pieces, Progress, Settings, Teacher) and the
// account pages: the language is switched with the selector in the settings (or on the login page), then every
// page is visited, its texts are checked and the whole page is scanned for German (./english.ts).
// The German UI is covered by the other suites; pages with practice data by english-pages.e2e.ts.

import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { germanWords } from '../support/german';
import { expectEnglishPage } from './english';
import { openNotebook, openSettingsGroup, sleep, startServer, type Notebook, type ServerHandle } from './harness';


const text = (page: Page, selector: string) => page.locator(selector).first().innerText();
/** Field labels and kickers are shown in capitals by the stylesheet, which innerText reflects. */
const lower = async (page: Page, selector: string) => (await text(page, selector)).toLowerCase();
/** German words in a text; every page is also scanned as a whole with `expectEnglishPage`. */
const german = (s: string) => germanWords(s);

async function waitLang(page: Page, lang: 'de' | 'en') {
  await page.waitForFunction((l) => document.documentElement.lang === l, lang);
}

describe('app shell and learner pages in English', () => {
  const SUB = `e2e-english-shell-${randomUUID()}`;
  let server: ServerHandle;
  let nb: Notebook;
  const apiLanguages: string[] = [];

  const api = async <T = any>(path: string): Promise<T> => {
    const res = await nb.page.request.fetch(`${server.url}/api${path}`);
    if (!res.ok()) throw new Error(`${path}: HTTP ${res.status()} ${await res.text()}`);
    return (await res.json()) as T;
  };
  const waitSetting = async (key: string, value: unknown) => {
    for (let i = 0; i < 100 && (await api('/state')).settings[key] !== value; i++) await sleep(50);
    expect((await api('/state')).settings[key]).toBe(value);
  };

  beforeAll(async () => {
    server = await startServer();
    nb = await openNotebook(server.url, { sub: SUB, name: 'English Tester' }, { midi: false });
    nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
    nb.page.on('request', (r) => {
      if (new URL(r.url()).pathname.startsWith('/api/')) apiLanguages.push(r.headers()['accept-language'] ?? '');
    });
  });

  afterAll(async () => {
    await nb?.close();
    await server?.stop();
    expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
  });

  it('starts in the browser language (German) and switches to English in the settings', async () => {
    const { page } = nb;
    await page.goto(`${server.url}/einstellungen`);
    await page.getByTestId('settings').waitFor();
    await waitLang(page, 'de');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Einstellungen');
    expect(await page.locator('.topnav a span').allTextContents()).toEqual(['Heute', 'Lernpfad', 'Trainer', 'Stücke', 'Lehrer', 'Fortschritt', 'Einstellungen']);
    // the first visit stored the browser language, and the app tells the server which language it shows
    await waitSetting('language', 'de');
    expect(new Set(apiLanguages)).toEqual(new Set(['de']));

    apiLanguages.length = 0;
    await page.getByTestId('language').locator('button[data-value="en"]').click();
    await waitLang(page, 'en');
    await waitSetting('language', 'en');
    // the note naming follows the language as long as the learner had not chosen the other one
    await waitSetting('naming', 'en');
    expect(apiLanguages.length).toBeGreaterThan(0);
    expect(new Set(apiLanguages)).toEqual(new Set(['en']));

    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Settings');
    expect(await page.locator('.topnav a span').allTextContents()).toEqual(['Today', 'Path', 'Trainers', 'Pieces', 'Teacher', 'Progress', 'Settings']);
    expect(await page.locator('.tabbar a span').allTextContents()).toEqual(['Today', 'Path', 'Trainers', 'Pieces', 'Teacher', 'Progress', 'Settings']);
    expect(await page.locator('nav.topnav').getAttribute('aria-label')).toBe('Main navigation');
    expect(await page.locator('.brand').getAttribute('aria-label')).toBe('Tastentier – home');
    expect(await page.getByTestId('midi-pill').getAttribute('title')).toBe('MIDI settings');
  });

  it('settings: every section is English', async () => {
    const { page } = nb;
    expect(await page.locator('[data-testid="settings"] h2').allTextContents()).toEqual(['Connect your instrument', 'You and your practice', 'Sound', 'Language and display', 'Teacher', 'Account']);
    // the folded cards name their state in the title
    expect(await page.getByTestId('settings-instrument').locator('summary').innerText()).toMatch(/Fine-tune your instrument\s+88 keys · touch response: Detect automatically · pedal: When one is heard/);
    expect(await page.getByTestId('settings-timing').locator('summary').innerText()).toMatch(/Match the timing \(latency\)\s+Not measured yet – takes half a minute/);
    await openSettingsGroup(page, 'settings-instrument');
    await openSettingsGroup(page, 'settings-timing');
    const all = await text(page, '[data-testid="settings"]');
    expect(all).toContain('Play a key – what arrives shows up here.');
    expect(all).toContain('88 keys (A0 to C8) – full piano keyboard');
    expect(all).toContain('Range: A0 to C8.');
    expect(all.toLowerCase()).toContain('touch response (loud and soft depending on how hard you play)');
    expect(all).toContain('Current: 0 ms (not measured yet)');
    expect(all).toContain('Start measuring');
    expect(all.toLowerCase()).toContain('daily goal: 20 minutes');
    expect(all.toLowerCase()).toContain('weekly goal: 5 of 7 days');
    expect(all).toContain('German (C D E F G A H)');
    expect(all).toContain('Teacher runs on: off');
    expect(all).toContain('Review every practice session by itself');
    expect(all).toContain('Development mode: this server runs without sign-in.');
    expect(all).toContain('Signed in as English Tester · Tastentier stores everything on the server');
    expect(await page.getByTestId('name').getAttribute('placeholder')).toBe('Your first name');
    expect(await page.getByTestId('velocity-mode').getAttribute('aria-label')).toBe('Touch response');
    // the selector names every language in itself
    expect(await page.getByTestId('language').locator('button').allTextContents()).toEqual(['Deutsch', 'English']);
    expect(german(all)).toEqual([]);
    await expectEnglishPage(page, 'Settings');
  });

  it('today: greeting, date, streak, plan frame and tiles are English', async () => {
    const { page } = nb;
    await page.locator('.topnav a', { hasText: 'Today' }).click();
    await page.getByTestId('today').waitFor();
    await page.getByTestId('plan-item').first().waitFor();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Hello English');
    expect(await lower(page, '.hero .kicker')).toMatch(/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday) \d{1,2} (january|february|march|april|may|june|july|august|september|october|november|december)$/);
    expect(await page.locator('.hero-streak .day span').allTextContents()).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    const streak = await text(page, '[data-testid="streak"]');
    expect(streak).toContain('0 of 5 days this week');
    // no "0 practice days" on the first day: the totals appear once there is something to count
    expect(streak).not.toContain('practice days');
    expect(german(streak)).toEqual([]);
    const head = await text(page, '[data-testid="plan"] .section-head');
    expect(head).toContain('Today’s plan');
    expect(head).toMatch(/\d+ minutes · put together automatically/);
    expect(head).toContain('Let’s go');
    expect(german(head)).toEqual([]);
    expect(await text(page, '[data-testid="plan"] .plan-foot')).toMatch(/^Plan does not suit you\?\s+Regenerate$/);
    expect(await page.getByTestId('plan-item').first().locator('a.btn').textContent()).toBe('Start');
    expect(await page.getByTestId('plan-item').first().locator('input').getAttribute('aria-label')).toMatch(/ done$/);
    // first visit: the welcome takes the place of the instrument tile
    const welcome = await text(page, '[data-testid="welcome"]');
    expect(welcome).toContain('Welcome to Tastentier!');
    expect(welcome).toContain('What should we call you?');
    expect(welcome).toContain('The on-screen keyboard and the computer keyboard work too.');
    expect(welcome).toContain('Start the first lesson');
    expect(german(welcome)).toEqual([]);
    const songs = await text(page, '[data-testid="today-songs"]');
    expect(songs).toContain('These songs are coming next');
    expect(songs).toMatch(/Unit 2 · lesson “/);
    expect(german(songs.replace(/Zwillinge und Drillinge|Kleines Lamm|Freude, schöner Götterfunken/g, ''))).toEqual([]);
    const tiles = await page.locator('.today .grid.two').innerText();
    expect(tiles).not.toContain('No instrument connected');
    expect(tiles).toContain('Automatic guidance');
    expect(tiles).toContain('View feedback');
    expect(german(tiles)).toEqual([]);
    expect(await page.locator('.mascot').first().getAttribute('aria-label')).not.toMatch(/Stufe/);
    await expectEnglishPage(page, 'Today');
  });

  it('learning path and lesson page: frame texts are English', async () => {
    const { page } = nb;
    await page.locator('.topnav a', { hasText: 'Path' }).click();
    await page.getByTestId('path').waitFor();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Learning path');
    expect(await text(page, '[data-testid="path"] .lead')).toContain('Your way through the first year');
    // one primary action: the next lesson
    expect(await page.getByTestId('path-continue').textContent()).toMatch(/^(Start|Continue) lesson$/);
    expect(await text(page, '[data-testid="song-road"] h2')).toBe('Your songs along the way');
    expect(await lower(page, '[data-unit] .kicker')).toMatch(/^unit 1 · /);
    await expectEnglishPage(page, 'Path');

    await page.locator('[data-lesson]').first().click();
    await page.getByTestId('lesson').waitFor();
    expect(await text(page, '.crumbs')).toMatch(/^Learning path · Unit 1: /);
    expect(await lower(page, '.goals .label')).toBe('learning goals');
    expect(await page.getByTestId('complete-lesson').textContent()).toMatch(/^(Read – mark as complete|I know this already – skip)$/);
    await page.getByTestId('complete-lesson').click();
    await page.locator('[data-testid="lesson"][data-completed="true"]').waitFor();
    expect(await text(page, '[data-testid="lesson"] h1 .badge')).toBe('completed');
    expect(await page.locator('[data-testid="lesson"] button', { hasText: 'Reopen' }).count()).toBe(1);
    await expectEnglishPage(page, 'first lesson');

    await page.goto(`${server.url}/lernpfad/gibt-es-nicht`);
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Lesson not found');
    expect(await page.locator('main a.btn').textContent()).toBe('To the learning path');
    await expectEnglishPage(page, 'unknown lesson');
  });

  it('pieces: list frame, editor with format help, saving and deleting are English', async () => {
    const { page } = nb;
    await page.goto(`${server.url}/stuecke`);
    await page.getByTestId('pieces').waitFor();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Pieces');
    expect(await page.locator('[data-testid="pieces"] .segmented button').allTextContents()).toEqual(['All', 'Songs', 'Exercises', 'Technique', 'Own (0)']);
    expect(await text(page, '[data-testid="own-pieces"]')).toContain('None yet. Add a piece of your own');
    expect(await page.locator('[data-score] .btn.primary-soft').first().textContent()).toBe('Practise');
    expect(await page.locator('[data-score] button').first().textContent()).toBe('Set as goal');
    expect(await page.locator('[data-score] .stars').first().getAttribute('aria-label')).toBe('0 of 3 stars');
    expect(await page.locator('[data-score] [data-testid="ladder"]').first().getAttribute('aria-label')).toBe('Tempo ladder: step 60 %');
    await expectEnglishPage(page, 'Pieces');

    await page.getByTestId('new-piece').click();
    await page.getByTestId('editor').waitFor();
    expect(await page.getByTestId('new-piece').textContent()).toBe('Close');
    await page.locator('.format-help summary').click();
    const editor = await text(page, '[data-testid="editor"] .grid > div');
    expect(editor).toContain('Title');
    expect(editor).toContain('How the format works');
    expect(editor).toContain('R: right hand, L: left hand, A: chord symbols (C:1 G7:2), D: dynamics (p:1 f:1).');
    expect(editor).toContain('<c e g>2 chord');
    expect(editor).toContain('Title missing');
    // the header keywords of the text format are the same in every language
    expect(germanWords(editor, ['auftakt:', 'tonart:', 'takt:'])).toEqual([]);
    await expectEnglishPage(page, 'Pieces with editor', { allowed: ['auftakt:', 'tonart:', 'takt:'] });
    expect(await page.locator('#piece-title').getAttribute('placeholder')).toBe('e.g. My first song');

    await page.locator('#piece-title').fill('My tune');
    await page.getByTestId('save-piece').click();
    expect(await page.getByTestId('toast-success').first().textContent()).toContain('“My tune” saved');
    await page.locator('[data-testid="pieces"] .segmented button.active', { hasText: 'Own (1)' }).waitFor();
    expect(await text(page, '[data-testid="pieces"] > section.card li')).toContain('own piece');

    let question = '';
    page.once('dialog', (d) => {
      question = d.message();
      void d.accept();
    });
    await page.locator('[data-testid="pieces"] > section.card li button', { hasText: 'Delete' }).click();
    await page.locator('[data-testid="pieces"] .segmented button', { hasText: 'Own (0)' }).waitFor();
    expect(question).toBe('Really delete “My tune”? The saved attempts are kept.');
  });

  it('progress: figures, charts, skills and mascot frame are English', async () => {
    const { page } = nb;
    await page.goto(`${server.url}/fortschritt`);
    await page.getByTestId('progress').waitFor();
    await page.getByTestId('skills').waitFor();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Progress');
    expect(await page.locator('[data-testid="progress"] .stat .label').allTextContents()).toEqual(['Practice days', 'Weeks in a row', 'Stars', 'Clean runs']);
    const stats = await text(page, '[data-testid="progress"] .grid.four');
    expect(stats).toContain('0 min of active practice');
    expect(stats).toContain('Best 0 · goal 5 days');
    expect(stats).toContain('0 pieces with three stars');
    expect(stats).toContain('out of 0 attempts');
    expect(german(stats)).toEqual([]);
    expect(await page.locator('[data-testid="progress"] h2').allTextContents()).toEqual(expect.arrayContaining(['Your skills', 'Practice time per day', 'Practice time per week', 'You and yourself four weeks ago', 'Reading speed', 'Pieces', 'The Tastentier']));
    expect(await text(page, '[data-testid="skills"]')).toContain('No data yet. After your first exercises in play mode');
    expect(german(await text(page, '[data-testid="skills"]'))).toEqual([]);
    expect(await page.locator('.chart').first().getAttribute('aria-label')).toBe('Practice time per day over the last four weeks');
    expect(await text(page, '.chart-tip')).toBe('Unit: min · dashed: daily goal 20 min');
    // chart labels are dates in the English style ("7 Dec")
    expect(await page.locator('.chart .axis-label[text-anchor="middle"]').first().textContent()).toMatch(/^\d{1,2} [A-Z][a-z]{2}$/);
    const all = await text(page, '[data-testid="progress"]');
    expect(all).toContain('Not enough rounds yet to show a trend.');
    expect(all).toContain('No stars yet.');
    expect(all).toContain('It grows with milestones – never with minutes.');
    expect(all).toContain('from the start');
    expect(all).toMatch(/Milestones\s*\d+ of \d+/);
    await expectEnglishPage(page, 'Progress');
  });

  it('teacher: the page without a configured teacher is English', async () => {
    const { page } = nb;
    await page.goto(`${server.url}/lehrer`);
    // the technical line is only shown with a running teacher; without one the notice card explains it
    await page.getByTestId('teacher-mode').waitFor({ state: 'attached' });
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Teacher');
    expect(await page.getByTestId('teacher-mode').textContent()).toBe('Teacher runs on: off');
    expect(await page.locator('[data-testid="teacher"] h2').allTextContents()).toEqual(['The teacher is not set up', 'Your teacher’s directives', 'The teacher’s notes', 'Feedback']);
    expect(await page.getByTestId('evaluate').textContent()).toBe('Review session');
    expect(await page.getByTestId('weekly').textContent()).toBe('Weekly review');
    expect(await page.getByTestId('chat-send').getAttribute('aria-label')).toBe('Send');
    expect(await page.getByTestId('chat-input').getAttribute('placeholder')).toBe('Teacher not set up');
    const all = await text(page, '[data-testid="teacher"]');
    expect(all).toContain('The conversation with the teacher appears here.');
    expect(all).toContain('None at the moment. The plan follows the learning path.');
    expect(all).toContain('No notes yet.');
    expect(all).toContain('with “Done for today” on the home page');
    expect(german(all)).toEqual([]);
    await expectEnglishPage(page, 'Teacher');
  });

  it('unknown page and switching back to German', async () => {
    const { page } = nb;
    await page.goto(`${server.url}/gibt-es-nicht`);
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Page not found');
    expect(await page.locator('main a.btn').textContent()).toBe('Back to home');
    await expectEnglishPage(page, 'unknown page');

    // a reload keeps the language: it is stored with the learner's settings
    await page.goto(`${server.url}/einstellungen`);
    await page.getByTestId('settings').waitFor();
    await waitLang(page, 'en');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Settings');

    await page.getByTestId('language').locator('button[data-value="de"]').click();
    await waitLang(page, 'de');
    await waitSetting('language', 'de');
    await waitSetting('naming', 'de');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Einstellungen');
    expect(await page.locator('.topnav a span').first().textContent()).toBe('Heute');
    expect(await lower(page, '[data-testid="settings"]')).toContain('tagesziel: 20 minuten');
  });
});

describe('login, setup and account pages in English', () => {
  const PW = 'practise-piano-1';
  let server: ServerHandle;
  let nb: Notebook;

  async function wipeAccounts() {
    const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      await sql`DELETE FROM users WHERE id LIKE 'local:%'`;
      await sql`DELETE FROM local_users`;
    } finally {
      await sql.end({ timeout: 2 });
    }
  }

  beforeAll(async () => {
    server = await startServer({ AUTH_MODE: 'local', AUTH_INSECURE_DEV: '0' });
    await wipeAccounts();
    nb = await openNotebook(server.url, { sub: 'unused' }, { auth: false, midi: false });
    nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
  });

  afterAll(async () => {
    await nb?.close();
    await server?.stop();
    await wipeAccounts();
    expect(server?.logs.filter((l) => l.startsWith('PAGEERROR')) ?? []).toEqual([]);
  });

  it('the setup page follows the browser and offers a language switch', async () => {
    const { page } = nb;
    await page.goto(server.url);
    await page.getByTestId('auth-page').waitFor();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Erstes Konto anlegen');
    expect(await page.getByTestId('auth-language').locator('button').allTextContents()).toEqual(['Deutsch', 'English']);
    expect(await page.getByTestId('auth-language').locator('button[aria-pressed="true"]').textContent()).toBe('Deutsch');

    await page.getByTestId('auth-language').locator('button[data-value="en"]').click();
    await waitLang(page, 'en');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Create the first account');
    expect(await page.getByLabel('Username').count()).toBe(1);
    expect(await page.getByLabel('Password', { exact: true }).count()).toBe(1);
    expect(await page.getByLabel('Repeat password').count()).toBe(1);
    expect(await page.getByTestId('auth-submit').textContent()).toBe('Create account');
    const card = await text(page, '.auth-card');
    expect(card).toContain('Welcome! There is no account on this server yet.');
    expect(card).toContain('At least 8 characters.');
    expect(german(card)).toEqual([]);
    await expectEnglishPage(page, 'setup page');

    await page.getByTestId('auth-username').fill('chef');
    await page.getByTestId('auth-password').fill(PW);
    await page.getByTestId('auth-repeat').fill(`${PW}x`);
    await page.getByTestId('auth-submit').click();
    expect(await page.getByTestId('auth-error').textContent()).toBe('The two passwords do not match.');

    // the choice survives a reload, before anybody is logged in
    await page.reload();
    await page.getByTestId('auth-page').waitFor();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Create the first account');
  });

  it('a new account starts in the language chosen on the login page', async () => {
    const { page } = nb;
    await page.getByTestId('auth-username').fill('chef');
    await page.getByTestId('auth-password').fill(PW);
    await page.getByTestId('auth-repeat').fill(PW);
    await page.getByTestId('auth-submit').click();
    await page.getByTestId('today').waitFor();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Hello chef');
    expect(await page.locator('.topnav a span').first().textContent()).toBe('Today');
    let language: unknown;
    for (let i = 0; i < 100 && language !== 'en'; i++) {
      language = (await (await page.request.fetch(`${server.url}/api/state`)).json()).settings.language;
      if (language !== 'en') await sleep(50);
    }
    expect(language).toBe('en');
  });

  it('account section: password form and user management are English', async () => {
    const { page } = nb;
    await page.goto(`${server.url}/einstellungen`);
    await page.getByTestId('user-admin').waitFor();
    await page.getByTestId('user-row-chef').waitFor();
    await page.getByTestId('password-details').locator('summary').click();
    const account = await text(page, '[data-testid="account-section"]');
    expect(account).toContain('Account');
    expect(account).toContain('Signed in as chef · admin account');
    expect(account).toContain('Change password');
    expect(account).toContain('Manage users');
    expect(account).toContain('chef (you)');
    expect(account).toContain('may manage users');
    expect(german(account)).toEqual([]);
    await expectEnglishPage(page, 'Settings with account section');
    expect(await page.getByLabel('Current password').count()).toBe(1);
    expect(await page.getByLabel('New password', { exact: true }).count()).toBe(1);
    expect(await page.getByLabel('Repeat new password').count()).toBe(1);
    expect(await page.locator('[data-testid="user-admin"] th').allTextContents()).toEqual(['Username', 'Admin', 'Since', '']);
    // the date of creation in the English style
    expect(await page.locator('[data-testid="user-row-chef"] td').nth(2).textContent()).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);

    await page.getByTestId('pw-current').fill(PW);
    await page.getByTestId('pw-new').fill(`${PW}-new`);
    await page.getByTestId('pw-repeat').fill(`${PW}-other`);
    await page.getByTestId('pw-submit').click();
    expect(await page.getByTestId('pw-error').textContent()).toBe('The two new passwords do not match.');

    await page.getByTestId('new-username').fill('anna');
    await page.getByTestId('new-password').fill(PW);
    await page.getByTestId('user-add').click();
    expect(await page.getByTestId('toast-success').first().textContent()).toBe('Account “anna” created');
    await page.getByTestId('user-row-anna').waitFor();
    expect(await page.getByTestId('reset-anna').textContent()).toBe('Set password');
    let question = '';
    page.once('dialog', (d) => {
      question = d.message();
      void d.accept();
    });
    await page.getByTestId('delete-anna').click();
    await page.getByTestId('user-row-anna').waitFor({ state: 'detached' });
    expect(question).toBe('Really delete the account “anna”? All learning progress of this account will be lost.');
  });

  it('logout leads to the English login page; German is one click away', async () => {
    const { page } = nb;
    expect(await page.getByTestId('logout').textContent()).toBe('Sign out');
    await page.getByTestId('logout').click();
    await page.getByTestId('auth-page').waitFor();
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Sign in');
    expect(await page.getByTestId('auth-submit').textContent()).toBe('Sign in');
    expect(await page.locator('.tabbar, .topbar, nav').count()).toBe(0);
    await expectEnglishPage(page, 'login page');

    await page.getByTestId('auth-language').locator('button[data-value="de"]').click();
    await waitLang(page, 'de');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Anmelden');
    expect(await page.getByLabel('Benutzername').count()).toBe(1);

    // the stored setting of the account wins over the choice on the login page
    await page.getByTestId('auth-username').fill('chef');
    await page.getByTestId('auth-password').fill(PW);
    await page.getByTestId('auth-submit').click();
    await page.getByTestId('settings').waitFor();
    await waitLang(page, 'en');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Settings');
  });
});
