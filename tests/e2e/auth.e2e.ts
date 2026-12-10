// Local accounts end to end: first-run setup, login, logout, user management in the settings,
// self-signup, the operator CLI and the phone layout of the login page.

import { spawn } from 'node:child_process';
import path from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { openNotebook, startServer, type Notebook, type ServerHandle } from './harness';

const LOCAL = { AUTH_MODE: 'local', AUTH_INSECURE_DEV: '0' };
const PW = 'klavier-ueben-1';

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

/** `node dist/server/cli.js …` with the password on stdin, like an operator in a shell pipeline (German shell by default; `null` = no locale at all) */
function cli(args: string[], stdin = '', lang: 'de' | 'en' | null = 'de'): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.resolve('dist/server/cli.js'), ...args], { env: { PATH: process.env.PATH ?? '', DATABASE_URL: process.env.DATABASE_URL!, ...(lang ? { TASTENTIER_LANG: lang } : {}) }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('exit', (code) => resolve({ code: code ?? -1, out, err }));
    child.stdin.end(stdin);
  });
}

const view = (page: Page) => page.getByTestId('auth-page').getAttribute('data-view');

async function fillLogin(page: Page, username: string, password: string, repeat?: string) {
  await page.getByTestId('auth-username').fill(username);
  await page.getByTestId('auth-password').fill(password);
  if (repeat !== undefined) await page.getByTestId('auth-repeat').fill(repeat);
  await page.getByTestId('auth-submit').click();
}

beforeAll(async () => {
  // the server applies the migrations; accounts of an earlier run in the same database go away
  server = await startServer(LOCAL);
  await wipeAccounts();
  nb = await openNotebook(server.url, { sub: 'unused' }, { auth: false, midi: false });
  nb.page.on('pageerror', (e) => server.logs.push(`PAGEERROR ${e.message}\n`));
});

afterAll(async () => {
  await nb?.close();
  await server?.stop();
  await wipeAccounts();
});

describe('local accounts', () => {
  it('shows the one-time setup on a fresh server – without app navigation', async () => {
    expect((await fetch(`${server.url}/api/state`)).status).toBe(401);
    expect(await (await fetch(`${server.url}/api/auth/info`)).json()).toEqual({ mode: 'local', user: null, needsSetup: true, allowSignup: false, logoutUrl: null });

    const { page } = nb;
    await page.goto(server.url);
    await page.getByTestId('auth-page').waitFor();
    expect(await view(page)).toBe('setup');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Erstes Konto anlegen');
    expect(await page.getByLabel('Benutzername').count()).toBe(1);
    expect(await page.getByLabel('Passwort', { exact: true }).count()).toBe(1);
    expect(await page.locator('.tabbar, .topbar, nav').count()).toBe(0);

    // typo in the repetition: nothing is created
    await fillLogin(page, 'chef', PW, 'klavier-ueben-2');
    expect(await page.getByTestId('auth-error').textContent()).toContain('stimmen nicht überein');
    expect((await (await fetch(`${server.url}/api/auth/info`)).json()).needsSetup).toBe(true);
    // the typo can be found: "show password" reveals both fields
    await page.getByTestId('auth-show-password').check();
    expect(await page.getByTestId('auth-password').getAttribute('type')).toBe('text');
    expect(await page.getByTestId('auth-repeat').getAttribute('type')).toBe('text');
    await page.getByTestId('auth-show-password').uncheck();
    expect(await page.getByTestId('auth-password').getAttribute('type')).toBe('password');

    await fillLogin(page, 'chef', PW, PW);
    await page.getByTestId('today').waitFor();
    // the greeting uses the user name until a name is set in the settings
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toContain('Hallo chef');
    expect(await page.locator('.topbar').count()).toBe(1);

    const cookies = await nb.context.cookies(server.url);
    const session = cookies.find((c) => c.name === 'tastentier_session')!;
    expect(session).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
    expect(await page.evaluate(() => document.cookie)).not.toContain('tastentier_session');
  });

  it('keeps the session across a reload and manages users in the settings', async () => {
    const { page } = nb;
    await page.goto(`${server.url}/einstellungen`);
    const account = page.getByTestId('account-section');
    await account.waitFor();
    expect(await account.getAttribute('data-mode')).toBe('local');
    expect(await page.getByTestId('account-name').textContent()).toBe('chef');
    expect(await account.textContent()).toContain('Verwaltungskonto');

    await page.getByTestId('user-row-chef').waitFor();
    await page.getByTestId('new-username').fill('anna');
    await page.getByTestId('new-password').fill(PW);
    await page.getByTestId('user-add').click();
    await page.getByTestId('user-row-anna').waitFor();
    expect(await page.getByTestId('delete-chef').count()).toBe(0);

    // a second account with the same name is refused with a German message
    await page.getByTestId('new-username').fill('Anna');
    await page.getByTestId('new-password').fill(PW);
    await page.getByTestId('user-add').click();
    await page.getByTestId('user-admin-error').waitFor();
    expect(await page.getByTestId('user-admin-error').textContent()).toContain('gibt es schon');

    // reset anna's password
    await page.getByTestId('reset-anna').click();
    await page.getByTestId('reset-password').fill('annas-neues-pw-7');
    await page.getByTestId('reset-submit').click();
    await page.getByTestId('reset-anna').waitFor();
    const login = (password: string) => fetch(`${server.url}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'anna', password }) });
    expect((await login(PW)).status).toBe(401);
    expect((await login('annas-neues-pw-7')).status).toBe(200);
  });

  it('changes the own password, logs out and back in', async () => {
    const { page } = nb;
    // changing the password is folded away until asked for
    expect(await page.getByTestId('pw-current').isVisible()).toBe(false);
    await page.getByTestId('password-details').locator('summary').click();
    await page.getByTestId('pw-current').fill('falsch-falsch');
    await page.getByTestId('pw-new').fill('chef-neues-pw-3');
    await page.getByTestId('pw-repeat').fill('chef-neues-pw-3');
    await page.getByTestId('pw-submit').click();
    await page.getByTestId('pw-error').waitFor();
    expect(await page.getByTestId('pw-error').textContent()).toContain('aktuelle Passwort stimmt nicht');
    // a wrong current password does not end the session
    expect(await page.getByTestId('account-section').count()).toBe(1);

    await page.getByTestId('pw-current').fill(PW);
    await page.getByTestId('pw-submit').click();
    await page.getByTestId('toast-success').filter({ hasText: 'Passwort geändert' }).waitFor();

    await page.getByTestId('logout').click();
    await page.getByTestId('auth-page').waitFor();
    expect(await view(page)).toBe('login');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Anmelden');
    expect(await page.getByTestId('auth-submit').textContent()).toBe('Anmelden');
    // no self-signup unless the server allows it
    expect(await page.getByTestId('auth-to-signup').count()).toBe(0);
    expect((await nb.context.cookies(server.url)).some((c) => c.name === 'tastentier_session')).toBe(false);

    await fillLogin(page, 'chef', PW);
    await page.getByTestId('auth-error').waitFor();
    expect(await page.getByTestId('auth-error').textContent()).toContain('Benutzername oder Passwort stimmt nicht');

    await fillLogin(page, 'chef', 'chef-neues-pw-3');
    // back on the page that was open – the settings
    await page.getByTestId('settings').waitFor();
    await page.reload();
    await page.getByTestId('account-section').waitFor();
  });

  it('shows the login again when the session ended on the server', async () => {
    const { page } = nb;
    // the operator resets the password on the command line: every session of the account ends
    const reset = await cli(['user', 'passwd', 'chef'], `${PW}\n`);
    expect(reset).toMatchObject({ code: 0 });
    expect(reset.out).toContain('Passwort für „chef“ gesetzt');
    // the next request of the open app gets a 401 – the login page replaces the app without a reload
    await page.getByTestId('name').fill('Alex');
    await page.getByTestId('name').blur();
    await page.getByTestId('auth-page').waitFor();
    expect(await view(page)).toBe('login');
    await fillLogin(page, 'chef', PW);
    await page.getByTestId('settings').waitFor();
    expect(new URL(page.url()).pathname).toBe('/einstellungen');
    expect(await page.getByTestId('name').inputValue()).toBe('');
  });

  it('operator CLI: add, list, delete', async () => {
    const add = await cli(['user', 'add', 'kollege'], `${PW}\n`);
    expect(add).toMatchObject({ code: 0 });
    const gen = await cli(['user', 'add', 'gast', '--generate']);
    const generated = /Passwort: (\S+)/.exec(gen.out)![1];
    const list = await cli(['user', 'list']);
    expect(list.out.split('\n').filter(Boolean).map((l) => l.split('\t').slice(0, 2).join(' '))).toEqual(['anna user', 'chef admin', 'gast user', 'kollege user']);

    const login = (username: string, password: string) => fetch(`${server.url}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    expect((await login('kollege', PW)).status).toBe(200);
    expect((await login('gast', generated)).status).toBe(200);
    expect((await cli(['user', 'delete', 'gast'])).code).toBe(0);
    expect((await login('gast', generated)).status).toBe(401);
    expect(await cli(['user', 'add', 'kollege'], `${PW}\n`)).toMatchObject({ code: 1, err: expect.stringContaining('gibt es schon') });
    expect((await cli([])).code).toBe(2);
    // an English shell, or one without any locale, gets English
    expect(await cli(['user', 'add', 'kollege'], `${PW}\n`, 'en')).toMatchObject({ code: 1, err: expect.stringContaining('This user name already exists.') });
    expect((await cli(['--help'], '', null)).out).toMatch(/user management/);
    expect((await cli(['--help'])).out).toMatch(/Benutzerverwaltung/);
  });

  it('refuses a forged cross-site request although the browser has the session', async () => {
    const { page } = nb;
    await page.goto(`${server.url}/einstellungen`);
    await page.getByTestId('settings').waitFor();
    // what a form on a foreign page can do at most: no JSON, no custom header
    const status = await page.evaluate(async () => (await fetch('/api/plan/regenerate', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' })).status);
    expect(status).toBe(403);
    expect(await page.evaluate(async () => (await fetch('/api/auth/logout', { method: 'POST' })).status)).toBe(403);
    expect(await page.evaluate(async () => (await fetch('/api/auth/info')).json().then((i) => i.user?.username))).toBe('chef');
  });

  it('phone: login page fits the screen without tab bar, the app shell appears after login', async () => {
    const phone = await openNotebook(server.url, { sub: 'unused' }, { auth: false, midi: false, viewport: { width: 412, height: 860 }, mobile: true, deviceScaleFactor: 2 });
    try {
      const { page } = phone;
      await page.goto(server.url);
      await page.getByTestId('auth-page').waitFor();
      expect(await page.locator('.tabbar').count()).toBe(0);
      const card = (await page.locator('.auth-card').boundingBox())!;
      expect(card.x).toBeGreaterThanOrEqual(0);
      expect(card.x + card.width).toBeLessThanOrEqual(412);
      expect(card.y + card.height).toBeLessThanOrEqual(860);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
      // touch targets and no zoom-on-focus
      const submit = (await page.getByTestId('auth-submit').boundingBox())!;
      expect(submit.height).toBeGreaterThanOrEqual(44);
      expect(await page.getByTestId('auth-username').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);

      await fillLogin(page, 'anna', 'annas-neues-pw-7');
      await page.getByTestId('today').waitFor();
      expect(await page.getByRole('heading', { level: 1 }).textContent()).toContain('Hallo anna');
      const tabbar = (await page.locator('.tabbar').boundingBox())!;
      expect(tabbar.y + tabbar.height).toBeGreaterThan(800);

      // an ordinary user sees the account but no user management
      await page.goto(`${server.url}/einstellungen`);
      await page.getByTestId('account-section').waitFor();
      expect(await page.getByTestId('password-form').count()).toBe(1);
      expect(await page.getByTestId('user-admin').count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
      await page.getByTestId('logout').click();
      await page.getByTestId('auth-page').waitFor();
      expect(await page.locator('.tabbar').count()).toBe(0);
    } finally {
      await phone.close();
    }
  });

  it('offers self-signup only when ALLOW_SIGNUP is set', async () => {
    const open = await startServer({ ...LOCAL, ALLOW_SIGNUP: '1' });
    const visitor = await openNotebook(open.url, { sub: 'unused' }, { auth: false, midi: false });
    try {
      const { page } = visitor;
      await page.goto(open.url);
      await page.getByTestId('auth-page').waitFor();
      expect(await view(page)).toBe('login');
      await page.getByTestId('auth-to-signup').click();
      expect(await view(page)).toBe('signup');
      expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Konto anlegen');
      await fillLogin(page, 'chef', PW, PW);
      expect(await page.getByTestId('auth-error').textContent()).toContain('gibt es schon');
      await fillLogin(page, 'neuling', PW, PW);
      await page.getByTestId('today').waitFor();
      await page.goto(`${open.url}/einstellungen`);
      await page.getByTestId('account-section').waitFor();
      expect(await page.getByTestId('account-name').textContent()).toBe('neuling');
      expect(await page.getByTestId('user-admin').count()).toBe(0);
    } finally {
      await visitor.close();
      await open.stop();
    }
  });
});

describe('other modes in the browser', () => {
  it('forward: logged in by the proxy headers, logout link from FORWARD_AUTH_LOGOUT_URL; a hint without them', async () => {
    const fwd = await startServer({ AUTH_MODE: 'forward', AUTH_INSECURE_DEV: '0', FORWARD_AUTH_TRUSTED_PROXIES: '127.0.0.1,::1', FORWARD_AUTH_USER_HEADER: 'Remote-User', FORWARD_AUTH_NAME_HEADER: 'Remote-Name', FORWARD_AUTH_LOGOUT_URL: 'https://id.example/logout' });
    const viaProxy = await openNotebook(fwd.url, { sub: 'unused' }, { auth: false, midi: false });
    const direct = await openNotebook(fwd.url, { sub: 'unused' }, { auth: false, midi: false });
    try {
      await viaProxy.context.setExtraHTTPHeaders({ 'Remote-User': 'e2e-fwd', 'Remote-Name': 'Erika Beispiel' });
      await viaProxy.page.goto(`${fwd.url}/einstellungen`);
      await viaProxy.page.getByTestId('account-section').waitFor();
      expect(await viaProxy.page.getByTestId('account-section').getAttribute('data-mode')).toBe('forward');
      expect(await viaProxy.page.getByTestId('account-name').textContent()).toBe('Erika Beispiel');
      expect(await viaProxy.page.getByTestId('logout').getAttribute('href')).toBe('https://id.example/logout');
      expect(await viaProxy.page.getByTestId('password-form').count()).toBe(0);
      const state = await viaProxy.page.evaluate(async () => (await (await fetch('/api/state')).json()).user);
      expect(state).toMatchObject({ id: 'fwd:e2e-fwd', name: 'Erika Beispiel' });

      // no header: no login page of our own, only the hint
      await direct.page.goto(fwd.url);
      await direct.page.getByText('Nicht angemeldet – bitte über das Portal anmelden').waitFor();
      expect(await direct.page.getByTestId('auth-page').count()).toBe(0);
    } finally {
      await viaProxy.close();
      await direct.close();
      await fwd.stop();
      const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
      await sql`DELETE FROM users WHERE id = 'fwd:e2e-fwd'`;
      await sql.end({ timeout: 2 });
    }
  });

  it('forward: refuses to start without FORWARD_AUTH_TRUSTED_PROXIES', async () => {
    await expect(startServer({ AUTH_MODE: 'forward', AUTH_INSECURE_DEV: '0' })).rejects.toThrow(/FORWARD_AUTH_TRUSTED_PROXIES/);
  });
});
