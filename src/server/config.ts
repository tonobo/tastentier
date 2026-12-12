import type { TeacherMode } from '../shared/settings.js';
import { parseCidr } from './cidr.js';

export type AuthMode = 'oidc' | 'forward' | 'local' | 'dev';
export const AUTH_MODES: readonly AuthMode[] = ['oidc', 'forward', 'local', 'dev'];

/** AUTH_MODE=forward: a reverse proxy authenticates and passes the user in request headers. */
export interface ForwardAuthConfig {
  /** lower-case header names */
  userHeader: string;
  nameHeader: string;
  emailHeader: string;
  /** IPs/CIDRs of the proxies whose headers are trusted (TCP peer); required in forward mode */
  trustedProxies: string[];
  logoutUrl: string | null;
}

/** AUTH_MODE=local: user name + password, sessions in the database. */
export interface LocalAuthConfig {
  allowSignup: boolean;
  /** created as administrator on start while no local user exists */
  adminUser: string | null;
  adminPassword: string | null;
  /** `Secure` cookie attribute: true/false forced by COOKIE_SECURE, null = when the request came over https */
  cookieSecure: boolean | null;
  /** sliding session lifetime */
  sessionTtlMs: number;
  /**
   * IPs/CIDRs of reverse proxies in front of the app (TRUSTED_PROXIES): from these peers the client address for the
   * login rate limit is taken from X-Forwarded-For. Empty: the TCP peer is the client.
   */
  trustedProxies: string[];
}

export interface Config {
  port: number;
  databaseUrl: string;
  logLevel: string;
  devUser: string | null;
  oidcIssuer: string | null;
  /** null = do not check the audience */
  oidcAudience: string | null;
  authInsecureDev: boolean;
  authMode: AuthMode;
  forwardAuth: ForwardAuthConfig;
  localAuth: LocalAuthConfig;
  teacherModel: string;
  /** model for the weekly letter and the monthly checkpoint (deeper analysis, rare) */
  teacherModelDeep: string;
  teacherMode: TeacherMode;
  teacherMaxTurns: number;
  teacherTimeoutMs: number;
  /** background jobs (session review, weekly letter, checkpoint): turns per run */
  teacherJobMaxTurns: number;
  /** automatic session reviews per user and day */
  teacherReviewsPerDay: number;
  /** a session has ended when nothing was recorded for this long … */
  sessionIdleMs: number;
  /** … and is worth a review when it had at least this much active practice */
  sessionMinMs: number;
  /** how often the in-process scheduler looks for ended sessions and due jobs (0 = never) */
  jobTickMs: number;
  /** runs of the model per background job before the rules write the feedback (transient failures are retried) */
  teacherJobAttempts: number;
  /** wait before the 2nd, 3rd, … run after a transient failure (the last value repeats) */
  teacherJobRetryMs: number[];
  /** wait after the usage limit was reached (also keeps other jobs from trying meanwhile) */
  teacherJobRateLimitRetryMs: number;
  /** deterministic stand-in for the model (end-to-end tests) */
  teacherStub: boolean;
  /** chat runs show the teacher's (summarised) thinking; TEACHER_THINKING=0 turns thinking off */
  teacherThinking?: boolean;
  /** chat runs may search the web and read pages (WebSearch/WebFetch); TEACHER_WEB=0 turns that off */
  teacherWeb?: boolean;
  /** models the learner can choose in the chat (TEACHER_CHAT_MODELS, comma-separated; empty = the built-in list) */
  teacherChatModels?: string[];
  webDir: string | null;
}

export function teacherModeFromEnv(env: NodeJS.ProcessEnv): TeacherMode {
  // The Claude CLI prefers the API key when both are set, so the UI reports that one.
  if (env.ANTHROPIC_API_KEY) return 'api-key';
  if (env.CLAUDE_CODE_OAUTH_TOKEN) return 'abo';
  if (env.TEACHER_LOCAL_AUTH === '1' || env.TEACHER_STUB === '1') return 'lokal';
  return 'aus';
}

/**
 * AUTH_MODE, or the backwards compatible default: `oidc` when OIDC_ISSUER is set, `dev` when DEV_USER
 * (or the tests' AUTH_INSECURE_DEV=1) is set, otherwise `local`. Never an open instance by accident.
 */
export function authModeFromEnv(env: NodeJS.ProcessEnv): AuthMode {
  const raw = (env.AUTH_MODE ?? '').trim().toLowerCase();
  if (raw) {
    if (!(AUTH_MODES as readonly string[]).includes(raw)) throw new Error(`AUTH_MODE must be one of ${AUTH_MODES.join(', ')} (got "${env.AUTH_MODE}")`);
    return raw as AuthMode;
  }
  if (env.OIDC_ISSUER) return 'oidc';
  if (env.DEV_USER || env.AUTH_INSECURE_DEV === '1') return 'dev';
  return 'local';
}

/** Comma-separated minutes, e.g. "2,15" → milliseconds; invalid or empty → the default. */
export function minutesList(v: string | undefined, fallback: number[]): number[] {
  const xs = list(v).map(Number);
  return xs.length && xs.every((x) => Number.isFinite(x) && x >= 0) ? xs.map((x) => x * 60_000) : fallback.map((x) => x * 60_000);
}

const list = (v: string | undefined): string[] => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const flag = (v: string | undefined): boolean | null => {
  const x = (v ?? '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(x)) return true;
  if (['0', 'false', 'no', 'off'].includes(x)) return false;
  return null;
};

export function defaultForwardAuth(over: Partial<ForwardAuthConfig> = {}): ForwardAuthConfig {
  return { userHeader: 'x-authentik-username', nameHeader: 'x-authentik-name', emailHeader: 'x-authentik-email', trustedProxies: [], logoutUrl: null, ...over };
}

export function defaultLocalAuth(over: Partial<LocalAuthConfig> = {}): LocalAuthConfig {
  return { allowSignup: false, adminUser: null, adminPassword: null, cookieSecure: null, sessionTtlMs: 30 * 86_400_000, trustedProxies: [], ...over };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const aud = env.OIDC_AUDIENCE;
  const authMode = authModeFromEnv(env);
  const forwardAuth = defaultForwardAuth({
    userHeader: (env.FORWARD_AUTH_USER_HEADER || 'X-authentik-username').trim().toLowerCase(),
    nameHeader: (env.FORWARD_AUTH_NAME_HEADER || 'X-authentik-name').trim().toLowerCase(),
    emailHeader: (env.FORWARD_AUTH_EMAIL_HEADER || 'X-authentik-email').trim().toLowerCase(),
    trustedProxies: list(env.FORWARD_AUTH_TRUSTED_PROXIES),
    logoutUrl: env.FORWARD_AUTH_LOGOUT_URL || null,
  });
  if (authMode === 'oidc' && !env.OIDC_ISSUER) throw new Error('AUTH_MODE=oidc requires OIDC_ISSUER');
  if (authMode === 'forward') {
    // without the list every client could set the user header itself
    if (!forwardAuth.trustedProxies.length) throw new Error('AUTH_MODE=forward requires FORWARD_AUTH_TRUSTED_PROXIES (comma-separated IPs/CIDRs of the authenticating reverse proxy)');
    const bad = forwardAuth.trustedProxies.filter((c) => !parseCidr(c));
    if (bad.length) throw new Error(`FORWARD_AUTH_TRUSTED_PROXIES: not an IP address or CIDR: ${bad.join(', ')}`);
  }
  const sessionDays = Number(env.SESSION_TTL_DAYS ?? 30);
  const localAuth = defaultLocalAuth({
    allowSignup: flag(env.ALLOW_SIGNUP) === true,
    adminUser: env.LOCAL_ADMIN_USER?.trim() || null,
    adminPassword: env.LOCAL_ADMIN_PASSWORD || null,
    cookieSecure: flag(env.COOKIE_SECURE),
    sessionTtlMs: (Number.isFinite(sessionDays) && sessionDays > 0 ? sessionDays : 30) * 86_400_000,
    trustedProxies: list(env.TRUSTED_PROXIES),
  });
  const badProxies = localAuth.trustedProxies.filter((c) => !parseCidr(c));
  if (badProxies.length) throw new Error(`TRUSTED_PROXIES: not an IP address or CIDR: ${badProxies.join(', ')}`);
  return {
    port: Number(env.PORT ?? 8080),
    databaseUrl,
    logLevel: env.LOG_LEVEL ?? 'info',
    devUser: env.DEV_USER || null,
    oidcIssuer: env.OIDC_ISSUER || null,
    oidcAudience: aud === undefined ? 'gateway-oidc' : aud === '' || aud === '*' ? null : aud,
    authInsecureDev: env.AUTH_INSECURE_DEV === '1',
    authMode,
    forwardAuth,
    localAuth,
    teacherModel: env.TEACHER_MODEL || 'claude-sonnet-5-5',
    teacherModelDeep: env.TEACHER_MODEL_DEEP || env.TEACHER_MODEL || 'claude-sonnet-5-5',
    teacherMode: teacherModeFromEnv(env),
    teacherMaxTurns: Number(env.TEACHER_MAX_TURNS ?? 12),
    teacherTimeoutMs: Number(env.TEACHER_TIMEOUT_MS ?? 180_000),
    teacherJobMaxTurns: Number(env.TEACHER_JOB_MAX_TURNS ?? 8),
    teacherReviewsPerDay: Number(env.TEACHER_REVIEWS_PER_DAY ?? 3),
    sessionIdleMs: Number(env.TEACHER_SESSION_IDLE_MIN ?? 20) * 60_000,
    sessionMinMs: Number(env.TEACHER_SESSION_MIN_MIN ?? 5) * 60_000,
    jobTickMs: Number(env.TEACHER_TICK_SEC ?? 60) * 1000,
    teacherJobAttempts: Math.max(1, Math.floor(Number(env.TEACHER_JOB_ATTEMPTS ?? 3)) || 3),
    teacherJobRetryMs: minutesList(env.TEACHER_JOB_RETRY_MIN, [2, 15]),
    teacherJobRateLimitRetryMs: (Number(env.TEACHER_JOB_RATE_LIMIT_RETRY_MIN ?? 60) || 60) * 60_000,
    teacherStub: env.TEACHER_STUB === '1',
    teacherThinking: env.TEACHER_THINKING !== '0',
    teacherWeb: env.TEACHER_WEB !== '0',
    teacherChatModels: (env.TEACHER_CHAT_MODELS ?? '').split(',').map((m) => m.trim()).filter(Boolean),
    webDir: env.WEB_DIR || null,
  };
}
