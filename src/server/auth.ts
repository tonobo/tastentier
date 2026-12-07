// Authentication. AUTH_MODE selects how a request gets its user (see authRoutes.ts for the wiring):
//   oidc    – the gateway logs the user in and forwards `Authorization: Bearer <JWT>` (this file)
//   forward – a reverse proxy authenticates and sets user headers (forwardUser below)
//   local   – user name + password with sessions in the database (localAuth.ts)
//   dev     – DEV_USER / unsigned tokens, development and tests only (this file)
//
// Bearer tokens:
// - OIDC_ISSUER set (production): the token signature, issuer, expiry and (optionally) audience
//   are verified against the issuer's JWKS.
// - OIDC_ISSUER unset: unsigned/unverified tokens are accepted only with AUTH_INSECURE_DEV=1
//   (tests), and DEV_USER provides a user without any token (local development).
// - Anything else: 401.

import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';

export interface AuthUser {
  id: string;
  name: string;
  /** AUTH_MODE=local: the account behind the session */
  local?: { id: string; username: string; isAdmin: boolean; sessionHash: string };
}

export interface AuthOptions {
  oidcIssuer: string | null;
  oidcAudience: string | null;
  authInsecureDev: boolean;
  devUser: string | null;
  /** how long a failed discovery is remembered before retrying */
  retryMs?: number;
  log?: { warn: (obj: unknown, msg?: string) => void };
}

export type Authenticator = (authorization: string | undefined) => Promise<AuthUser | null>;

function userFromPayload(p: JWTPayload): AuthUser | null {
  if (typeof p.sub !== 'string' || p.sub === '' || p.sub.length > 200) return null;
  const name = [p.preferred_username, p.name, p.email].find((x) => typeof x === 'string' && x !== '') as string | undefined;
  return { id: p.sub, name: (name ?? p.sub).slice(0, 200) };
}

const stripSlash = (s: string) => s.replace(/\/+$/, '');

interface Verifier {
  keys: JWTVerifyGetKey;
  issuer: string;
}

async function discover(issuer: string): Promise<Verifier> {
  const url = stripSlash(issuer) + '/.well-known/openid-configuration';
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`OIDC discovery failed: ${url} -> HTTP ${res.status}`);
  const doc = (await res.json()) as { issuer?: unknown; jwks_uri?: unknown };
  if (typeof doc.jwks_uri !== 'string' || typeof doc.issuer !== 'string') throw new Error('OIDC discovery document has no issuer/jwks_uri');
  if (stripSlash(doc.issuer) !== stripSlash(issuer)) throw new Error(`OIDC issuer mismatch: configured ${issuer}, discovered ${doc.issuer}`);
  return { keys: createRemoteJWKSet(new URL(doc.jwks_uri), { timeoutDuration: 10_000, cooldownDuration: 30_000 }), issuer: doc.issuer };
}

export function createAuthenticator(opts: AuthOptions): Authenticator {
  const retryMs = opts.retryMs ?? 15_000;
  let verifier: Promise<Verifier> | null = null;
  let failedAt = 0;

  const getVerifier = (): Promise<Verifier> => {
    if (!verifier || (failedAt && Date.now() - failedAt > retryMs)) {
      failedAt = 0;
      verifier = discover(opts.oidcIssuer!);
      verifier.catch((err) => {
        failedAt = Date.now();
        opts.log?.warn({ err: String(err) }, 'OIDC discovery failed');
      });
    }
    return verifier;
  };

  return async (authorization) => {
    const m = authorization ? /^Bearer\s+(\S+)$/i.exec(authorization.trim()) : null;
    const token = m?.[1];

    if (opts.oidcIssuer) {
      if (!token) return null;
      try {
        const v = await getVerifier();
        const { payload } = await jwtVerify(token, v.keys, {
          issuer: v.issuer,
          audience: opts.oidcAudience ?? undefined,
          requiredClaims: ['exp', 'sub'],
          clockTolerance: 30,
        });
        return userFromPayload(payload);
      } catch (err) {
        opts.log?.warn({ err: String(err) }, 'JWT rejected');
        return null;
      }
    }

    if (token && opts.authInsecureDev) {
      try {
        return userFromPayload(decodeJwt(token));
      } catch {
        return null;
      }
    }
    if (!token && opts.devUser) return { id: opts.devUser, name: opts.devUser };
    if (token && opts.devUser && !opts.authInsecureDev) return { id: opts.devUser, name: opts.devUser };
    return null;
  };
}

// ---------------------------------------------------------------------------------------------
// AUTH_MODE=forward

export interface ForwardHeaders {
  userHeader: string;
  nameHeader: string;
  emailHeader: string;
}

type HeaderBag = Record<string, string | string[] | undefined>;

/** Node hands header bytes over as latin1; proxies send UTF-8 names ("Jörg"). */
function headerText(v: string | string[] | undefined): string {
  if (v === undefined) return '';
  // a repeated header is ambiguous (client value next to the proxy's) – never guess
  if (Array.isArray(v)) return v.length === 1 ? headerText(v[0]) : '';
  if (!/[\u0080-\u00ff]/.test(v)) return v.trim();
  const utf8 = Buffer.from(v, 'latin1').toString('utf8');
  return (utf8.includes('\ufffd') ? v : utf8).trim();
}

/**
 * The user a trusted proxy put into the headers, or null. The caller must have checked the TCP
 * peer first. User id = `fwd:<username>`; the name falls back to the user name, then the e-mail.
 */
export function forwardUser(headers: HeaderBag, cfg: ForwardHeaders): AuthUser | null {
  const username = headerText(headers[cfg.userHeader.toLowerCase()]);
  // a comma means the header arrived twice and was joined – refuse instead of picking one
  if (!username || username.length > 200 || /[,\s\u0000-\u001f\u007f]/.test(username)) return null;
  const name = headerText(headers[cfg.nameHeader.toLowerCase()]) || username || headerText(headers[cfg.emailHeader.toLowerCase()]);
  return { id: `fwd:${username}`, name: name.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 200) };
}
