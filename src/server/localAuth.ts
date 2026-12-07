// AUTH_MODE=local: accounts with scrypt password hashes and random session tokens.
// Only the SHA-256 of a session token is stored; the token itself lives in an HttpOnly cookie.

import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { tx, type Sql } from './db.js';
import { httpError } from './errors.js';

// ---------------------------------------------------------------------------------------------
// password hashing

/** OWASP-recommended scrypt cost: N=2^15, r=8, p=3 (about 32 MB per hash). */
const SCRYPT = { N: 32768, r: 8, p: 3, keylen: 32, saltlen: 16 };

function scryptAsync(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password.normalize('NFKC'), salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))));
}

/** `scrypt$N$r$p$<salt b64>$<hash b64>` */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SCRYPT.saltlen);
  const key = await scryptAsync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 256 * SCRYPT.N * SCRYPT.r });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  // refuse absurd parameters from a tampered row instead of allocating gigabytes
  if (![N, r, p].every(Number.isInteger) || N < 2 || N > 2 ** 20 || (N & (N - 1)) !== 0 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  const salt = Buffer.from(parts[4], 'base64');
  const want = Buffer.from(parts[5], 'base64');
  if (!salt.length || want.length < 16 || want.length > 128) return false;
  try {
    const got = await scryptAsync(password, salt, want.length, { N, r, p, maxmem: 256 * N * r });
    return got.length === want.length && timingSafeEqual(got, want);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | null = null;
/** Burn the same time as a real check, so an unknown user name is not recognisable by timing. */
async function verifyDummy(password: string): Promise<void> {
  dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
  await verifyPassword(password, await dummyHash);
}

// ---------------------------------------------------------------------------------------------
// validation

export const USERNAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}._@-]{1,39}$/u;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;

export function checkUsername(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim().normalize('NFC') : '';
  if (!USERNAME_RE.test(name)) throw httpError(400, 'invalid_username', 'invalidUsername');
  return name;
}

export function checkPassword(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length < PASSWORD_MIN) throw httpError(400, 'weak_password', 'passwordTooShort', { min: PASSWORD_MIN });
  if (raw.length > PASSWORD_MAX) throw httpError(400, 'weak_password', 'passwordTooLong', { max: PASSWORD_MAX });
  return raw;
}

// ---------------------------------------------------------------------------------------------
// accounts

export interface LocalUser {
  id: string;
  username: string;
  isAdmin: boolean;
  createdAt: string;
}

/** id of this account in `users` and everywhere else in the app */
export const appUserId = (localId: string) => `local:${localId}`;

const SETUP_LOCK = 712037;

function toUser(r: Record<string, unknown>): LocalUser {
  return { id: String(r.id), username: String(r.username), isAdmin: !!r.is_admin, createdAt: new Date(r.created_at as string).toISOString() };
}

export async function countUsers(sql: Sql): Promise<number> {
  const [r] = await sql`SELECT count(*)::int AS n FROM local_users`;
  return r.n as number;
}

export async function listUsers(sql: Sql): Promise<LocalUser[]> {
  return (await sql`SELECT id, username, is_admin, created_at FROM local_users ORDER BY lower(username)`).map(toUser);
}

export async function findUser(sql: Sql, username: string): Promise<LocalUser | null> {
  const [r] = await sql`SELECT id, username, is_admin, created_at FROM local_users WHERE lower(username) = lower(${username.trim()})`;
  return r ? toUser(r) : null;
}

export async function getUserById(sql: Sql, id: string): Promise<LocalUser | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await sql`SELECT id, username, is_admin, created_at FROM local_users WHERE id = ${id}`;
  return r ? toUser(r) : null;
}

const isUniqueViolation = (err: unknown) => (err as { code?: string }).code === '23505';

export async function createUser(sql: Sql, input: { username: string; password: string; isAdmin?: boolean }): Promise<LocalUser> {
  const username = checkUsername(input.username);
  const hash = await hashPassword(checkPassword(input.password));
  try {
    const [r] = await sql`
      INSERT INTO local_users (id, username, password_hash, is_admin) VALUES (${randomUUID()}, ${username}, ${hash}, ${!!input.isAdmin})
      RETURNING id, username, is_admin, created_at`;
    return toUser(r);
  } catch (err) {
    if (isUniqueViolation(err)) throw httpError(409, 'username_taken', 'usernameTaken');
    throw err;
  }
}

/**
 * The first account (administrator). Safe against two simultaneous requests and several replicas:
 * the check and the insert run under one advisory lock. Returns null when an account already exists.
 */
export async function createFirstUser(sql: Sql, input: { username: string; password: string }): Promise<LocalUser | null> {
  const username = checkUsername(input.username);
  const hash = await hashPassword(checkPassword(input.password));
  return tx(sql, async (t) => {
    await t`SELECT pg_advisory_xact_lock(${SETUP_LOCK})`;
    const [c] = await t`SELECT count(*)::int AS n FROM local_users`;
    if (c.n > 0) return null;
    const [r] = await t`
      INSERT INTO local_users (id, username, password_hash, is_admin) VALUES (${randomUUID()}, ${username}, ${hash}, true)
      RETURNING id, username, is_admin, created_at`;
    return toUser(r);
  });
}

/** New password; every session of the account ends, except `keepSessionHash`. */
export async function setPassword(sql: Sql, localId: string, password: string, keepSessionHash?: string): Promise<void> {
  const hash = await hashPassword(checkPassword(password));
  await tx(sql, async (t) => {
    const r = await t`UPDATE local_users SET password_hash = ${hash}, password_changed_at = now() WHERE id = ${localId} RETURNING id`;
    if (!r.length) throw httpError(404, 'not_found', 'userNotFound');
    await t`DELETE FROM local_sessions WHERE user_id = ${localId} AND token_hash <> ${keepSessionHash ?? ''}`;
  });
}

async function assertAnotherAdmin(t: Sql, localId: string): Promise<void> {
  const [c] = await t`SELECT count(*)::int AS n FROM local_users WHERE is_admin AND id <> ${localId}`;
  if (c.n === 0) throw httpError(409, 'last_admin', 'lastAdmin');
}

export async function setAdmin(sql: Sql, localId: string, isAdmin: boolean): Promise<LocalUser> {
  return tx(sql, async (t) => {
    await t`SELECT pg_advisory_xact_lock(${SETUP_LOCK})`;
    if (!isAdmin) await assertAnotherAdmin(t, localId);
    const [r] = await t`UPDATE local_users SET is_admin = ${isAdmin} WHERE id = ${localId} RETURNING id, username, is_admin, created_at`;
    if (!r) throw httpError(404, 'not_found', 'userNotFound');
    return toUser(r);
  });
}

/** Deletes the account, its sessions and its practice data. The last administrator cannot be deleted. */
export async function deleteUser(sql: Sql, localId: string): Promise<boolean> {
  return tx(sql, async (t) => {
    await t`SELECT pg_advisory_xact_lock(${SETUP_LOCK})`;
    const [u] = await t`SELECT is_admin FROM local_users WHERE id = ${localId}`;
    if (!u) return false;
    if (u.is_admin) await assertAnotherAdmin(t, localId);
    await t`DELETE FROM local_users WHERE id = ${localId}`;
    await t`DELETE FROM users WHERE id = ${appUserId(localId)}`;
    return true;
  });
}

/** The account when user name and password match, otherwise null (in comparable time). */
export async function checkCredentials(sql: Sql, username: string, password: string): Promise<LocalUser | null> {
  const [r] = typeof username === 'string' && username.length <= 200
    ? await sql`SELECT id, username, is_admin, created_at, password_hash FROM local_users WHERE lower(username) = lower(${username.trim().normalize('NFC')})`
    : [];
  if (!r || typeof password !== 'string' || password.length > PASSWORD_MAX) {
    await verifyDummy(typeof password === 'string' ? password.slice(0, PASSWORD_MAX) : '');
    return null;
  }
  return (await verifyPassword(password, r.password_hash as string)) ? toUser(r) : null;
}

// ---------------------------------------------------------------------------------------------
// sessions

export const SESSION_COOKIE = 'tastentier_session';
/** the expiry slides at most this often (no database write on every request) */
const TOUCH_AFTER_MS = 3_600_000;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(sql: Sql, localId: string, ttlMs: number): Promise<{ token: string; hash: string }> {
  const token = randomBytes(32).toString('base64url');
  const hash = hashToken(token);
  await sql`INSERT INTO local_sessions (token_hash, user_id, expires_at) VALUES (${hash}, ${localId}, now() + ${ttlMs / 1000} * interval '1 second')`;
  // sweep what has expired; cheap with the index
  await sql`DELETE FROM local_sessions WHERE expires_at < now()`;
  return { token, hash };
}

export interface SessionUser extends LocalUser {
  sessionHash: string;
  /** the expiry was pushed out by this call – send the cookie again */
  renewed: boolean;
}

export async function sessionUser(sql: Sql, token: string | undefined, ttlMs: number): Promise<SessionUser | null> {
  if (!token || token.length > 200) return null;
  const hash = hashToken(token);
  const [r] = await sql`
    SELECT u.id, u.username, u.is_admin, u.created_at, (now() - s.last_seen_at) > ${TOUCH_AFTER_MS / 1000} * interval '1 second' AS stale
    FROM local_sessions s JOIN local_users u ON u.id = s.user_id
    WHERE s.token_hash = ${hash} AND s.expires_at > now()`;
  if (!r) return null;
  if (r.stale) await sql`UPDATE local_sessions SET last_seen_at = now(), expires_at = now() + ${ttlMs / 1000} * interval '1 second' WHERE token_hash = ${hash}`;
  return { ...toUser(r), sessionHash: hash, renewed: !!r.stale };
}

export async function deleteSession(sql: Sql, token: string | undefined): Promise<void> {
  if (token && token.length <= 200) await sql`DELETE FROM local_sessions WHERE token_hash = ${hashToken(token)}`;
}

// ---------------------------------------------------------------------------------------------
// cookies

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

export function sessionCookie(token: string, opts: { secure: boolean; maxAgeMs: number }): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(opts.maxAgeMs / 1000)}${opts.secure ? '; Secure' : ''}`;
}

export function clearedCookie(opts: { secure: boolean }): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${opts.secure ? '; Secure' : ''}`;
}

// ---------------------------------------------------------------------------------------------
// rate limiting (in memory, per process)

/** Counts failures per key in a fixed window; `retryAfter` > 0 means blocked. */
export class RateLimiter {
  private hits = new Map<string, { n: number; resetAt: number }>();
  constructor(private max: number, private windowMs: number, private now: () => number = Date.now) {}

  /** seconds until the key may try again, 0 when it is not blocked */
  retryAfter(key: string): number {
    const h = this.hits.get(key);
    if (!h) return 0;
    const t = this.now();
    if (t >= h.resetAt) {
      this.hits.delete(key);
      return 0;
    }
    return h.n >= this.max ? Math.max(1, Math.ceil((h.resetAt - t) / 1000)) : 0;
  }

  fail(key: string): void {
    const t = this.now();
    const h = this.hits.get(key);
    if (!h || t >= h.resetAt) {
      if (this.hits.size > 10_000) this.sweep(t);
      this.hits.set(key, { n: 1, resetAt: t + this.windowMs });
    } else h.n++;
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  private sweep(t: number): void {
    for (const [k, h] of this.hits) if (t >= h.resetAt) this.hits.delete(k);
    // still full of live entries (flood of distinct keys): drop the oldest half
    if (this.hits.size > 10_000) [...this.hits.keys()].slice(0, 5000).forEach((k) => this.hits.delete(k));
  }
}
