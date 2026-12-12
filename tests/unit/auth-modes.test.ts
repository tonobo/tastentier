import { describe, expect, it } from 'vitest';
import { forwardUser } from '../../src/server/auth';
import { clientAddress, ipInCidr, ipMatcher, parseCidr, parseIp } from '../../src/server/cidr';
import { authModeFromEnv, loadConfig } from '../../src/server/config';
import { checkPassword, checkUsername, clearedCookie, hashPassword, hashToken, RateLimiter, readCookie, SESSION_COOKIE, sessionCookie, verifyPassword } from '../../src/server/localAuth';
import type { HttpError } from '../../src/server/errors';
import { generatePassword } from '../../src/server/userCli';

describe('AUTH_MODE', () => {
  const db = { DATABASE_URL: 'postgres://x' };

  it('defaults backwards compatibly: oidc with an issuer, dev with DEV_USER, otherwise local', () => {
    expect(authModeFromEnv({})).toBe('local');
    expect(authModeFromEnv({ OIDC_ISSUER: 'https://id.example/' })).toBe('oidc');
    expect(authModeFromEnv({ OIDC_ISSUER: 'https://id.example/', DEV_USER: 'dev' })).toBe('oidc');
    expect(authModeFromEnv({ DEV_USER: 'dev' })).toBe('dev');
    // the test harness: unsigned tokens without an issuer have always meant development auth
    expect(authModeFromEnv({ AUTH_INSECURE_DEV: '1' })).toBe('dev');
    expect(authModeFromEnv({ AUTH_INSECURE_DEV: '0' })).toBe('local');
  });

  it('an explicit AUTH_MODE wins and unknown values are refused', () => {
    expect(authModeFromEnv({ AUTH_MODE: 'local', OIDC_ISSUER: 'https://id.example/', DEV_USER: 'dev' })).toBe('local');
    expect(authModeFromEnv({ AUTH_MODE: ' Forward ' })).toBe('forward');
    expect(authModeFromEnv({ AUTH_MODE: 'dev' })).toBe('dev');
    expect(() => authModeFromEnv({ AUTH_MODE: 'none' })).toThrow(/AUTH_MODE/);
    expect(() => authModeFromEnv({ AUTH_MODE: 'open' })).toThrow(/AUTH_MODE/);
  });

  it('keeps the production OIDC configuration unchanged', () => {
    const c = loadConfig({ ...db, OIDC_ISSUER: 'https://id.example/application/o/gateway-oidc/' });
    expect(c).toMatchObject({ authMode: 'oidc', oidcIssuer: 'https://id.example/application/o/gateway-oidc/', oidcAudience: 'gateway-oidc', devUser: null, authInsecureDev: false });
    expect(() => loadConfig({ ...db, AUTH_MODE: 'oidc' })).toThrow(/OIDC_ISSUER/);
  });

  it('forward mode refuses to start without valid trusted proxies', () => {
    expect(() => loadConfig({ ...db, AUTH_MODE: 'forward' })).toThrow(/FORWARD_AUTH_TRUSTED_PROXIES/);
    expect(() => loadConfig({ ...db, AUTH_MODE: 'forward', FORWARD_AUTH_TRUSTED_PROXIES: ' , ' })).toThrow(/FORWARD_AUTH_TRUSTED_PROXIES/);
    expect(() => loadConfig({ ...db, AUTH_MODE: 'forward', FORWARD_AUTH_TRUSTED_PROXIES: '10.0.0.0/8, proxy.local' })).toThrow(/proxy\.local/);
    expect(() => loadConfig({ ...db, AUTH_MODE: 'forward', FORWARD_AUTH_TRUSTED_PROXIES: '10.0.0.0/33' })).toThrow(/10\.0\.0\.0\/33/);
    const c = loadConfig({ ...db, AUTH_MODE: 'forward', FORWARD_AUTH_TRUSTED_PROXIES: '10.0.0.0/8, fd00::/8 ,127.0.0.1' });
    expect(c.forwardAuth).toEqual({
      userHeader: 'x-authentik-username', nameHeader: 'x-authentik-name', emailHeader: 'x-authentik-email',
      trustedProxies: ['10.0.0.0/8', 'fd00::/8', '127.0.0.1'], logoutUrl: null,
    });
  });

  it('reads header names, logout URL and the local-account options', () => {
    const c = loadConfig({
      ...db, AUTH_MODE: 'forward', FORWARD_AUTH_TRUSTED_PROXIES: '172.16.0.0/12', FORWARD_AUTH_USER_HEADER: 'Remote-User', FORWARD_AUTH_NAME_HEADER: 'Remote-Name',
      FORWARD_AUTH_EMAIL_HEADER: 'Remote-Email', FORWARD_AUTH_LOGOUT_URL: 'https://id.example/outpost.goauthentik.io/sign_out',
    });
    expect(c.forwardAuth).toMatchObject({ userHeader: 'remote-user', nameHeader: 'remote-name', emailHeader: 'remote-email', logoutUrl: 'https://id.example/outpost.goauthentik.io/sign_out' });

    const d = loadConfig(db);
    expect(d.authMode).toBe('local');
    expect(d.localAuth).toEqual({ allowSignup: false, adminUser: null, adminPassword: null, cookieSecure: null, sessionTtlMs: 30 * 86_400_000, trustedProxies: [] });
    const l = loadConfig({ ...db, ALLOW_SIGNUP: '1', LOCAL_ADMIN_USER: ' chef ', LOCAL_ADMIN_PASSWORD: ' geheim geheim ', COOKIE_SECURE: 'true', SESSION_TTL_DAYS: '7' });
    expect(l.localAuth).toEqual({ allowSignup: true, adminUser: 'chef', adminPassword: ' geheim geheim ', cookieSecure: true, sessionTtlMs: 7 * 86_400_000, trustedProxies: [] });
    expect(loadConfig({ ...db, COOKIE_SECURE: '0', ALLOW_SIGNUP: 'no' }).localAuth).toMatchObject({ cookieSecure: false, allowSignup: false });
  });
});

describe('CIDR matching', () => {
  it('parses addresses, also IPv4-mapped IPv6 and zone ids', () => {
    expect(parseIp('10.1.2.3')).toEqual({ family: 4, value: 0x0a010203n });
    expect(parseIp('::ffff:10.1.2.3')).toEqual({ family: 4, value: 0x0a010203n });
    expect(parseIp('::FFFF:0a01:0203')).toEqual({ family: 4, value: 0x0a010203n });
    expect(parseIp('::1')).toEqual({ family: 6, value: 1n });
    expect(parseIp('[fe80::1%eth0]')).toEqual({ family: 6, value: 0xfe80n << 112n | 1n });
    for (const bad of ['', undefined, null, 'localhost', '10.0.0', '10.0.0.256', '1::2::3', 'gggg::1']) expect(parseIp(bad)).toBeNull();
  });

  it('matches IPv4 networks', () => {
    const net = parseCidr('172.16.0.0/12')!;
    expect(ipInCidr('172.16.0.1', net)).toBe(true);
    expect(ipInCidr('172.31.255.255', net)).toBe(true);
    expect(ipInCidr('::ffff:172.20.0.5', net)).toBe(true);
    expect(ipInCidr('172.32.0.1', net)).toBe(false);
    expect(ipInCidr('172.15.255.255', net)).toBe(false);
    expect(ipInCidr('::1', net)).toBe(false);
    expect(ipInCidr(undefined, net)).toBe(false);
    // host bits in the configured network are ignored, a bare address is a /32
    expect(ipInCidr('10.200.3.4', parseCidr('10.9.9.9/8')!)).toBe(true);
    expect(ipInCidr('192.168.1.5', parseCidr('192.168.1.5')!)).toBe(true);
    expect(ipInCidr('192.168.1.6', parseCidr('192.168.1.5')!)).toBe(false);
    expect(ipInCidr('8.8.8.8', parseCidr('0.0.0.0/0')!)).toBe(true);
    expect(ipInCidr('::1', parseCidr('0.0.0.0/0')!)).toBe(false);
  });

  it('matches IPv6 networks', () => {
    const ula = parseCidr('fd00::/8')!;
    expect(ipInCidr('fd12:3456::1', ula)).toBe(true);
    expect(ipInCidr('fe80::1', ula)).toBe(false);
    expect(ipInCidr('10.0.0.1', ula)).toBe(false);
    expect(ipInCidr('::1', parseCidr('::1')!)).toBe(true);
    expect(ipInCidr('::2', parseCidr('::1/128')!)).toBe(false);
    expect(ipInCidr('2001:db8::1', parseCidr('::/0')!)).toBe(true);
    expect(ipInCidr('10.1.1.1', parseCidr('::ffff:10.0.0.0/104')!)).toBe(true);
    expect(ipInCidr('11.1.1.1', parseCidr('::ffff:10.0.0.0/104')!)).toBe(false);
  });

  it('rejects malformed entries', () => {
    for (const bad of ['', 'proxy', '10.0.0.0/33', 'fd00::/129', '10.0.0.0/', '10.0.0.0/8/8', '10.0.0.0/-1', '::ffff:10.0.0.0/8']) expect(parseCidr(bad)).toBeNull();
    expect(() => ipMatcher(['10.0.0.0/8', 'nope'])).toThrow(/nope/);
  });

  it('builds a matcher over several entries', () => {
    const trusted = ipMatcher(['127.0.0.1', '10.42.0.0/16', '::1']);
    expect(trusted('127.0.0.1')).toBe(true);
    expect(trusted('::ffff:127.0.0.1')).toBe(true);
    expect(trusted('::1')).toBe(true);
    expect(trusted('10.42.7.9')).toBe(true);
    expect(trusted('10.43.0.1')).toBe(false);
    expect(trusted(undefined)).toBe(false);
    expect(ipMatcher([])('127.0.0.1')).toBe(false);
  });
});

describe('client address behind trusted proxies', () => {
  const trusted = ipMatcher(['10.0.0.1', '10.0.1.0/24']);
  it('believes X-Forwarded-For only from a trusted peer, read from the right', () => {
    expect(clientAddress('192.0.2.9', '203.0.113.1', trusted)).toBe('192.0.2.9');
    expect(clientAddress('10.0.0.1', undefined, trusted)).toBe('10.0.0.1');
    expect(clientAddress('10.0.0.1', '203.0.113.1', trusted)).toBe('203.0.113.1');
    // the client's own (forged) entries sit left of what the proxies appended
    expect(clientAddress('10.0.0.1', '1.1.1.1, 203.0.113.1, 10.0.1.7', trusted)).toBe('203.0.113.1');
    expect(clientAddress('::ffff:10.0.0.1', ['1.1.1.1', '203.0.113.1'], trusted)).toBe('203.0.113.1');
    // garbage stops the walk at the last address that can be vouched for
    expect(clientAddress('10.0.0.1', '203.0.113.1, nonsense', trusted)).toBe('10.0.0.1');
    // only proxies in the chain: the left-most of them
    expect(clientAddress('10.0.0.1', '10.0.1.5', trusted)).toBe('10.0.1.5');
    expect(clientAddress(undefined, '203.0.113.1', trusted)).toBeUndefined();
  });

  it('TRUSTED_PROXIES is validated at start', () => {
    const base = { DATABASE_URL: 'postgres://x', AUTH_MODE: 'local' };
    expect(loadConfig({ ...base, TRUSTED_PROXIES: '10.0.0.1, fd00::/8' }).localAuth.trustedProxies).toEqual(['10.0.0.1', 'fd00::/8']);
    expect(loadConfig(base).localAuth.trustedProxies).toEqual([]);
    expect(() => loadConfig({ ...base, TRUSTED_PROXIES: 'proxy.local' })).toThrow(/TRUSTED_PROXIES/);
  });
});

describe('forward-auth headers', () => {
  const cfg = { userHeader: 'x-authentik-username', nameHeader: 'x-authentik-name', emailHeader: 'x-authentik-email' };

  it('builds the user from the proxy headers', () => {
    expect(forwardUser({ 'x-authentik-username': 'alex', 'x-authentik-name': 'Alex F', 'x-authentik-email': 'alex@example.org' }, cfg)).toEqual({ id: 'fwd:alex', name: 'Alex F' });
    expect(forwardUser({ 'x-authentik-username': ' alex ' }, cfg)).toEqual({ id: 'fwd:alex', name: 'alex' });
    expect(forwardUser({ 'x-authentik-username': 'alex@example.org', 'x-authentik-name': '' }, cfg)).toEqual({ id: 'fwd:alex@example.org', name: 'alex@example.org' });
  });

  it('uses configured header names case-insensitively', () => {
    const remote = { userHeader: 'Remote-User', nameHeader: 'Remote-Name', emailHeader: 'Remote-Email' };
    expect(forwardUser({ 'remote-user': 'anna', 'remote-name': 'Anna' }, remote)).toEqual({ id: 'fwd:anna', name: 'Anna' });
    expect(forwardUser({ 'x-authentik-username': 'anna' }, remote)).toBeNull();
  });

  it('decodes UTF-8 names that Node delivers as latin1', () => {
    const wire = Buffer.from('Jörg Müller', 'utf8').toString('latin1');
    expect(forwardUser({ 'x-authentik-username': 'joerg', 'x-authentik-name': wire }, cfg)!.name).toBe('Jörg Müller');
    // genuine latin1 stays as it is
    expect(forwardUser({ 'x-authentik-username': 'joerg', 'x-authentik-name': 'Jörg' }, cfg)!.name).toBe('Jörg');
  });

  it('refuses missing, empty, repeated or malformed user names', () => {
    expect(forwardUser({}, cfg)).toBeNull();
    expect(forwardUser({ 'x-authentik-username': '   ' }, cfg)).toBeNull();
    // the client's own header next to the proxy's: Node joins duplicates with a comma
    expect(forwardUser({ 'x-authentik-username': 'admin, alex' }, cfg)).toBeNull();
    expect(forwardUser({ 'x-authentik-username': ['admin', 'alex'] }, cfg)).toBeNull();
    expect(forwardUser({ 'x-authentik-username': 'alex f' }, cfg)).toBeNull();
    expect(forwardUser({ 'x-authentik-username': 'x'.repeat(201) }, cfg)).toBeNull();
    expect(forwardUser({ 'x-authentik-username': ['alex'] }, cfg)).toEqual({ id: 'fwd:alex', name: 'alex' });
  });
});

describe('password hashing', () => {
  it('hashes with scrypt and a random salt, verifies in constant time', async () => {
    const a = await hashPassword('korrekt pferd batterie');
    const b = await hashPassword('korrekt pferd batterie');
    expect(a).toMatch(/^scrypt\$32768\$8\$3\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('pferd');
    expect(await verifyPassword('korrekt pferd batterie', a)).toBe(true);
    expect(await verifyPassword('korrekt pferd batterie', b)).toBe(true);
    expect(await verifyPassword('korrekt pferd batteriE', a)).toBe(false);
    expect(await verifyPassword('', a)).toBe(false);
  });

  it('treats equivalent Unicode spellings of a password alike', async () => {
    const h = await hashPassword('Größé');
    expect(await verifyPassword('Größé', h)).toBe(true);
  });

  it('rejects malformed or tampered hashes without throwing', async () => {
    const h = await hashPassword('passwort123');
    const [, , , , salt, key] = h.split('$');
    for (const bad of ['', 'plain', 'bcrypt$1$2$3$4$5', `scrypt$3$8$1$${salt}$${key}`, `scrypt$1073741824$8$1$${salt}$${key}`, `scrypt$32768$8$3$$${key}`, `scrypt$32768$8$3$${salt}$`, `scrypt$32768$8$3$${salt}`]) {
      expect(await verifyPassword('passwort123', bad)).toBe(false);
    }
  });

  it('validates user names and passwords', () => {
    for (const ok of ['alex', 'Anna.Müller', 'a1', 'alex@example.org', 'x_y-z']) expect(checkUsername(` ${ok} `)).toBe(ok);
    for (const bad of ['', 'a', ' a ', 'alex f', '.alex', 'a'.repeat(41), 'alex/../x', 'alex,anna', 7, null]) expect(() => checkUsername(bad)).toThrow(/User name/);
    expect(checkPassword('12345678')).toBe('12345678');
    expect(() => checkPassword('1234567')).toThrow(/at least 8/);
    expect(() => checkPassword('x'.repeat(201))).toThrow(/at most/);
    // the error carries its message key: the API and the command line answer in the language of the reader
    const localized = (fn: () => unknown, lang: 'de' | 'en') => {
      try {
        fn();
      } catch (err) {
        return (err as HttpError).localized(lang);
      }
      return null;
    };
    expect(localized(() => checkUsername('a'), 'de')).toMatch(/Benutzername/);
    expect(localized(() => checkPassword('1234567'), 'de')).toMatch(/mindestens 8/);
    expect(localized(() => checkPassword('x'.repeat(201)), 'de')).toMatch(/höchstens/);
    expect(localized(() => checkPassword('1234567'), 'en')).toBe('The password needs at least 8 characters.');
    expect(() => checkPassword(undefined)).toThrow();
  });

  it('generates passwords that pass the own rules', () => {
    const a = generatePassword();
    expect(checkPassword(a)).toBe(a);
    expect(a.length).toBeGreaterThanOrEqual(16);
    expect(generatePassword()).not.toBe(a);
  });
});

describe('session cookie', () => {
  it('is HttpOnly, SameSite=Lax and Secure on request', () => {
    const c = sessionCookie('tok', { secure: false, maxAgeMs: 30 * 86_400_000 });
    expect(c).toBe(`${SESSION_COOKIE}=tok; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
    expect(sessionCookie('tok', { secure: true, maxAgeMs: 1000 })).toMatch(/; Secure$/);
    expect(clearedCookie({ secure: false })).toContain('Max-Age=0');
  });

  it('reads one cookie out of the header', () => {
    expect(readCookie(`a=1; ${SESSION_COOKIE}=abc-_123; b=2`, SESSION_COOKIE)).toBe('abc-_123');
    expect(readCookie(`x${SESSION_COOKIE}=nope`, SESSION_COOKIE)).toBeUndefined();
    expect(readCookie(undefined, SESSION_COOKIE)).toBeUndefined();
    expect(readCookie('', SESSION_COOKIE)).toBeUndefined();
  });

  it('stores only a SHA-256 of the token', () => {
    expect(hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('login rate limiter', () => {
  it('blocks after the allowed failures and frees the key when the window ends', () => {
    let now = 1_000_000;
    const rl = new RateLimiter(3, 60_000, () => now);
    expect(rl.retryAfter('k')).toBe(0);
    rl.fail('k');
    rl.fail('k');
    expect(rl.retryAfter('k')).toBe(0);
    rl.fail('k');
    expect(rl.retryAfter('k')).toBe(60);
    expect(rl.retryAfter('other')).toBe(0);
    now += 59_000;
    expect(rl.retryAfter('k')).toBe(1);
    now += 1000;
    expect(rl.retryAfter('k')).toBe(0);
    rl.fail('k');
    expect(rl.retryAfter('k')).toBe(0);
  });

  it('forgets a key after a success', () => {
    const rl = new RateLimiter(2, 60_000);
    rl.fail('k');
    rl.fail('k');
    expect(rl.retryAfter('k')).toBeGreaterThan(0);
    rl.reset('k');
    expect(rl.retryAfter('k')).toBe(0);
  });

  it('stays bounded under a flood of distinct keys', () => {
    const rl = new RateLimiter(2, 60_000);
    for (let i = 0; i < 25_000; i++) rl.fail(`k${i}`);
    expect((rl as unknown as { hits: Map<string, unknown> }).hits.size).toBeLessThanOrEqual(10_001);
  });
});

describe('teacher job retries (config)', () => {
  const db = { DATABASE_URL: 'postgres://x' };
  it('defaults to three runs, 2 and 15 minutes apart, an hour after a rate limit', () => {
    expect(loadConfig(db)).toMatchObject({ teacherJobAttempts: 3, teacherJobRetryMs: [120_000, 900_000], teacherJobRateLimitRetryMs: 3_600_000 });
  });
  it('reads the environment and ignores nonsense', () => {
    expect(loadConfig({ ...db, TEACHER_JOB_ATTEMPTS: '5', TEACHER_JOB_RETRY_MIN: '1, 5,30', TEACHER_JOB_RATE_LIMIT_RETRY_MIN: '90' }))
      .toMatchObject({ teacherJobAttempts: 5, teacherJobRetryMs: [60_000, 300_000, 1_800_000], teacherJobRateLimitRetryMs: 5_400_000 });
    expect(loadConfig({ ...db, TEACHER_JOB_ATTEMPTS: '0', TEACHER_JOB_RETRY_MIN: 'soon', TEACHER_JOB_RATE_LIMIT_RETRY_MIN: 'x' }))
      .toMatchObject({ teacherJobAttempts: 3, teacherJobRetryMs: [120_000, 900_000], teacherJobRateLimitRetryMs: 3_600_000 });
  });
});
