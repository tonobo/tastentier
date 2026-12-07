import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuthenticator } from '../../src/server/auth';
import { loadConfig, teacherModeFromEnv } from '../../src/server/config';
import { fakeJwt } from '../helpers';

type KeyPair = Awaited<ReturnType<typeof generateKeyPair>>;

describe('authentication without OIDC_ISSUER', () => {
  const token = fakeJwt({ sub: 'abc', preferred_username: 'alex', email: 'alex@example.org' });

  it('rejects everything by default', async () => {
    const auth = createAuthenticator({ oidcIssuer: null, oidcAudience: null, authInsecureDev: false, devUser: null });
    expect(await auth(undefined)).toBeNull();
    expect(await auth(`Bearer ${token}`)).toBeNull();
  });

  it('accepts unsigned tokens only with AUTH_INSECURE_DEV=1', async () => {
    const auth = createAuthenticator({ oidcIssuer: null, oidcAudience: null, authInsecureDev: true, devUser: null });
    expect(await auth(`Bearer ${token}`)).toEqual({ id: 'abc', name: 'alex' });
    expect(await auth(`bearer   ${token}`)).toEqual({ id: 'abc', name: 'alex' });
    expect(await auth(undefined)).toBeNull();
    expect(await auth('Bearer garbage')).toBeNull();
    expect(await auth(`Bearer ${fakeJwt({ name: 'no sub' })}`)).toBeNull();
    expect(await auth(`Basic ${token}`)).toBeNull();
  });

  it('falls back through name claims', async () => {
    const auth = createAuthenticator({ oidcIssuer: null, oidcAudience: null, authInsecureDev: true, devUser: null });
    expect((await auth(`Bearer ${fakeJwt({ sub: 's', name: 'Alex F', email: 'x@y' })}`))!.name).toBe('Alex F');
    expect((await auth(`Bearer ${fakeJwt({ sub: 's', email: 'x@y' })}`))!.name).toBe('x@y');
    expect((await auth(`Bearer ${fakeJwt({ sub: 's' })}`))!.name).toBe('s');
  });

  it('uses DEV_USER for local development without a token', async () => {
    const auth = createAuthenticator({ oidcIssuer: null, oidcAudience: null, authInsecureDev: false, devUser: 'dev' });
    expect(await auth(undefined)).toEqual({ id: 'dev', name: 'dev' });
  });
});

describe('authentication with OIDC_ISSUER (JWKS verification)', () => {
  let server: http.Server;
  let issuer: string;
  let good: KeyPair;
  let other: KeyPair;
  let discoveryHits = 0;
  let jwksDown = false;

  beforeAll(async () => {
    good = await generateKeyPair('RS256');
    other = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
    server = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/application/o/gateway-oidc/.well-known/openid-configuration') {
        discoveryHits++;
        if (jwksDown) {
          res.statusCode = 503;
          return res.end('{}');
        }
        return res.end(JSON.stringify({ issuer, jwks_uri: `${issuer}jwks/` }));
      }
      if (req.url === '/application/o/gateway-oidc/jwks/') return res.end(JSON.stringify({ keys: [jwk] }));
      if (req.url === '/evil/.well-known/openid-configuration') return res.end(JSON.stringify({ issuer: 'https://somewhere.else/', jwks_uri: `${issuer}jwks/` }));
      res.statusCode = 404;
      res.end('{}');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}/application/o/gateway-oidc/`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const sign = (claims: Record<string, unknown>, opts: { key?: KeyPair; iss?: string; aud?: string | null; exp?: string | number } = {}) => {
    let jwt = new SignJWT({ preferred_username: 'alex', ...claims }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuedAt().setIssuer(opts.iss ?? issuer);
    if (opts.aud !== null) jwt = jwt.setAudience(opts.aud ?? 'gateway-oidc');
    jwt = jwt.setExpirationTime(opts.exp ?? '5m');
    return jwt.sign((opts.key ?? good).privateKey);
  };
  const make = (over: Partial<Parameters<typeof createAuthenticator>[0]> = {}) =>
    createAuthenticator({ oidcIssuer: issuer, oidcAudience: 'gateway-oidc', authInsecureDev: false, devUser: null, retryMs: 0, ...over });

  it('accepts a correctly signed token', async () => {
    const auth = make();
    expect(await auth(`Bearer ${await sign({ sub: 'user-1' })}`)).toEqual({ id: 'user-1', name: 'alex' });
  });

  it('tolerates a configured issuer without trailing slash', async () => {
    const auth = make({ oidcIssuer: issuer.replace(/\/$/, '') });
    expect(await auth(`Bearer ${await sign({ sub: 'user-1' })}`)).toMatchObject({ id: 'user-1' });
  });

  it('rejects a token signed with another key', async () => {
    expect(await make()(`Bearer ${await sign({ sub: 'user-1' }, { key: other })}`)).toBeNull();
  });

  it('rejects unsigned tokens even with AUTH_INSECURE_DEV=1, and ignores DEV_USER', async () => {
    const auth = make({ authInsecureDev: true, devUser: 'dev' });
    expect(await auth(`Bearer ${fakeJwt({ sub: 'user-1', iss: issuer, aud: 'gateway-oidc', exp: Math.floor(Date.now() / 1000) + 300 })}`)).toBeNull();
    expect(await auth(undefined)).toBeNull();
  });

  it('rejects a wrong issuer', async () => {
    expect(await make()(`Bearer ${await sign({ sub: 'user-1' }, { iss: 'https://evil.example/' })}`)).toBeNull();
  });

  it('rejects expired tokens and tokens without exp', async () => {
    expect(await make()(`Bearer ${await sign({ sub: 'user-1' }, { exp: Math.floor(Date.now() / 1000) - 600 })}`)).toBeNull();
    const noExp = await new SignJWT({ sub: 'user-1' }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(issuer).setAudience('gateway-oidc').sign(good.privateKey);
    expect(await make()(`Bearer ${noExp}`)).toBeNull();
  });

  it('checks the audience by default and can skip the check', async () => {
    const wrongAud = await sign({ sub: 'user-1' }, { aud: 'another-app' });
    const noAud = await sign({ sub: 'user-1' }, { aud: null });
    expect(await make()(`Bearer ${wrongAud}`)).toBeNull();
    expect(await make()(`Bearer ${noAud}`)).toBeNull();
    expect(await make({ oidcAudience: null })(`Bearer ${wrongAud}`)).toMatchObject({ id: 'user-1' });
    expect(await make({ oidcAudience: 'another-app' })(`Bearer ${wrongAud}`)).toMatchObject({ id: 'user-1' });
  });

  it('rejects a token without sub and a missing header', async () => {
    expect(await make()(`Bearer ${await sign({})}`)).toBeNull();
    expect(await make()(undefined)).toBeNull();
  });

  it('refuses a discovery document that names a different issuer', async () => {
    const evil = issuer.replace('/application/o/gateway-oidc/', '/evil/');
    expect(await make({ oidcIssuer: evil })(`Bearer ${await sign({ sub: 'user-1' })}`)).toBeNull();
  });

  it('caches discovery and recovers after the identity provider was down', async () => {
    const auth = make();
    const token = `Bearer ${await sign({ sub: 'user-1' })}`;
    jwksDown = true;
    expect(await auth(token)).toBeNull();
    jwksDown = false;
    await new Promise((r) => setTimeout(r, 5));
    expect(await auth(token)).toMatchObject({ id: 'user-1' });
    const hits = discoveryHits;
    expect(await auth(token)).toMatchObject({ id: 'user-1' });
    expect(discoveryHits).toBe(hits);
  });
});

describe('configuration', () => {
  it('requires DATABASE_URL and applies defaults', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    const c = loadConfig({ DATABASE_URL: 'postgres://x' });
    expect(c).toMatchObject({ port: 8080, teacherModel: 'claude-sonnet-5-5', teacherModelDeep: 'claude-sonnet-5-5', teacherMode: 'aus', oidcIssuer: null, oidcAudience: 'gateway-oidc', authInsecureDev: false, devUser: null });
  });
  it('reads the OIDC settings', () => {
    const c = loadConfig({ DATABASE_URL: 'x', OIDC_ISSUER: 'https://id.example/application/o/app/', OIDC_AUDIENCE: '', AUTH_INSECURE_DEV: '1', PORT: '9000' });
    expect(c).toMatchObject({ oidcIssuer: 'https://id.example/application/o/app/', oidcAudience: null, authInsecureDev: true, port: 9000 });
    expect(loadConfig({ DATABASE_URL: 'x', OIDC_AUDIENCE: 'my-client' }).oidcAudience).toBe('my-client');
  });
  it('prefers the API key over the subscription token for the teacher', () => {
    expect(teacherModeFromEnv({})).toBe('aus');
    expect(teacherModeFromEnv({ CLAUDE_CODE_OAUTH_TOKEN: 't' })).toBe('abo');
    expect(teacherModeFromEnv({ CLAUDE_CODE_OAUTH_TOKEN: 't', ANTHROPIC_API_KEY: 'k' })).toBe('api-key');
    expect(teacherModeFromEnv({ TEACHER_LOCAL_AUTH: '1' })).toBe('lokal');
  });
});

describe('teacher model choice', () => {
  it('uses the deep model only for the weekly letter and the checkpoint', async () => {
    const { modelFor } = await import('../../src/server/teacher/agent.js');
    const c = { teacherModel: 'sonnet', teacherModelDeep: 'opus' };
    expect(modelFor(c, 'session')).toBe('sonnet');
    expect(modelFor(c, undefined)).toBe('sonnet');
    expect(modelFor(c, 'week')).toBe('opus');
    expect(modelFor(c, 'checkpoint')).toBe('opus');
    expect(modelFor({ teacherModel: 'sonnet' }, 'week')).toBe('sonnet');
  });
});
