import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/app';
import { defaultForwardAuth, defaultLocalAuth, type Config } from '../src/server/config';
import { connect, migrate, type Sql } from '../src/server/db';
import type { TeacherRunner } from '../src/server/teacher/agent';
import { getScore } from '../src/shared/curriculum';
import type { RawEvent } from '../src/shared/midi';
import { actionsToRaw, performNotes, type PerformOptions } from '../src/shared/perform';
import { measureCount, measureStart, selectNotes, type HandSel, type Score } from '../src/shared/score';

export const hasDb = !!process.env.DATABASE_URL;

export function testConfig(over: Partial<Config> = {}): Config {
  return {
    port: 0, databaseUrl: process.env.DATABASE_URL ?? '', logLevel: 'silent', devUser: null, oidcIssuer: null, oidcAudience: 'gateway-oidc',
    authInsecureDev: true, authMode: 'dev', forwardAuth: defaultForwardAuth(), localAuth: defaultLocalAuth(), teacherModel: 'test-model', teacherModelDeep: 'test-model-deep', teacherMode: 'aus', teacherMaxTurns: 12, teacherTimeoutMs: 60_000, teacherJobMaxTurns: 8, teacherReviewsPerDay: 3, sessionIdleMs: 20 * 60_000, sessionMinMs: 5 * 60_000, jobTickMs: 0, teacherJobAttempts: 3, teacherJobRetryMs: [2 * 60_000, 15 * 60_000], teacherJobRateLimitRetryMs: 60 * 60_000, teacherStub: false,
    webDir: null, ...over,
  };
}

/** Unsigned JWT as the tests' stand-in for the gateway token. */
export function fakeJwt(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64(claims)}.`;
}

export interface TestEnv {
  sql: Sql;
  app: FastifyInstance;
  close: () => Promise<void>;
}

export async function setupApp(over: Partial<Config> = {}, teacher?: TeacherRunner): Promise<TestEnv> {
  const sql = connect(process.env.DATABASE_URL!, 4);
  await migrate(sql);
  const app = await buildApp({ sql, config: testConfig(over), teacher });
  await app.ready();
  return { sql, app, close: async () => { await app.close(); await sql.end({ timeout: 2 }); } };
}

/**
 * A fresh user with the headers of their browser. The suite asserts the German texts, so the browser asks for
 * German by default (`lang: null` sends no Accept-Language at all, `'en'` an English one).
 */
export function newUser(prefix = 'user', lang: 'de' | 'en' | null = 'de') {
  const sub = `${prefix}-${randomUUID()}`;
  const headers: Record<string, string> = { authorization: `Bearer ${fakeJwt({ sub, preferred_username: `${prefix}-name` })}`, ...(lang ? { 'accept-language': lang === 'de' ? 'de-DE,de;q=0.9,en;q=0.5' : 'en-US,en;q=0.9' } : {}) };
  return { sub, headers };
}

export const today = () => new Date().toISOString().slice(0, 10);

export interface PlayOpts extends Partial<PerformOptions> {
  hands?: HandSel;
  fromMeasure?: number;
  toMeasure?: number;
  tempoPct?: number;
}

/** A complete attempt payload for a curriculum score, played by a perfect (or deliberately imperfect) robot. */
export function playPayload(scoreOrId: string | Score, opts: PlayOpts = {}) {
  const score = typeof scoreOrId === 'string' ? getScore(scoreOrId)! : scoreOrId;
  const tempoPct = opts.tempoPct ?? 100;
  const bpm = (score.tempo * tempoPct) / 100;
  const beatMs = 60_000 / bpm;
  const fromMeasure = opts.fromMeasure ?? 0;
  const toMeasure = opts.toMeasure ?? measureCount(score) - 1;
  const hands = opts.hands ?? 'both';
  const notes = selectNotes(score, { hands, fromMeasure, toMeasure });
  const events: RawEvent[] = actionsToRaw(performNotes(notes, { ...opts, beatMs, originBeat: measureStart(score, fromMeasure) }));
  return { clientId: randomUUID(), scoreId: score.id, mode: 'play' as const, hands, fromMeasure, toMeasure, tempoPct, bpm, durationMs: 60_000, events };
}

export function learnPayload(scoreId: string, wrongNotes = 0, opts: { hands?: HandSel; durationMs?: number } = {}) {
  const score = getScore(scoreId)!;
  const hands = opts.hands ?? 'both';
  const notes = selectNotes(score, { hands });
  const starts = new Set(notes.map((n) => n.start));
  return {
    clientId: randomUUID(), scoreId, mode: 'learn' as const, hands, fromMeasure: 0, toMeasure: measureCount(score) - 1, tempoPct: 100, bpm: score.tempo,
    durationMs: opts.durationMs ?? 45_000, events: [] as RawEvent[],
    learn: {
      finished: true, totalEvents: starts.size, totalNotes: notes.length, wrongNotes, wrongByMeasure: wrongNotes ? { '0': wrongNotes } : {}, troubleNotes: [],
      durationMs: 40_000, lowError: wrongNotes <= Math.max(1, Math.floor(notes.length * 0.06)), accuracy: notes.length / (notes.length + wrongNotes),
    },
  };
}
