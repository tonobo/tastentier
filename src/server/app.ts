import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { z, ZodError } from 'zod';
import { addDays, isDay } from '../shared/dates.js';
import { HAND_TONES } from '../shared/handTones.js';
import { DEFAULT_LANG, type Lang } from '../shared/i18n/core.js';
import { ScoreParseError } from '../shared/parser.js';
import type { AuthUser } from './auth.js';
import { bootstrapLocalAdmin, registerAuth } from './authRoutes.js';
import type { Config } from './config.js';
import type { Sql } from './db.js';
import * as store from './store.js';
import { HttpError, httpError } from './store.js';
import { requestLang, serverText } from './messages.js';
import * as adaptive from './adaptive.js';
import { registerTeacherRoutes } from './teacher/routes.js';
import { createTeacherRunner, type TeacherRunner } from './teacher/agent.js';
import { TeacherJobs } from './teacher/jobs.js';
import { chatModels } from './teacher/models.js';
import { ChatRuns } from './teacher/runs.js';
import { createStubRunner } from './teacher/stub.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser;
    /**
     * Language of the texts in the answer: the language of the user's settings, else Accept-Language, else
     * DEFAULT_LANG. Before the user is known (login, setup, 401) it is the Accept-Language header alone.
     */
    lang: Lang;
  }
  interface FastifyInstance {
    /** background jobs of the teacher (session review, weekly letter, checkpoint) */
    jobs: TeacherJobs;
    /** detached runs of the teacher chat */
    chat: ChatRuns;
  }
}

export interface AppDeps {
  sql: Sql;
  config: Config;
  /** injectable for tests */
  teacher?: TeacherRunner;
}

/**
 * Security headers of every answer (SPA and API). The app loads nothing from other origins: scripts, styles and
 * fonts are bundled (VexFlow's music font arrives as a data: URL), images are its own, data: and blob: (previews
 * of attachments) plus YouTube thumbnails; the only frame is the no-cookie YouTube player a video card embeds on request. Inline styles stay allowed: React and VexFlow set style attributes.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://img.youtube.com https://i.ytimg.com",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-src https://www.youtube-nocookie.com",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': CONTENT_SECURITY_POLICY,
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

/** Request log line without the query string: it can carry personal data (the file name of an attachment). */
function logRequest(req: FastifyRequest) {
  return { method: req.method, url: req.url.split('?')[0], host: req.host, remoteAddress: req.ip, remotePort: req.socket?.remotePort };
}

const daySchema = z.string().refine(isDay, 'expected a date as YYYY-MM-DD');

/** The client sends its local calendar day; accept it only close to the server's date. */
export function clientDay(req: FastifyRequest, value?: string): string {
  const raw = value ?? (req.query as Record<string, string | undefined>).day ?? (req.headers['x-local-day'] as string | undefined);
  const today = new Date().toISOString().slice(0, 10);
  if (raw && isDay(raw) && raw >= addDays(today, -1) && raw <= addDays(today, 1)) return raw;
  return today;
}

const rawEvent = z.tuple([z.number().min(-60_000).max(3_600_000), z.union([z.literal(0), z.literal(1), z.literal(2)]), z.number().int().min(0).max(127), z.number().int().min(0).max(127)]);

const attemptSchema = z.object({
  clientId: z.uuid(),
  scoreId: z.string().min(1).max(120),
  mode: z.enum(['learn', 'play']),
  hands: z.enum(['both', 'R', 'L']),
  fromMeasure: z.number().int().min(0).max(999),
  toMeasure: z.number().int().min(0).max(999),
  tempoPct: z.number().min(20).max(200),
  bpm: z.number().min(10).max(400),
  durationMs: z.number().min(0).max(3_600_000),
  day: daySchema.optional(),
  events: z.array(rawEvent).max(20_000),
  aids: z
    .object({
      noteNames: z.boolean(), keyHighlight: z.boolean(), metronome: z.boolean(),
      hintsShown: z.number().int().min(0).max(5000), hintDelayMs: z.number().min(0).max(60_000).nullable(),
    })
    .partial()
    .optional(),
  latencyMs: z.number().min(-200).max(500).optional(),
  learn: z
    .object({
      finished: z.boolean(),
      totalEvents: z.number().int().min(0),
      totalNotes: z.number().int().min(0),
      wrongNotes: z.number().int().min(0),
      wrongByMeasure: z.record(z.string(), z.number().int().min(0)),
      troubleNotes: z.array(z.number().int().min(0)).max(5000),
      durationMs: z.number().min(0),
      lowError: z.boolean(),
      accuracy: z.number().min(0).max(1),
      hintEvents: z.array(z.number().int().min(0).max(5000)).max(5000).optional(),
    })
    .optional(),
});

// an echo run ("Vor- und Nachspielen"): a practice record of its own, never an attempt (see store.recordEchoRun)
const echoRunSchema = z.object({
  clientId: z.uuid(),
  scoreId: z.string().min(1).max(120),
  hands: z.enum(['both', 'R', 'L']),
  fromMeasure: z.number().int().min(0).max(999),
  toMeasure: z.number().int().min(0).max(999),
  chunkBars: z.number().int().min(1).max(8),
  tempoPct: z.number().min(20).max(200),
  bpm: z.number().min(10).max(400),
  durationMs: z.number().min(0).max(3_600_000),
  day: daySchema.optional(),
  completed: z.boolean(),
  latencyMs: z.number().min(-200).max(500).optional(),
  chunks: z.array(z.object({ from: z.number().int().min(0).max(999), to: z.number().int().min(0).max(999), tries: z.number().int().min(0).max(50), right: z.boolean() })).max(500),
  finalEvents: z.array(rawEvent).max(20_000).optional(),
});

const pitchSchema = z.number().int().min(0).max(127);
const rangeSchema = z.tuple([pitchSchema, pitchSchema]);
const rhythmCellSchema = z.array(z.number().min(-8).max(8)).min(1).max(16);

const drillSchema = z.object({
  clientId: z.uuid(),
  kind: z.enum(['noten', 'rhythmus', 'intervalle', 'blattspiel', 'gehoer']),
  day: daySchema.optional(),
  durationMs: z.number().min(0).max(3_600_000),
  total: z.number().int().min(0).max(1000),
  correct: z.number().int().min(0).max(1000),
  reviews: z
    .array(z.object({
      cardId: z.string().max(40), correct: z.boolean(), rtMs: z.number().min(0).max(600_000), answered: pitchSchema.optional(),
      at: z.number().min(0).max(1e14).optional(),
    }))
    .max(1000)
    .optional(),
  items: z
    .array(z.object({
      itemId: z.string().min(1).max(80), group: z.string().max(40).optional(), correct: z.boolean(), rtMs: z.number().min(0).max(600_000).optional(),
      clef: z.enum(['treble', 'bass']).optional(), stage: z.number().int().min(0).max(50).optional(), expected: pitchSchema.optional(), answered: pitchSchema.optional(),
      at: z.number().min(0).max(1e14).optional(), detail: z.record(z.string(), z.unknown()).optional(),
    }))
    .max(200)
    .optional(),
  run: z
    .object({
      level: z.number().int().min(0).max(50).optional(),
      seed: z.number().int().min(0).max(0xffffffff).optional(),
      firstTry: z.boolean().optional(),
      params: z
        .object({
          seed: z.number().int().min(0).max(0xffffffff),
          hands: z.enum(['R', 'L', 'both']),
          range: z.object({ R: rangeSchema, L: rangeSchema }),
          difficulty: z.number().int().min(0).max(50),
          maxLeap: z.union([z.literal(1), z.literal(2)]).optional(),
          focusNotes: z.array(pitchSchema).max(24).optional(),
          focusRhythms: z.array(rhythmCellSchema).max(12).optional(),
          measures: z.number().int().min(1).max(16).optional(),
          timeSig: z.tuple([z.number().int().min(2).max(6), z.literal(4)]).optional(),
          keySig: z.number().int().min(-7).max(7).optional(),
          tempo: z.number().min(30).max(200).optional(),
        })
        .optional(),
      events: z.array(rawEvent).max(5000),
    })
    .optional(),
  detail: z.record(z.string(), z.unknown()).optional(),
});

const settingsSchema = z
  .object({
    language: z.enum(['de', 'en']).nullable(),
    naming: z.enum(['de', 'en']),
    dailyMinutes: z.number().int().min(10).max(60),
    weeklyGoal: z.number().int().min(1).max(7),
    latencyMs: z.number().min(-200).max(500),
    calibratedAt: z.string().max(40).nullable(),
    output: z.enum(['audio', 'midi']),
    midiOutChannel: z.number().int().min(1).max(16),
    metronomeVolume: z.number().min(0).max(1),
    bossId: z.string().max(120).nullable(),
    autoWeekly: z.boolean(),
    autoReview: z.boolean(),
    goals: z.string().max(2000),
    name: z.string().trim().max(60),
    instrumentLow: z.number().int().min(0).max(127),
    instrumentHigh: z.number().int().min(0).max(127),
    velocityMode: z.enum(['auto', 'on', 'off']),
    velocityDetected: z.enum(['sensitive', 'fixed']).nullable(),
    pedalMode: z.enum(['auto', 'on', 'off']),
    mascotMotion: z.enum(['full', 'reduced', 'off']),
    welcomeDone: z.boolean(),
    showHands: z.boolean(),
    handTone: z.enum(HAND_TONES),
    hands3d: z.boolean(),
    pianoNav: z.boolean(),
  })
  .partial()
  .strict();

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { sql, config } = deps;
  const app = Fastify({
    logger: config.logLevel === 'silent' ? false : { level: config.logLevel, serializers: { req: logRequest } },
    bodyLimit: 4 * 1024 * 1024,
  });

  await bootstrapLocalAdmin(sql, config, app.log);
  const teacher = deps.teacher ?? (config.teacherStub ? createStubRunner(sql) : createTeacherRunner(sql, config));
  const jobs = new TeacherJobs(sql, teacher, config, app.log);
  app.decorate('jobs', jobs);
  // detached chat runs share the learner lock with the jobs (one model run per learner)
  const models = chatModels(config);
  const chat = new ChatRuns(sql, teacher, jobs.locks, app.log, { maxTurns: config.teacherMaxTurns, models: models.models.map((m) => m.id), defaultModel: models.default });
  app.decorate('chat', chat);
  app.addHook('onClose', async () => {
    await chat.close();
    await jobs.close();
  });

  app.addHook('onSend', async (_req, reply, payload) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!reply.hasHeader(k)) reply.header(k, v);
    return payload;
  });

  app.decorateRequest('lang', DEFAULT_LANG);
  app.addHook('onRequest', async (req) => {
    req.lang = requestLang(null, req.headers['accept-language']);
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'validation', message: serverText(req.lang, 'invalidInput'), details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    }
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.localized(req.lang) });
    if (err instanceof ScoreParseError) return reply.code(400).send({ error: 'score_parse', message: err.localized(req.lang) });
    if ((err as { code?: string }).code === 'FST_ERR_CTP_BODY_TOO_LARGE' && req.url.startsWith('/api/teacher/attachments')) {
      return reply.code(413).send({ error: 'attachment_too_large', message: serverText(req.lang, 'attachmentTooLarge') });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return reply.code(status).send({ error: 'bad_request', message: serverText(req.lang, 'invalidRequest') });
    req.log.error({ err }, 'request failed');
    return reply.code(500).send({ error: 'internal', message: serverText(req.lang, 'internalError') });
  });

  app.get('/healthz', { logLevel: 'warn' }, async () => ({ ok: true }));
  app.get('/readyz', { logLevel: 'warn' }, async (_req, reply) => {
    try {
      await sql`SELECT 1`;
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false, error: 'database_unavailable' });
    }
  });

  await app.register(async (api) => {
    api.decorateRequest('user', null as unknown as AuthUser);
    // AUTH_MODE: the hook that authenticates every request, /api/auth/info and the local-account endpoints
    registerAuth(api, { sql, config, log: app.log });

    api.get('/state', async (req) => {
      const day = clientDay(req);
      const state = await store.getState(sql, req.user.id, day, req.lang);
      // proactive teacher: the weekly letter on the first visit of a week, the checkpoint once its tasks are done
      const userId = req.user.id;
      jobs.background(() => jobs.onAppOpen(userId, day));
      jobs.background(() => jobs.checkpoint(userId, day, { onlyWhenComplete: true }));
      return state;
    });

    api.put('/settings', async (req) => {
      const patch = settingsSchema.parse(req.body);
      if (patch.bossId && !(await store.resolveScore(sql, req.user.id, patch.bossId))) throw httpError(400, 'validation', 'unknownScore');
      const before = patch.language !== undefined ? await store.settingsLanguage(sql, req.user.id) : undefined;
      const settings = await store.updateSettings(sql, req.user.id, patch);
      if (patch.language !== undefined) req.lang = requestLang(patch.language, req.headers['accept-language']);
      // stored texts follow the language: a plan nobody has started yet is written again (the learner profile
      // notices the change by itself, see adaptive.ensureProfile)
      if (patch.language !== undefined && req.lang !== requestLang(before, req.headers['accept-language'])) await adaptive.refreshUntouchedPlan(sql, req.user.id, clientDay(req), req.lang);
      const newMilestones = patch.calibratedAt ? await store.checkMilestones(sql, req.user.id, clientDay(req), req.lang) : [];
      return { settings, newMilestones };
    });

    api.post('/attempts', async (req) => {
      const body = attemptSchema.parse(req.body);
      return store.recordAttempt(sql, req.user.id, { ...body, day: clientDay(req, body.day), lang: req.lang });
    });

    api.get('/attempts', async (req) => {
      const q = z.object({ scoreId: z.string().max(120).optional(), limit: z.coerce.number().int().min(1).max(200).optional() }).parse(req.query);
      return { attempts: await store.listAttempts(sql, req.user.id, q) };
    });

    api.get('/attempts/:id', async (req) => {
      const a = await store.getAttempt(sql, req.user.id, (req.params as { id: string }).id);
      if (!a) throw httpError(404, 'not_found', 'attemptNotFound');
      return a;
    });

    api.post('/echo-runs', async (req) => {
      const body = echoRunSchema.parse(req.body);
      return store.recordEchoRun(sql, req.user.id, { ...body, day: clientDay(req, body.day), lang: req.lang });
    });

    api.get('/echo-runs', async (req) => {
      const q = z.object({ scoreId: z.string().max(120).optional(), limit: z.coerce.number().int().min(1).max(200).optional() }).parse(req.query);
      return { runs: await store.listEchoRuns(sql, req.user.id, q) };
    });

    // "one step back" on the tempo ladder
    api.post('/pieces/:id/step-back', async (req) => ({ progress: await store.stepBackPiece(sql, req.user.id, (req.params as { id: string }).id, clientDay(req), req.lang) }));

    // active time on lesson, trainer and practice pages that no attempt or drill reported
    api.post('/practice-time', async (req, reply) => {
      const { seconds } = z.object({ seconds: z.number().min(0).max(300) }).parse(req.body);
      await store.addActiveTime(sql, req.user.id, clientDay(req), seconds);
      return reply.code(204).send();
    });

    api.get('/srs', async (req) => {
      const cards = await store.getCards(sql, req.user.id);
      return { cards: [...cards.values()] };
    });

    api.post('/drills', async (req) => {
      const body = drillSchema.parse(req.body);
      return store.recordDrill(sql, req.user.id, { ...body, day: clientDay(req, body.day), lang: req.lang });
    });

    // per-item trainer data, aggregated: weak notes, response-time trend, rhythm weaknesses …
    api.get('/trainer/insights', async (req) => {
      const days = Math.min(365, Math.max(1, Number((req.query as Record<string, string | undefined>).days ?? 28) || 28));
      return store.getTrainerInsights(sql, req.user.id, { sinceDay: addDays(clientDay(req), -(days - 1)) });
    });

    // the plan is generated with the directives of the learner model and of the teacher
    api.get('/plan', async (req) => adaptive.getOrCreatePlan(sql, req.user.id, clientDay(req), req.lang));
    api.post('/plan/regenerate', async (req) => adaptive.regeneratePlan(sql, req.user.id, clientDay(req), req.lang));
    api.put('/plan/items/:id', async (req) => {
      const { done } = z.object({ done: z.boolean() }).parse(req.body);
      return store.setPlanItemDone(sql, req.user.id, clientDay(req), (req.params as { id: string }).id, done);
    });

    api.put('/lessons/:id', async (req) => {
      const patch = z.object({ completed: z.boolean().optional(), opened: z.boolean().optional(), checklist: z.array(z.number().int().min(0).max(50)).max(50).optional() }).parse(req.body);
      return store.setLesson(sql, req.user.id, (req.params as { id: string }).id, patch, clientDay(req));
    });

    api.get('/scores', async (req) => ({ scores: await store.listCustomScores(sql, req.user.id) }));
    api.post('/scores', async (req, reply) => {
      const body = z.object({ title: z.string().trim().min(1).max(120), source: z.string().min(1).max(20_000) }).parse(req.body);
      const created = await store.createCustomScore(sql, req.user.id, { ...body, origin: 'user', lang: req.lang });
      return reply.code(201).send(created);
    });
    api.delete('/scores/:id', async (req, reply) => {
      const ok = await store.deleteCustomScore(sql, req.user.id, (req.params as { id: string }).id);
      if (!ok) throw httpError(404, 'not_found', 'scoreNotFound');
      return reply.code(204).send();
    });

    api.get('/stats', async (req) => store.getStatistics(sql, req.user.id, clientDay(req), req.lang));

    api.post('/client-log', { bodyLimit: 16_384 }, async (req, reply) => {
      const b = z.object({
        kind: z.string().max(40), message: z.string().max(1000), stack: z.string().max(4000).optional(),
        extra: z.string().max(2000).optional(), url: z.string().max(500).optional(), userAgent: z.string().max(400).optional(),
      }).parse(req.body);
      req.log.warn({ client: b }, 'client error');
      return reply.code(204).send();
    });

    // images for the teacher chat arrive as raw bodies (see POST /teacher/attachments)
    api.addContentTypeParser(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/octet-stream'], { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    registerTeacherRoutes(api, { sql, teacher, jobs, chat, models });

    api.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not_found', message: serverText(req.lang, 'unknownEndpoint') }));
  }, { prefix: '/api' });

  // static SPA with history fallback
  const here = path.dirname(fileURLToPath(import.meta.url));
  const webDir = config.webDir ?? [path.join(here, '../web'), path.join(here, '../../dist/web')].find((d) => existsSync(path.join(d, 'index.html')));
  if (webDir && existsSync(path.join(webDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: path.resolve(webDir),
      wildcard: false,
      logLevel: 'warn',
      setHeaders: (res, file) => {
        if (file.includes(`${path.sep}assets${path.sep}`)) res.header('cache-control', 'public, max-age=31536000, immutable');
        else res.header('cache-control', 'no-cache');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.method !== 'GET' || req.url.startsWith('/api/') || /\.[a-z0-9]{2,5}($|\?)/i.test(req.url)) {
        return reply.code(404).send({ error: 'not_found', message: serverText(req.lang, 'notFound') });
      }
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not_found', message: serverText(req.lang, 'notFound') }));
  }

  return app;
}
