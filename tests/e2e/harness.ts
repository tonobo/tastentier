import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import { fakeJwt } from '../helpers';

export const CHROMIUM = process.env.CHROMIUM_PATH ?? '/usr/sbin/chromium';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

export interface ServerHandle {
  url: string;
  port: number;
  logs: string[];
  stop: () => Promise<void>;
}

/** Start the real built server (`node dist/server/index.js`). */
export async function startServer(extraEnv: Record<string, string> = {}): Promise<ServerHandle> {
  const entry = path.resolve('dist/server/index.js');
  if (!existsSync(entry) || !existsSync(path.resolve('dist/web/index.html'))) throw new Error('dist/ is missing – run `npm run build` first (npm run test:e2e does this).');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set – run through scripts/with-postgres.mjs (npm run test:e2e does this).');
  const port = await freePort();
  const logs: string[] = [];
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? os.tmpdir(), DATABASE_URL: process.env.DATABASE_URL, PORT: String(port), LOG_LEVEL: 'warn',
    AUTH_INSECURE_DEV: '1', NODE_ENV: 'production', ...extraEnv,
  };
  const child: ChildProcess = spawn(process.execPath, [entry], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout!.on('data', (d) => logs.push(String(d)));
  child.stderr!.on('data', (d) => logs.push(String(d)));
  let exited = false;
  child.on('exit', () => (exited = true));
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (exited) throw new Error(`server exited during startup:\n${logs.join('')}`);
    try {
      const r = await fetch(`${url}/readyz`);
      if (r.ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) throw new Error(`server did not become ready:\n${logs.join('')}`);
    await new Promise((r) => setTimeout(r, 150));
  }
  return {
    url, port, logs,
    stop: () =>
      new Promise<void>((resolve) => {
        if (exited) return resolve();
        child.once('exit', () => resolve());
        child.kill('SIGTERM');
        setTimeout(() => !exited && child.kill('SIGKILL'), 4000).unref();
      }),
  };
}

export interface Notebook {
  context: BrowserContext;
  page: Page;
  token: string;
  /** Content-Security-Policy violations the browser reported on any page of this notebook */
  cspViolations: string[];
  /** closes the browser; fails when the Content-Security-Policy blocked anything */
  close: () => Promise<void>;
}

/**
 * One "notebook": its own Chromium profile, logged in through the gateway header.
 *
 * Web MIDI permission: Playwright's grantPermissions() only overrides the permission query, but
 * Chromium's browser process additionally requires the per-origin content setting before it
 * delivers MIDI data to a renderer. The profile therefore starts with that setting granted –
 * the same state a user has after clicking "Allow".
 */
export async function openNotebook(baseUrl: string, user: { sub: string; name?: string }, opts: { midi?: boolean; viewport?: { width: number; height: number }; colorScheme?: 'light' | 'dark'; auth?: boolean; hasTouch?: boolean; mobile?: boolean; deviceScaleFactor?: number; webgl?: boolean; reducedMotion?: boolean } = {}): Promise<Notebook> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tastentier-profile-'));
  mkdirSync(path.join(dir, 'Default'), { recursive: true });
  if (opts.midi !== false) {
    const pattern = `${baseUrl},*`;
    writeFileSync(
      path.join(dir, 'Default', 'Preferences'),
      JSON.stringify({ profile: { content_settings: { exceptions: { midi: { [pattern]: { setting: 1 } }, midi_sysex: { [pattern]: { setting: 1 } } } } } }),
    );
  }
  const token = fakeJwt({ sub: user.sub, preferred_username: user.name ?? user.sub, iss: 'e2e', exp: Math.floor(Date.now() / 1000) + 3600 });
  const context = await chromium.launchPersistentContext(dir, {
    executablePath: CHROMIUM,
    headless: true,
    // WebGL (software-rendered here) is only on for the tests of the 3D hands: everywhere else the page runs as on a
    // device without 3D support, with the 2D hands, and no test pays for rendering on the CPU
    args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--mute-audio',
      ...(opts.webgl ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-3d-apis'])],
    viewport: opts.viewport ?? { width: 1280, height: 900 },
    colorScheme: opts.colorScheme ?? 'light',
    ...(opts.reducedMotion ? { reducedMotion: 'reduce' as const } : {}),
    hasTouch: opts.hasTouch ?? opts.mobile ?? false,
    // phone emulation: meta viewport and coarse pointer
    ...(opts.mobile ? { isMobile: true } : {}),
    ...(opts.deviceScaleFactor ? { deviceScaleFactor: opts.deviceScaleFactor } : {}),
    locale: 'de-DE',
    timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone,
    extraHTTPHeaders: opts.auth === false ? {} : { Authorization: `Bearer ${token}` },
  });
  // the app's CSP must not get in the way of anything it does (VexFlow, three.js, previews, the teacher chat):
  // every E2E checks that the browser blocked nothing
  const cspViolations: string[] = [];
  const watched = new WeakSet<Page>();
  const watchCsp = (p: Page) => {
    if (watched.has(p)) return;
    watched.add(p);
    p.on('console', (m) => {
      if (/Content Security Policy/i.test(m.text())) cspViolations.push(m.text());
    });
  };
  context.on('page', watchCsp);
  const page = context.pages()[0] ?? (await context.newPage());
  watchCsp(page);
  page.setDefaultTimeout(20_000);
  return {
    context, page, token, cspViolations,
    close: async () => {
      await context.close().catch(() => {});
      rmSync(dir, { recursive: true, force: true });
      if (cspViolations.length) throw new Error(`Content-Security-Policy violations:\n${cspViolations.join('\n')}`);
    },
  };
}

/** Wait until a data attribute on an element satisfies a predicate; returns its value. */
export async function waitAttr(page: Page, testId: string, attr: string, pred: (v: string) => boolean, timeout = 30_000): Promise<string> {
  const deadline = Date.now() + timeout;
  let last = '';
  for (;;) {
    last = (await page.getByTestId(testId).first().getAttribute(attr, { timeout: 5000 }).catch(() => null)) ?? '';
    if (pred(last)) return last;
    if (Date.now() > deadline) throw new Error(`timeout waiting for [data-testid=${testId}] ${attr} (last value: "${last}")`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Practice page: open the options panel (tempo, bars, aids) if it is closed. */
export async function openPracticeOptions(page: Page): Promise<void> {
  const more = page.getByTestId('controls-more');
  if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
}

/** Unfold a folded settings card (Settings: "settings-instrument", "settings-timing") – like a learner clicking its title. */
export async function openSettingsGroup(page: Page, testId: string): Promise<void> {
  const group = page.getByTestId(testId);
  if ((await group.getAttribute('open')) === null) await group.locator('summary').click();
}
