// Wires AUTH_MODE into the API: the hook that gives every request its user, the public
// `/api/auth/info`, and – in local mode – login, setup, signup, logout, password and user management.

import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { createAuthenticator, forwardUser, type AuthUser } from './auth.js';
import { clientAddress, ipMatcher, parseIp } from './cidr.js';
import type { AuthMode, Config } from './config.js';
import type { Sql } from './db.js';
import * as local from './localAuth.js';
import * as store from './store.js';
import { httpError } from './store.js';
import { requestLang, serverText } from './messages.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** reachable without a user (login, setup, auth info) */
    public?: boolean;
  }
}

export interface AuthInfo {
  mode: AuthMode;
  user: { id: string; name: string; username: string | null; isAdmin: boolean } | null;
  /** local mode: no account exists yet – the web UI offers the one-time setup */
  needsSetup: boolean;
  allowSignup: boolean;
  /** forward mode: where "Abmelden" leads (FORWARD_AUTH_LOGOUT_URL) */
  logoutUrl: string | null;
}

export interface AuthDeps {
  sql: Sql;
  config: Config;
  log: FastifyBaseLogger;
}

const LOGIN_WINDOW_MS = 15 * 60_000;
export const LOGIN_MAX_FAILURES = 5;

/** Create LOCAL_ADMIN_USER as administrator while no account exists. Returns the name when it was created. */
export async function bootstrapLocalAdmin(sql: Sql, config: Config, log?: { info: (obj: unknown, msg?: string) => void; warn: (obj: unknown, msg?: string) => void }): Promise<string | null> {
  if (config.authMode !== 'local') return null;
  const { adminUser, adminPassword } = config.localAuth;
  if (!adminUser && !adminPassword) return null;
  if (!adminUser || !adminPassword) {
    log?.warn({}, 'LOCAL_ADMIN_USER and LOCAL_ADMIN_PASSWORD must both be set – ignoring');
    return null;
  }
  const created = await local.createFirstUser(sql, { username: adminUser, password: adminPassword });
  if (created) log?.info({ username: created.username }, 'local administrator created from LOCAL_ADMIN_USER');
  return created?.username ?? null;
}

const credentials = z.object({ username: z.string().max(200), password: z.string().max(1000) });
const idParam = z.object({ id: z.uuid() });

export function registerAuth(api: FastifyInstance, deps: AuthDeps): void {
  const { sql, config } = deps;
  const mode = config.authMode;

  // oidc and dev share the original authenticator, unchanged: with an issuer every token is verified
  // (also in dev mode – an issuer never loses to DEV_USER), without one only the development logins count.
  const bearer = createAuthenticator({ oidcIssuer: config.oidcIssuer, oidcAudience: config.oidcAudience, authInsecureDev: config.authInsecureDev, devUser: config.devUser, log: deps.log });
  const trustedProxy = mode === 'forward' ? ipMatcher(config.forwardAuth.trustedProxies) : () => false;
  let warnedPeer = 0;

  const isHttps = (req: FastifyRequest) => String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase() === 'https' || req.protocol === 'https';
  const cookieOpts = (req: FastifyRequest) => ({ secure: config.localAuth.cookieSecure ?? isHttps(req), maxAgeMs: config.localAuth.sessionTtlMs });
  const sessionToken = (req: FastifyRequest) => local.readCookie(req.headers.cookie, local.SESSION_COOKIE);

  async function authenticate(req: FastifyRequest, reply: FastifyReply): Promise<AuthUser | null> {
    if (mode === 'oidc' || mode === 'dev') return bearer(req.headers.authorization);
    if (mode === 'forward') {
      // the TCP peer, never X-Forwarded-For: only the proxy itself may vouch for a user
      const peer = req.socket.remoteAddress;
      if (!trustedProxy(peer)) {
        if (req.headers[config.forwardAuth.userHeader] !== undefined && warnedPeer++ < 20) {
          deps.log.warn({ peer }, 'forward auth: user header from an untrusted peer ignored (see FORWARD_AUTH_TRUSTED_PROXIES)');
        }
        return null;
      }
      return forwardUser(req.headers, config.forwardAuth);
    }
    const token = sessionToken(req);
    const s = await local.sessionUser(sql, token, config.localAuth.sessionTtlMs);
    if (!s) return null;
    if (s.renewed) reply.header('set-cookie', local.sessionCookie(token!, cookieOpts(req)));
    return { id: local.appUserId(s.id), name: s.username, local: { id: s.id, username: s.username, isAdmin: s.isAdmin, sessionHash: s.sessionHash } };
  }

  // Cookie, proxy and gateway logins travel with every request of the browser, also with one a foreign page
  // triggers: in oidc mode the browser holds the gateway's session cookie, not the token, and that cookie may be
  // scoped to a parent domain shared with other sites. A foreign page can neither send JSON nor a custom header
  // without a CORS preflight (which this server never answers), so every state-changing request must carry one of
  // the two. The web client sends `x-requested-with` on every request. Only the dev mode (no real login) is exempt.
  const csrfProtected = mode !== 'dev';
  function csrfOk(req: FastifyRequest): boolean {
    if (!csrfProtected || req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
    // the app never calls itself from another origin; same-site covers sibling subdomains under one cookie domain
    const site = String(req.headers['sec-fetch-site'] ?? '').toLowerCase();
    if (site === 'cross-site' || site === 'same-site') return false;
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    return type === 'application/json' || req.headers['x-requested-with'] !== undefined;
  }

  api.addHook('onRequest', async (req, reply) => {
    if (!csrfOk(req)) return reply.code(403).send({ error: 'csrf', message: serverText(req.lang, 'csrf') });
    if (req.routeOptions?.config?.public) return;
    const user = await authenticate(req, reply);
    if (!user) return reply.code(401).send({ error: 'unauthorized', message: serverText(req.lang, 'notLoggedIn') });
    req.user = user;
    await store.ensureUser(sql, user.id, user.name);
    // the language of the settings wins over the Accept-Language header the request started with
    req.lang = requestLang(await store.settingsLanguage(sql, user.id), req.headers['accept-language']);
  });

  const infoUser = (u: AuthUser | null): AuthInfo['user'] => (u ? { id: u.id, name: u.name, username: u.local?.username ?? null, isAdmin: u.local?.isAdmin ?? false } : null);

  api.get('/auth/info', { config: { public: true } }, async (req, reply): Promise<AuthInfo> => {
    const user = await authenticate(req, reply);
    reply.header('cache-control', 'no-store');
    return {
      mode,
      user: infoUser(user),
      needsSetup: mode === 'local' && (await local.countUsers(sql)) === 0,
      allowSignup: mode === 'local' && config.localAuth.allowSignup,
      logoutUrl: mode === 'forward' ? config.forwardAuth.logoutUrl : null,
    };
  });

  if (mode !== 'local') return;

  // ------------------------------------------------------------------------------------------
  // local accounts

  const failuresByUser = new local.RateLimiter(LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS);
  const failuresByIp = new local.RateLimiter(100, LOGIN_WINDOW_MS);
  const signupsByIp = new local.RateLimiter(10, 3_600_000);
  // behind a reverse proxy (TRUSTED_PROXIES) the counters key on the client, not on the proxy every request comes from
  const proxy = ipMatcher(config.localAuth.trustedProxies);
  const peerIp = (req: FastifyRequest) => {
    const ip = parseIp(clientAddress(req.socket.remoteAddress, req.headers['x-forwarded-for'], proxy));
    return ip ? `${ip.family}:${ip.value.toString(16)}` : 'unknown';
  };
  const tooMany = (req: FastifyRequest, reply: FastifyReply, seconds: number) =>
    reply.code(429).header('retry-after', String(seconds)).send({ error: 'rate_limited', message: serverText(req.lang, 'tooManyFailures', { minutes: Math.ceil(seconds / 60) }) });

  /** Check a password with the failure counters around it; null = wrong, number = blocked for that many seconds. */
  async function guardedCheck(req: FastifyRequest, username: string, password: string): Promise<local.LocalUser | null | number> {
    const ip = peerIp(req);
    const key = `${ip}|${username.trim().toLowerCase()}`;
    const wait = Math.max(failuresByUser.retryAfter(key), failuresByIp.retryAfter(ip));
    if (wait > 0) return wait;
    const user = await local.checkCredentials(sql, username, password);
    if (!user) {
      failuresByUser.fail(key);
      failuresByIp.fail(ip);
      return null;
    }
    failuresByUser.reset(key);
    return user;
  }

  async function startSession(req: FastifyRequest, reply: FastifyReply, user: local.LocalUser) {
    const { token, hash } = await local.createSession(sql, user.id, config.localAuth.sessionTtlMs);
    reply.header('set-cookie', local.sessionCookie(token, cookieOpts(req)));
    const authUser: AuthUser = { id: local.appUserId(user.id), name: user.username, local: { id: user.id, username: user.username, isAdmin: user.isAdmin, sessionHash: hash } };
    await store.ensureUser(sql, authUser.id, authUser.name);
    return { user: infoUser(authUser) };
  }

  api.post('/auth/login', { config: { public: true } }, async (req, reply) => {
    const { username, password } = credentials.parse(req.body);
    const r = await guardedCheck(req, username, password);
    if (typeof r === 'number') return tooMany(req, reply, r);
    if (!r) return reply.code(401).send({ error: 'invalid_credentials', message: serverText(req.lang, 'invalidCredentials') });
    return startSession(req, reply, r);
  });

  // the very first account becomes the administrator; afterwards this endpoint is closed for good
  api.post('/auth/setup', { config: { public: true } }, async (req, reply) => {
    const { username, password } = credentials.parse(req.body);
    const user = await local.createFirstUser(sql, { username, password });
    if (!user) throw httpError(409, 'setup_done', 'setupDone');
    req.log.info({ username: user.username }, 'first local account created (administrator)');
    return startSession(req, reply.code(201), user);
  });

  api.post('/auth/signup', { config: { public: true } }, async (req, reply) => {
    if (!config.localAuth.allowSignup) throw httpError(403, 'signup_disabled', 'signupDisabled');
    const ip = peerIp(req);
    const wait = signupsByIp.retryAfter(ip);
    if (wait > 0) return tooMany(req, reply, wait);
    const { username, password } = credentials.parse(req.body);
    // the first account must be the administrator's
    if ((await local.countUsers(sql)) === 0) throw httpError(409, 'setup_required', 'setupRequired');
    signupsByIp.fail(ip);
    const user = await local.createUser(sql, { username, password });
    return startSession(req, reply.code(201), user);
  });

  api.post('/auth/logout', { config: { public: true } }, async (req, reply) => {
    await local.deleteSession(sql, sessionToken(req));
    return reply.header('set-cookie', local.clearedCookie(cookieOpts(req))).code(204).send();
  });

  const me = (req: FastifyRequest) => {
    if (!req.user.local) throw httpError(403, 'forbidden', 'localOnly');
    return req.user.local;
  };
  const admin = (req: FastifyRequest) => {
    const m = me(req);
    if (!m.isAdmin) throw httpError(403, 'forbidden', 'adminOnly');
    return m;
  };

  // own password; all other sessions of the account end
  api.put('/auth/password', async (req, reply) => {
    const m = me(req);
    const body = z.object({ currentPassword: z.string().max(1000), newPassword: z.string().max(1000) }).parse(req.body);
    const r = await guardedCheck(req, m.username, body.currentPassword);
    if (typeof r === 'number') return tooMany(req, reply, r);
    if (!r) throw httpError(403, 'invalid_credentials', 'currentPasswordWrong');
    await local.setPassword(sql, m.id, body.newPassword, m.sessionHash);
    return reply.code(204).send();
  });

  api.get('/auth/users', async (req) => {
    admin(req);
    return { users: await local.listUsers(sql) };
  });

  api.post('/auth/users', async (req, reply) => {
    admin(req);
    const body = credentials.extend({ isAdmin: z.boolean().optional() }).parse(req.body);
    const user = await local.createUser(sql, body);
    req.log.info({ username: user.username, by: req.user.local!.username }, 'local account created');
    return reply.code(201).send(user);
  });

  api.put('/auth/users/:id', async (req) => {
    admin(req);
    const { id } = idParam.parse(req.params);
    const { isAdmin } = z.object({ isAdmin: z.boolean() }).parse(req.body);
    return local.setAdmin(sql, id, isAdmin);
  });

  // reset by an administrator; the user is logged out everywhere
  api.put('/auth/users/:id/password', async (req, reply) => {
    const m = admin(req);
    const { id } = idParam.parse(req.params);
    const { password } = z.object({ password: z.string().max(1000) }).parse(req.body);
    await local.setPassword(sql, id, password, id === m.id ? m.sessionHash : undefined);
    return reply.code(204).send();
  });

  // removes the account together with its practice data
  api.delete('/auth/users/:id', async (req, reply) => {
    const m = admin(req);
    const { id } = idParam.parse(req.params);
    if (id === m.id) throw httpError(409, 'self_delete', 'selfDelete');
    if (!(await local.deleteUser(sql, id))) throw httpError(404, 'not_found', 'userNotFound');
    req.log.info({ id, by: m.username }, 'local account deleted');
    return reply.code(204).send();
  });
}
