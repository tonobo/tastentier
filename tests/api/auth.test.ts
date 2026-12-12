import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOGIN_MAX_FAILURES } from '../../src/server/authRoutes';
import { defaultForwardAuth, defaultLocalAuth } from '../../src/server/config';
import * as local from '../../src/server/localAuth';
import { runUserCli, type CliIo } from '../../src/server/userCli';
import { fakeJwt, hasDb, setupApp, type TestEnv } from '../helpers';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
interface CallOpts {
  cookie?: string;
  headers?: Record<string, string>;
  ip?: string;
  /** send exactly these headers – no JSON content type, no app marker */
  bare?: boolean;
}

function caller(env: () => TestEnv) {
  return async (method: Method, url: string, payload?: unknown, opts: CallOpts = {}) => {
    const headers: Record<string, string> = { ...(opts.bare ? {} : { 'x-requested-with': 'tastentier' }), ...(opts.cookie ? { cookie: opts.cookie } : {}), ...opts.headers };
    const res = await env().app.inject({ method, url, headers, payload: payload as never, ...(opts.ip ? { remoteAddress: opts.ip } : {}) });
    const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const session = setCookie.find((c) => c.startsWith(`${local.SESSION_COOKIE}=`));
    let body: any = null;
    try {
      body = res.body ? res.json() : null;
    } catch {
      body = res.body;
    }
    return { status: res.statusCode, body, setCookie: session, cookie: session ? session.split(';')[0] : undefined, headers: res.headers };
  };
}

const PW = 'richtig-geheim-1';

describe.skipIf(!hasDb)('AUTH_MODE=local', () => {
  let env: TestEnv;
  const call = caller(() => env);
  let ipSeq = 1;
  /** every test logs in from its own address, so the failure counters do not leak between tests */
  const freshIp = () => `10.99.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

  beforeAll(async () => {
    env = await setupApp({ authMode: 'local', authInsecureDev: false });
  });
  afterAll(async () => {
    if (!env) return;
    await env.sql`DELETE FROM users WHERE id LIKE 'local:%'`;
    await env.sql`DELETE FROM local_users`;
    await env.close();
  });
  beforeEach(async () => {
    await env.sql`DELETE FROM users WHERE id LIKE 'local:%'`;
    await env.sql`DELETE FROM local_users`;
  });

  const setup = async (username = 'chef') => {
    const r = await call('POST', '/api/auth/setup', { username, password: PW }, { ip: freshIp() });
    expect(r.status).toBe(201);
    return { cookie: r.cookie!, user: r.body.user as { id: string; name: string; username: string; isAdmin: boolean } };
  };
  const addUser = async (adminCookie: string, username: string, isAdmin = false) => {
    const r = await call('POST', '/api/auth/users', { username, password: PW, isAdmin }, { cookie: adminCookie });
    expect(r.status).toBe(201);
    return r.body as local.LocalUser;
  };
  const login = (username: string, password = PW, ip = freshIp()) => call('POST', '/api/auth/login', { username, password }, { ip });

  it('reports the mode and that the first account is missing', async () => {
    const info = await call('GET', '/api/auth/info');
    expect(info.status).toBe(200);
    expect(info.body).toEqual({ mode: 'local', user: null, needsSetup: true, allowSignup: false, logoutUrl: null });
    expect((await call('GET', '/api/state')).status).toBe(401);
    // development tokens mean nothing here
    expect((await call('GET', '/api/state', undefined, { headers: { authorization: `Bearer ${fakeJwt({ sub: 'abc' })}` } })).status).toBe(401);
  });

  it('first-run setup creates the administrator, logs in and then closes for good', async () => {
    const r = await call('POST', '/api/auth/setup', { username: 'Chef', password: PW });
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ name: 'Chef', username: 'Chef', isAdmin: true });
    expect(r.body.user.id).toMatch(/^local:[0-9a-f-]{36}$/);
    expect(r.setCookie).toMatch(/; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/);

    const info = await call('GET', '/api/auth/info', undefined, { cookie: r.cookie });
    expect(info.body).toMatchObject({ mode: 'local', needsSetup: false, user: { id: r.body.user.id, username: 'Chef', isAdmin: true } });

    const again = await call('POST', '/api/auth/setup', { username: 'zweiter', password: PW });
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('setup_done');
    expect(again.setCookie).toBeUndefined();
    expect(await local.countUsers(env.sql)).toBe(1);
  });

  it('lets exactly one of several simultaneous setups win', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => call('POST', '/api/auth/setup', { username: `racer${i}`, password: PW })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(5);
    const users = await local.listUsers(env.sql);
    expect(users).toHaveLength(1);
    expect(users[0].isAdmin).toBe(true);
  });

  it('validates user name and password on setup', async () => {
    expect((await call('POST', '/api/auth/setup', { username: 'x', password: PW })).body.error).toBe('invalid_username');
    expect((await call('POST', '/api/auth/setup', { username: 'chef', password: 'kurz' })).body.error).toBe('weak_password');
    expect((await call('POST', '/api/auth/setup', { username: 'chef' })).status).toBe(400);
    expect(await local.countUsers(env.sql)).toBe(0);
  });

  it('stores a scrypt hash and only the SHA-256 of the session token', async () => {
    const { cookie } = await setup();
    const token = cookie.split('=')[1];
    const [u] = await env.sql`SELECT password_hash FROM local_users`;
    expect(u.password_hash).toMatch(/^scrypt\$/);
    expect(u.password_hash).not.toContain(PW);
    const sessions = await env.sql`SELECT token_hash FROM local_sessions`;
    expect(sessions).toHaveLength(1);
    expect(sessions[0].token_hash).toBe(local.hashToken(token));
    expect(sessions[0].token_hash).not.toBe(token);
  });

  it('logs in case-insensitively, uses the app, logs out', async () => {
    await setup('Chef');
    const wrong = await login('chef', 'falsch-falsch');
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe('invalid_credentials');
    expect(wrong.setCookie).toBeUndefined();
    const unknown = await login('niemand');
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);

    const ok = await login('cHEF');
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ username: 'Chef', isAdmin: true });

    const state = await call('GET', '/api/state', undefined, { cookie: ok.cookie });
    expect(state.status).toBe(200);
    // the greeting falls back to the user name until a name is set
    expect(state.body.user).toMatchObject({ id: ok.body.user.id, name: 'Chef' });
    expect((await call('PUT', '/api/settings', { name: 'Alex' }, { cookie: ok.cookie })).status).toBe(200);
    expect((await call('GET', '/api/state', undefined, { cookie: ok.cookie })).body.user.name).toBe('Alex');

    const out = await call('POST', '/api/auth/logout', undefined, { cookie: ok.cookie });
    expect(out.status).toBe(204);
    expect(out.setCookie).toContain('Max-Age=0');
    expect((await call('GET', '/api/state', undefined, { cookie: ok.cookie })).status).toBe(401);
    expect((await call('GET', '/api/auth/info', undefined, { cookie: ok.cookie })).body.user).toBeNull();
    // logging out twice or without a session is harmless
    expect((await call('POST', '/api/auth/logout')).status).toBe(204);
  });

  it('rejects forged, foreign and garbage cookies', async () => {
    await setup();
    for (const cookie of [`${local.SESSION_COOKIE}=`, `${local.SESSION_COOKIE}=abc`, `${local.SESSION_COOKIE}=${'x'.repeat(500)}`, `other=1`]) {
      expect((await call('GET', '/api/state', undefined, { cookie })).status).toBe(401);
    }
    // the stored hash is not a valid token
    const [s] = await env.sql`SELECT token_hash FROM local_sessions`;
    expect((await call('GET', '/api/state', undefined, { cookie: `${local.SESSION_COOKIE}=${s.token_hash}` })).status).toBe(401);
  });

  it('expires sessions and slides the expiry while they are used', async () => {
    const { cookie } = await setup();
    const expiry = async () => new Date((await env.sql`SELECT expires_at FROM local_sessions`)[0].expires_at).getTime();
    const first = await expiry();
    expect(first - Date.now()).toBeGreaterThan(29 * 86_400_000);

    // a fresh session is not written on every request
    const quick = await call('GET', '/api/state', undefined, { cookie });
    expect(quick.status).toBe(200);
    expect(quick.setCookie).toBeUndefined();
    expect(await expiry()).toBe(first);

    // used again after a while: pushed out by the full lifetime, cookie renewed
    await env.sql`UPDATE local_sessions SET last_seen_at = now() - interval '2 hours', expires_at = now() + interval '1 minute'`;
    const later = await call('GET', '/api/state', undefined, { cookie });
    expect(later.status).toBe(200);
    expect(later.setCookie).toContain(cookie);
    expect(later.setCookie).toContain('Max-Age=2592000');
    expect((await expiry()) - Date.now()).toBeGreaterThan(29 * 86_400_000);

    await env.sql`UPDATE local_sessions SET expires_at = now() - interval '1 second'`;
    expect((await call('GET', '/api/state', undefined, { cookie })).status).toBe(401);
    expect((await call('GET', '/api/auth/info', undefined, { cookie })).body.user).toBeNull();
    // the next login sweeps expired rows
    await login('chef');
    expect(await env.sql`SELECT 1 FROM local_sessions WHERE expires_at < now()`).toHaveLength(0);
  });

  it('marks the cookie Secure behind https or with COOKIE_SECURE', async () => {
    await setup();
    expect((await login('chef')).setCookie).not.toContain('Secure');
    const https = await call('POST', '/api/auth/login', { username: 'chef', password: PW }, { ip: freshIp(), headers: { 'x-forwarded-proto': 'https' } });
    expect(https.setCookie).toMatch(/; Secure$/);
    const forced = await setupApp({ authMode: 'local', authInsecureDev: false, localAuth: defaultLocalAuth({ cookieSecure: true }) });
    try {
      const r = await forced.app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'chef', password: PW } });
      expect(String(r.headers['set-cookie'])).toMatch(/; Secure$/);
    } finally {
      await forced.close();
    }
  });

  it('rate-limits failed logins per address and user name', async () => {
    await setup();
    const ip = freshIp();
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) expect((await login('chef', 'falsch-falsch', ip)).status).toBe(401);
    const blocked = await login('chef', PW, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe('rate_limited');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.setCookie).toBeUndefined();
    // the name is compared case-insensitively – no bypass by changing the spelling
    expect((await login(' CHEF ', PW, ip)).status).toBe(429);
    // another user name from the same address and the same name from another address still work
    expect((await login('jemand', 'falsch-falsch', ip)).status).toBe(401);
    expect((await login('chef', PW, freshIp())).status).toBe(200);
    // X-Forwarded-For does not change who is counted
    expect((await call('POST', '/api/auth/login', { username: 'chef', password: PW }, { ip, headers: { 'x-forwarded-for': '1.2.3.4' } })).status).toBe(429);
  });

  it('behind a trusted proxy (TRUSTED_PROXIES) the failures count per client, not per proxy', async () => {
    const PROXY = '10.98.0.1';
    const proxied = await setupApp({ authMode: 'local', authInsecureDev: false, localAuth: defaultLocalAuth({ trustedProxies: [PROXY] }) });
    try {
      const pcall = caller(() => proxied);
      expect((await pcall('POST', '/api/auth/setup', { username: 'chef', password: PW }, { ip: freshIp() })).status).toBe(201);
      const via = (client: string, password: string, ip = PROXY) => pcall('POST', '/api/auth/login', { username: 'chef', password }, { ip, headers: { 'x-forwarded-for': client } });
      for (let i = 0; i < LOGIN_MAX_FAILURES; i++) expect((await via('203.0.113.7', 'falsch-falsch')).status).toBe(401);
      expect((await via('203.0.113.7', PW)).status).toBe(429);
      // the administrator behind the same proxy is not locked out
      expect((await via('198.51.100.20', PW)).status).toBe(200);
      // a chain: the right-most address that is not a trusted proxy is the client
      expect((await via(`198.51.100.20, 203.0.113.7, ${PROXY}`, PW)).status).toBe(429);
      // from an untrusted peer the header is ignored: the peer itself counts
      const peer = freshIp();
      for (let i = 0; i < LOGIN_MAX_FAILURES; i++) expect((await via(`203.0.113.${i + 50}`, 'falsch-falsch', peer)).status).toBe(401);
      expect((await via('198.51.100.99', PW, peer)).status).toBe(429);
    } finally {
      await proxied.close();
    }
  });

  it('a successful login clears the failure counter', async () => {
    await setup();
    const ip = freshIp();
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) expect((await login('chef', 'falsch-falsch', ip)).status).toBe(401);
    expect((await login('chef', PW, ip)).status).toBe(200);
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) expect((await login('chef', 'falsch-falsch', ip)).status).toBe(401);
    expect((await login('chef', PW, ip)).status).toBe(200);
  });

  it('refuses state-changing requests that a foreign page could send (CSRF)', async () => {
    const { cookie } = await setup();
    // a cross-site form: no JSON content type, no custom header
    const form = { cookie, bare: true, headers: { 'content-type': 'text/plain' } };
    const forged = await call('POST', '/api/plan/regenerate', undefined, form);
    expect(forged.status).toBe(403);
    expect(forged.body.error).toBe('csrf');
    expect((await call('POST', '/api/auth/logout', undefined, { cookie, bare: true })).status).toBe(403);
    expect((await call('POST', '/api/auth/login', JSON.stringify({ username: 'chef', password: PW }), { bare: true, headers: { 'content-type': 'text/plain' } })).status).toBe(403);
    expect((await call('PUT', '/api/settings', 'name=Mallory', { cookie, bare: true, headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status).toBe(403);
    expect((await call('DELETE', '/api/teacher/messages', undefined, { cookie, bare: true })).status).toBe(403);
    // even JSON is refused when the browser says the request comes from another site, a sibling subdomain included
    expect((await call('PUT', '/api/settings', { name: 'Mallory' }, { cookie, bare: true, headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect((await call('PUT', '/api/settings', { name: 'Mallory' }, { cookie, bare: true, headers: { 'sec-fetch-site': 'same-site' } })).status).toBe(403);
    // the session survived all of that and nothing was changed
    expect((await call('GET', '/api/state', undefined, { cookie, bare: true })).body.settings.name).toBe('');

    // what the app sends: JSON bodies, and the marker header on requests without a body
    expect((await call('PUT', '/api/settings', { name: 'Alex' }, { cookie, bare: true, headers: { 'sec-fetch-site': 'same-origin' } })).status).toBe(200);
    expect((await call('POST', '/api/plan/regenerate', undefined, { cookie, bare: true, headers: { 'x-requested-with': 'tastentier' } })).status).toBe(200);
  });

  it('signup is closed by default', async () => {
    await setup();
    const r = await call('POST', '/api/auth/signup', { username: 'neu', password: PW });
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('signup_disabled');
    expect(await local.countUsers(env.sql)).toBe(1);
  });

  it('users change their own password; other sessions end', async () => {
    const { cookie } = await setup();
    const other = await login('chef');
    expect((await call('PUT', '/api/auth/password', { currentPassword: 'falsch-falsch', newPassword: 'neues-passwort-2' }, { cookie })).status).toBe(403);
    expect((await call('PUT', '/api/auth/password', { currentPassword: PW, newPassword: 'kurz' }, { cookie })).body.error).toBe('weak_password');
    expect((await call('PUT', '/api/auth/password', { currentPassword: PW, newPassword: 'neues-passwort-2' })).status).toBe(401);
    expect((await call('PUT', '/api/auth/password', { currentPassword: PW, newPassword: 'neues-passwort-2' }, { cookie })).status).toBe(204);
    expect((await call('GET', '/api/state', undefined, { cookie })).status).toBe(200);
    expect((await call('GET', '/api/state', undefined, { cookie: other.cookie })).status).toBe(401);
    expect((await login('chef', PW)).status).toBe(401);
    expect((await login('chef', 'neues-passwort-2')).status).toBe(200);
  });

  it('administrators list, add, promote, reset and remove users', async () => {
    const chef = await setup();
    const anna = await addUser(chef.cookie, 'anna');
    expect(anna).toMatchObject({ username: 'anna', isAdmin: false });
    expect((await call('POST', '/api/auth/users', { username: 'ANNA', password: PW }, { cookie: chef.cookie })).body.error).toBe('username_taken');
    expect((await call('POST', '/api/auth/users', { username: 'b', password: PW }, { cookie: chef.cookie })).body.error).toBe('invalid_username');

    const list = await call('GET', '/api/auth/users', undefined, { cookie: chef.cookie });
    expect(list.body.users.map((u: local.LocalUser) => [u.username, u.isAdmin])).toEqual([['anna', false], ['chef', true]]);
    expect(JSON.stringify(list.body)).not.toContain('scrypt');

    // anna practises: her own data under her own id
    const annaLogin = await login('anna');
    const annaState = await call('GET', '/api/state', undefined, { cookie: annaLogin.cookie });
    expect(annaState.body.user).toMatchObject({ id: `local:${anna.id}`, name: 'anna' });
    expect(annaState.body.user.id).not.toBe(chef.user.id);

    // an ordinary user may not manage accounts
    for (const [m, url, body] of [['GET', '/api/auth/users'], ['POST', '/api/auth/users', { username: 'eve', password: PW, isAdmin: true }], ['PUT', `/api/auth/users/${anna.id}`, { isAdmin: true }],
      ['PUT', `/api/auth/users/${chef.user.id.slice(6)}/password`, { password: 'uebernommen-1' }], ['DELETE', `/api/auth/users/${chef.user.id.slice(6)}`]] as [Method, string, unknown?][]) {
      const r = await call(m, url, body, { cookie: annaLogin.cookie });
      expect([m, url, r.status]).toEqual([m, url, 403]);
    }
    expect((await call('GET', '/api/auth/users')).status).toBe(401);

    // reset by the administrator: anna is logged out everywhere and uses the new password
    expect((await call('PUT', `/api/auth/users/${anna.id}/password`, { password: 'zurueckgesetzt-3' }, { cookie: chef.cookie })).status).toBe(204);
    expect((await call('GET', '/api/state', undefined, { cookie: annaLogin.cookie })).status).toBe(401);
    expect((await login('anna', PW)).status).toBe(401);
    const annaAgain = await login('anna', 'zurueckgesetzt-3');
    expect(annaAgain.status).toBe(200);
    expect((await call('GET', '/api/state', undefined, { cookie: chef.cookie })).status).toBe(200);

    // the only administrator can neither be demoted nor delete itself
    expect((await call('PUT', `/api/auth/users/${chef.user.id.slice(6)}`, { isAdmin: false }, { cookie: chef.cookie })).body.error).toBe('last_admin');
    expect((await call('DELETE', `/api/auth/users/${chef.user.id.slice(6)}`, undefined, { cookie: chef.cookie })).body.error).toBe('self_delete');
    expect((await call('PUT', `/api/auth/users/${anna.id}`, { isAdmin: true }, { cookie: chef.cookie })).body).toMatchObject({ username: 'anna', isAdmin: true });
    expect((await call('GET', '/api/auth/users', undefined, { cookie: annaAgain.cookie })).status).toBe(200);
    expect((await call('PUT', `/api/auth/users/${anna.id}`, { isAdmin: false }, { cookie: chef.cookie })).status).toBe(200);

    // removing the account removes sessions and practice data
    expect((await call('DELETE', `/api/auth/users/${anna.id}`, undefined, { cookie: chef.cookie })).status).toBe(204);
    expect((await call('GET', '/api/state', undefined, { cookie: annaAgain.cookie })).status).toBe(401);
    expect(await env.sql`SELECT 1 FROM users WHERE id = ${`local:${anna.id}`}`).toHaveLength(0);
    expect(await env.sql`SELECT 1 FROM users WHERE id = ${chef.user.id}`).toHaveLength(1);
    expect((await call('DELETE', `/api/auth/users/${anna.id}`, undefined, { cookie: chef.cookie })).status).toBe(404);
    expect((await call('DELETE', '/api/auth/users/not-a-uuid', undefined, { cookie: chef.cookie })).status).toBe(400);
  });

  describe('with ALLOW_SIGNUP and LOCAL_ADMIN_USER', () => {
    let open: TestEnv;
    const callOpen = caller(() => open);
    afterEach(async () => {
      await open?.close();
    });

    it('bootstraps the administrator from the environment once', async () => {
      const config = { authMode: 'local' as const, authInsecureDev: false, localAuth: defaultLocalAuth({ allowSignup: true, adminUser: 'boss', adminPassword: 'boss-passwort-9' }) };
      open = await setupApp(config);
      const info = await callOpen('GET', '/api/auth/info');
      expect(info.body).toMatchObject({ needsSetup: false, allowSignup: true });
      expect((await callOpen('POST', '/api/auth/setup', { username: 'frech', password: PW })).status).toBe(409);
      const boss = await callOpen('POST', '/api/auth/login', { username: 'boss', password: 'boss-passwort-9' });
      expect(boss.body.user).toMatchObject({ username: 'boss', isAdmin: true });

      // a restart with another password in the environment does not touch the existing account
      await open.close();
      open = await setupApp({ ...config, localAuth: defaultLocalAuth({ allowSignup: true, adminUser: 'boss', adminPassword: 'anderes-passwort-9' }) });
      expect(await local.countUsers(open.sql)).toBe(1);
      expect((await callOpen('POST', '/api/auth/login', { username: 'boss', password: 'boss-passwort-9' })).status).toBe(200);
    });

    it('refuses to start with an unusable bootstrap password', async () => {
      await expect(setupApp({ authMode: 'local', authInsecureDev: false, localAuth: defaultLocalAuth({ adminUser: 'boss', adminPassword: 'kurz' }) })).rejects.toThrow(/at least 8 characters/);
      expect(await local.countUsers(env.sql)).toBe(0);
    });

    it('lets people register themselves – never as administrator, never before the setup', async () => {
      open = await setupApp({ authMode: 'local', authInsecureDev: false, localAuth: defaultLocalAuth({ allowSignup: true }) });
      const early = await callOpen('POST', '/api/auth/signup', { username: 'erster', password: PW });
      expect(early.status).toBe(409);
      expect(early.body.error).toBe('setup_required');
      expect((await callOpen('POST', '/api/auth/setup', { username: 'chef', password: PW })).status).toBe(201);

      const r = await callOpen('POST', '/api/auth/signup', { username: 'neu', password: PW, isAdmin: true });
      expect(r.status).toBe(201);
      expect(r.body.user).toMatchObject({ username: 'neu', isAdmin: false });
      expect((await callOpen('GET', '/api/state', undefined, { cookie: r.cookie })).status).toBe(200);
      expect((await callOpen('GET', '/api/auth/users', undefined, { cookie: r.cookie })).status).toBe(403);
      expect((await callOpen('POST', '/api/auth/signup', { username: 'NEU', password: PW })).body.error).toBe('username_taken');
      expect((await callOpen('POST', '/api/auth/signup', { username: 'neu2', password: 'kurz' })).body.error).toBe('weak_password');
    });
  });

  describe('command line', () => {
    const run = async (argv: string[], passwords: string[] = [], interactive = false, lang: 'de' | 'en' = 'de') => {
      const out: string[] = [];
      const err: string[] = [];
      const queue = [...passwords];
      const io: CliIo = { out: (l) => out.push(l), err: (l) => err.push(l), readPassword: async () => queue.shift() ?? '', interactive, lang };
      const code = await runUserCli(argv, env.sql, io);
      return { code, out: out.join('\n'), err: err.join('\n') };
    };

    it('adds, lists, resets and deletes users', async () => {
      expect((await run(['user', 'list'])).out).toContain('Noch keine Konten');
      // the first account is an administrator even without --admin
      const first = await run(['user', 'add', 'chef'], [PW]);
      expect(first).toMatchObject({ code: 0 });
      expect(first.out).toContain('Verwaltungskonto');
      expect((await call('GET', '/api/auth/info')).body.needsSetup).toBe(false);
      expect((await run(['user', 'add', 'anna'], [PW, PW], true)).code).toBe(0);
      const gen = await run(['user', 'add', 'gast', '--generate']);
      const generated = /Passwort: (\S+)/.exec(gen.out)![1];
      expect((await login('gast', generated)).status).toBe(200);

      const list = await run(['user', 'list']);
      expect(list.out.split('\n').map((l) => l.split('\t').slice(0, 2))).toEqual([['anna', 'user'], ['chef', 'admin'], ['gast', 'user']]);

      const session = await login('anna');
      expect(session.status).toBe(200);
      expect((await run(['user', 'passwd', 'ANNA'], ['ganz-neu-4'])).code).toBe(0);
      expect((await call('GET', '/api/state', undefined, { cookie: session.cookie })).status).toBe(401);
      expect((await login('anna', 'ganz-neu-4')).status).toBe(200);

      expect((await run(['user', 'delete', 'anna'])).out).toContain('gelöscht');
      expect((await login('anna', 'ganz-neu-4')).status).toBe(401);
      expect(await env.sql`SELECT 1 FROM users WHERE id LIKE 'local:%' AND display_name = 'anna'`).toHaveLength(0);
    });

    it('reports mistakes with an exit code instead of a stack trace', async () => {
      await run(['user', 'add', 'chef'], [PW]);
      expect(await run(['user', 'add', 'Chef'], [PW])).toMatchObject({ code: 1, err: expect.stringContaining('gibt es schon') });
      expect(await run(['user', 'add', 'x y'], [PW])).toMatchObject({ code: 1, err: expect.stringContaining('Benutzername') });
      expect(await run(['user', 'add', 'kurz'], ['1234'])).toMatchObject({ code: 1, err: expect.stringContaining('mindestens 8') });
      expect(await run(['user', 'add', 'tippfehler'], [PW, 'anders-getippt'], true)).toMatchObject({ code: 1, err: expect.stringContaining('stimmen nicht überein') });
      expect(await run(['user', 'passwd', 'niemand'], [PW])).toMatchObject({ code: 1, err: expect.stringContaining('Kein Konto') });
      expect(await run(['user', 'delete', 'niemand'])).toMatchObject({ code: 1 });
      expect(await run(['user', 'delete', 'chef'])).toMatchObject({ code: 1, err: expect.stringContaining('einzige Verwaltungskonto') });
      expect((await run(['user', 'frobnicate'])).code).toBe(2);
      expect((await run(['user', 'add', 'x1', '--root'])).code).toBe(2);
      expect((await run([])).code).toBe(2);
      expect((await run(['--help'])).code).toBe(0);
      expect(await local.countUsers(env.sql)).toBe(1);
    });

    it('speaks English as well: output, usage and errors follow the language of the shell', async () => {
      expect((await run(['user', 'list'], [], false, 'en')).out).toBe('No accounts yet.');
      const first = await run(['user', 'add', 'boss'], [PW], false, 'en');
      expect(first).toMatchObject({ code: 0, out: 'Account “boss” created (administrator).' });
      expect((await run(['user', 'add', 'guest', '--generate'], [], false, 'en')).out).toMatch(/Account “guest” created\.\nPassword: \S+/);
      expect(await run(['user', 'add', 'Boss'], [PW], false, 'en')).toMatchObject({ code: 1, err: 'Error: This user name already exists.' });
      expect(await run(['user', 'add', 'short'], ['1234'], false, 'en')).toMatchObject({ code: 1, err: 'Error: The password needs at least 8 characters.' });
      expect(await run(['user', 'add', 'typo'], [PW, 'typed-differently'], true, 'en')).toMatchObject({ code: 1, err: 'Error: The passwords do not match.' });
      expect(await run(['user', 'passwd', 'nobody'], [PW], false, 'en')).toMatchObject({ code: 1, err: 'Error: No account “nobody”.' });
      const usage = await run(['--help'], [], false, 'en');
      expect(usage.out).toMatch(/user management/);
      expect((await run(['--help'])).out).toMatch(/Benutzerverwaltung/);
      const bad = await run(['user', 'frobnicate'], [], false, 'en');
      expect(bad).toMatchObject({ code: 2, err: expect.stringContaining('Unknown command: user frobnicate') });
      expect((await run(['user', 'delete', 'guest'], [], false, 'en')).out).toBe('Account “guest” deleted together with its practice data.');
    });
  });
});

describe.skipIf(!hasDb)('AUTH_MODE=forward', () => {
  let env: TestEnv;
  const call = caller(() => env);
  const PROXY = '10.42.0.7';
  const alex = { 'x-authentik-username': 'alex', 'x-authentik-name': 'Alex F', 'x-authentik-email': 'alex@example.org' };

  beforeAll(async () => {
    env = await setupApp({
      authMode: 'forward', authInsecureDev: false, devUser: 'dev',
      forwardAuth: defaultForwardAuth({ trustedProxies: ['10.42.0.0/16', 'fd00::/8'], logoutUrl: 'https://id.example/outpost.goauthentik.io/sign_out' }),
    });
  });
  afterAll(async () => {
    if (!env) return;
    await env.sql`DELETE FROM users WHERE id LIKE 'fwd:%'`;
    await env.close();
  });

  it('trusts the headers of the proxy: user id fwd:<username>', async () => {
    const r = await call('GET', '/api/state', undefined, { ip: PROXY, headers: alex });
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ id: 'fwd:alex', name: 'Alex F' });
    expect((await call('GET', '/api/state', undefined, { ip: `::ffff:${PROXY}`, headers: alex })).status).toBe(200);
    expect((await call('GET', '/api/state', undefined, { ip: 'fd00::7', headers: alex })).status).toBe(200);
    const info = await call('GET', '/api/auth/info', undefined, { ip: PROXY, headers: alex });
    expect(info.body).toEqual({ mode: 'forward', user: { id: 'fwd:alex', name: 'Alex F', username: null, isAdmin: false }, needsSetup: false, allowSignup: false, logoutUrl: 'https://id.example/outpost.goauthentik.io/sign_out' });
  });

  it('ignores the same headers from any other peer', async () => {
    // inject's default peer is 127.0.0.1 – not in the list
    expect((await call('GET', '/api/state', undefined, { headers: alex })).status).toBe(401);
    for (const ip of ['10.43.0.7', '192.168.1.10', '::1', 'fe80::1']) expect((await call('GET', '/api/state', undefined, { ip, headers: alex })).status).toBe(401);
    // a spoofed forwarding header does not make the peer trusted
    expect((await call('GET', '/api/state', undefined, { ip: '192.168.1.10', headers: { ...alex, 'x-forwarded-for': PROXY, 'x-real-ip': PROXY } })).status).toBe(401);
    expect((await call('GET', '/api/auth/info', undefined, { ip: '192.168.1.10', headers: alex })).body).toMatchObject({ mode: 'forward', user: null });
  });

  it('needs the user header even from the proxy; DEV_USER and tokens do not count', async () => {
    expect((await call('GET', '/api/state', undefined, { ip: PROXY })).status).toBe(401);
    expect((await call('GET', '/api/state', undefined, { ip: PROXY, headers: { 'x-authentik-name': 'Alex F' } })).status).toBe(401);
    expect((await call('GET', '/api/state', undefined, { ip: PROXY, headers: { authorization: `Bearer ${fakeJwt({ sub: 'abc' })}` } })).status).toBe(401);
    expect((await call('GET', '/api/state', undefined, { ip: PROXY, headers: { 'x-authentik-username': 'admin, alex' } })).status).toBe(401);
  });

  it('has no local-account endpoints and refuses cross-site state changes', async () => {
    expect((await call('POST', '/api/auth/login', { username: 'alex', password: 'x' }, { ip: PROXY, headers: alex })).status).toBe(404);
    expect((await call('POST', '/api/auth/setup', { username: 'alex', password: 'x' }, { ip: PROXY })).status).toBe(401);
    expect((await call('POST', '/api/plan/regenerate', undefined, { ip: PROXY, headers: alex, bare: true })).status).toBe(403);
    expect((await call('POST', '/api/plan/regenerate', undefined, { ip: PROXY, headers: alex })).status).toBe(200);
  });

  it('honours custom header names', async () => {
    const other = await setupApp({ authMode: 'forward', authInsecureDev: false, forwardAuth: defaultForwardAuth({ userHeader: 'remote-user', nameHeader: 'remote-name', trustedProxies: ['127.0.0.1'] }) });
    try {
      const ok = await other.app.inject({ method: 'GET', url: '/api/state', headers: { 'Remote-User': 'anna', 'Remote-Name': 'Anna' } });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().user).toMatchObject({ id: 'fwd:anna', name: 'Anna' });
      expect((await other.app.inject({ method: 'GET', url: '/api/state', headers: alex })).statusCode).toBe(401);
    } finally {
      await other.close();
    }
  });
});

describe.skipIf(!hasDb)('AUTH_MODE=oidc and dev through the API', () => {
  let server: http.Server;
  let issuer: string;
  let sign: (sub: string) => Promise<string>;

  beforeAll(async () => {
    const keys = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
    server = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/o/.well-known/openid-configuration') return res.end(JSON.stringify({ issuer, jwks_uri: `${issuer}jwks/` }));
      if (req.url === '/o/jwks/') return res.end(JSON.stringify({ keys: [jwk] }));
      res.statusCode = 404;
      res.end('{}');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}/o/`;
    sign = (sub) => new SignJWT({ sub, preferred_username: 'alex' }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuedAt().setIssuer(issuer).setAudience('gateway-oidc').setExpirationTime('5m').sign(keys.privateKey);
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('oidc: the user id stays the sub of the verified token; nothing else logs in', async () => {
    const env = await setupApp({ authMode: 'oidc', oidcIssuer: issuer, authInsecureDev: true, devUser: 'dev' });
    try {
      const sub = `oidc-sub-${Date.now()}`;
      const headers = { authorization: `Bearer ${await sign(sub)}` };
      const state = await env.app.inject({ method: 'GET', url: '/api/state', headers });
      expect(state.statusCode).toBe(200);
      expect(state.json().user).toMatchObject({ id: sub, name: 'alex' });
      // CSRF: the gateway's session cookie travels with every request of the browser, so a request without a body
      // needs the app's marker header (a foreign form cannot set it) …
      const forged = await env.app.inject({ method: 'POST', url: '/api/plan/regenerate', headers: { ...headers, 'content-type': 'text/plain' } });
      expect(forged.statusCode).toBe(403);
      expect(forged.json().error).toBe('csrf');
      expect((await env.app.inject({ method: 'POST', url: '/api/pieces/u2-treppauf/step-back', headers })).statusCode).toBe(403);
      expect((await env.app.inject({ method: 'PUT', url: '/api/settings', headers: { ...headers, 'sec-fetch-site': 'same-site' }, payload: { name: 'Mallory' } })).statusCode).toBe(403);
      // … which the web client sends with every request; JSON bodies pass as well, and reads (state, the SSE stream
      // of a run, attachments) need nothing
      const app = { ...headers, 'x-requested-with': 'tastentier' };
      expect((await env.app.inject({ method: 'POST', url: '/api/plan/regenerate', headers: app })).statusCode).toBe(200);
      expect((await env.app.inject({ method: 'PUT', url: '/api/settings', headers: { ...headers, 'sec-fetch-site': 'same-origin' }, payload: { name: 'Alex' } })).statusCode).toBe(200);
      expect((await env.app.inject({ method: 'GET', url: '/api/teacher/runs/00000000-0000-0000-0000-000000000000/events?after=0', headers })).statusCode).not.toBe(403);
      expect((await env.app.inject({ method: 'GET', url: '/api/teacher/attachments/00000000-0000-0000-0000-000000000000', headers })).statusCode).not.toBe(403);
      // an image upload is a raw body: it carries the marker header (XHR in the client) or is refused
      const png = Buffer.from('89504e470d0a1a0a', 'hex');
      expect((await env.app.inject({ method: 'POST', url: '/api/teacher/attachments?name=a.png', headers: { ...headers, 'content-type': 'image/png' }, payload: png })).statusCode).toBe(403);
      expect((await env.app.inject({ method: 'POST', url: '/api/teacher/attachments?name=a.png', headers: { ...app, 'content-type': 'image/png' }, payload: png })).statusCode).not.toBe(403);
      const info = await env.app.inject({ method: 'GET', url: '/api/auth/info', headers });
      expect(info.json()).toEqual({ mode: 'oidc', user: { id: sub, name: 'alex', username: null, isAdmin: false }, needsSetup: false, allowSignup: false, logoutUrl: null });
      expect((await env.app.inject({ method: 'GET', url: '/api/auth/info' })).json()).toMatchObject({ mode: 'oidc', user: null });

      expect((await env.app.inject({ method: 'GET', url: '/api/state' })).statusCode).toBe(401);
      expect((await env.app.inject({ method: 'GET', url: '/api/state', headers: { authorization: `Bearer ${fakeJwt({ sub })}` } })).statusCode).toBe(401);
      expect((await env.app.inject({ method: 'GET', url: '/api/state', headers: { 'x-authentik-username': 'alex' } })).statusCode).toBe(401);
      expect((await env.app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'a', password: 'b' } })).statusCode).toBe(401);
      await env.sql`DELETE FROM users WHERE id = ${sub}`;
    } finally {
      await env.close();
    }
  });

  it('dev: DEV_USER without login, reported as such', async () => {
    const env = await setupApp({ authMode: 'dev', authInsecureDev: false, devUser: 'dev-auth-test' });
    try {
      expect((await env.app.inject({ method: 'GET', url: '/api/state' })).json().user).toMatchObject({ id: 'dev-auth-test' });
      expect((await env.app.inject({ method: 'GET', url: '/api/auth/info' })).json()).toMatchObject({ mode: 'dev', user: { id: 'dev-auth-test' }, needsSetup: false });
      await env.sql`DELETE FROM users WHERE id = 'dev-auth-test'`;
    } finally {
      await env.close();
    }
  });
});
