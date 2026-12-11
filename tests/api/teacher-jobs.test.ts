// Durable background jobs of the teacher against PostgreSQL: retries after transient failures of the model,
// exactly one rule-based fallback, takeover of runs whose process died, several replicas on one database, and
// one model run per learner across the chat and the jobs.

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { hasDb, learnPayload, newUser, playPayload, setupApp, testConfig, today, type TestEnv } from '../helpers';
import { connect, type Sql } from '../../src/server/db';
import { teacherError, toolContext, type TeacherRunInput, type TeacherRunner, type TeacherRunResult } from '../../src/server/teacher/agent';
import { TeacherJobs } from '../../src/server/teacher/jobs';
import { callTeacherTool } from '../../src/server/teacher/tools';
import { UserLocks } from '../../src/server/teacher/userLock';

type User = ReturnType<typeof newUser>;
type Behaviour = (input: TeacherRunInput, sql: Sql) => Promise<TeacherRunResult>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The teacher writes its feedback through the tool, like the real one. */
const writes = (title = 'Vom Lehrer'): Behaviour => async (input, sql) => {
  await callTeacherTool('give_feedback', { title, body: 'Takt 3 mit der linken Hand zuerst allein üben, langsam und laut zählen.' }, toolContext(sql, input));
  return { text: 'ok', tools: ['give_feedback'], turns: 2 };
};
const fails = (code: Parameters<typeof teacherError>[0]): Behaviour => async () => {
  throw teacherError(code);
};
/** Fails `n` times with `code`, then writes. */
const failsTimes = (n: number, code: Parameters<typeof teacherError>[0]): Behaviour => {
  let left = n;
  return async (input, sql) => {
    if (left-- > 0) throw teacherError(code);
    return writes()(input, sql);
  };
};

describe.skipIf(!hasDb)('durable teacher jobs', () => {
  let env: TestEnv;
  /** behaviour of the fake model per learner (default: it writes) */
  const behaviour = new Map<string, Behaviour>();
  const runs: TeacherRunInput[] = [];
  const makeRunner = (sql: () => Sql): TeacherRunner => ({
    mode: 'api-key',
    model: 'fake',
    async run(input) {
      runs.push(input);
      return (behaviour.get(input.userId) ?? writes())(input, sql());
    },
  });
  const runner = makeRunner(() => env.sql);
  const runsOf = (u: User) => runs.filter((r) => r.userId === u.sub).length;
  const get = async (u: User, url: string) => (await env.app.inject({ method: 'GET', url: `/api${url}`, headers: u.headers })).json();
  const post = (u: User, url: string, payload?: unknown) => env.app.inject({ method: 'POST', url: `/api${url}`, headers: u.headers, payload: payload as never });
  const later = (minutes: number, jobs = env.app.jobs) => jobs.setClock(() => new Date(Date.now() + minutes * 60_000));
  const jobsOf = async (u: User) => env.sql`SELECT id, status, source, attempts, error_code, locked_by FROM teacher_jobs WHERE user_id = ${u.sub} ORDER BY id`;
  const feedbackOf = async (u: User) => (await get(u, '/feedback')).feedback as { source: string; title: string }[];
  /** A finished session of nine minutes, recorded now. */
  const practise = async (u: User) => {
    await env.app.inject({ method: 'PUT', url: '/api/settings', headers: u.headers, payload: { language: 'de' } });
    await post(u, '/attempts', learnPayload('u4-haenschen'));
    for (let i = 0; i < 4; i++) expect((await post(u, '/attempts', { ...playPayload('u4-haenschen', { tempoPct: 60 }), durationMs: 120_000 })).statusCode).toBe(200);
  };
  const users: User[] = [];
  const user = (prefix: string) => {
    const u = newUser(prefix);
    users.push(u);
    return u;
  };

  beforeAll(async () => {
    env = await setupApp({ teacherMode: 'api-key' }, runner);
  });
  afterEach(async () => {
    behaviour.clear();
    runs.length = 0;
    env.app.jobs.setClock(() => new Date());
    // nothing of this file may be left for a later tick (of this or another test file)
    if (users.length) await env.sql`UPDATE teacher_jobs SET status = 'failed', locked_by = NULL, locked_until = NULL WHERE user_id IN ${env.sql(users.map((u) => u.sub))} AND status NOT IN ('done', 'failed')`;
  });
  afterAll(async () => {
    await env?.close();
  });

  it('a transient failure is tried again later; the teacher then writes, and the rules never do', async () => {
    const u = user('retry');
    await practise(u);
    behaviour.set(u.sub, failsTimes(1, 'timeout'));
    later(25);
    await env.app.jobs.tick();
    // nothing from the rules yet – the learner sees that the teacher will try again
    expect(await feedbackOf(u)).toEqual([]);
    const status = (await get(u, '/teacher/status')).auto;
    expect(status).toMatchObject({ running: false, last: { status: 'retry', errorCode: 'timeout', attempts: 1, maxAttempts: 3, message: expect.stringContaining('noch einmal') }, retry: { kind: 'session', attempts: 1, interim: false } });
    const next = Date.parse(status.retry.nextRunAt) - Date.now();
    expect(next).toBeGreaterThan(26 * 60_000);
    expect(next).toBeLessThan(28 * 60_000);
    // not before it is due
    later(26);
    await env.app.jobs.tick();
    expect(runsOf(u)).toBe(1);
    later(28);
    await env.app.jobs.tick();
    expect(runsOf(u)).toBe(2);
    expect((await feedbackOf(u)).map((f) => [f.source, f.title])).toEqual([['teacher', 'Vom Lehrer']]);
    expect((await jobsOf(u)).map((j) => [j.status, j.source, j.attempts, j.error_code, j.locked_by])).toEqual([['done', 'teacher', 2, null, null]]);
    expect((await get(u, '/teacher/status')).auto).toMatchObject({ retry: null, last: { status: 'done', source: 'teacher', errorCode: null, message: null } });
    // done is done
    later(120);
    await env.app.jobs.tick();
    expect(runsOf(u)).toBe(2);
  });

  it('after the last failed run the rules write exactly one feedback', async () => {
    const u = user('final');
    await practise(u);
    behaviour.set(u.sub, fails('unavailable'));
    later(25);
    await env.app.jobs.tick();
    later(28);
    await env.app.jobs.tick();
    expect((await jobsOf(u)).map((j) => [j.status, j.attempts])).toEqual([['retry', 2]]);
    expect(await feedbackOf(u)).toEqual([]);
    // the second wait is longer (15 minutes)
    later(40);
    await env.app.jobs.tick();
    expect(runsOf(u)).toBe(2);
    later(44);
    await env.app.jobs.tick();
    expect(runsOf(u)).toBe(3);
    expect((await feedbackOf(u)).map((f) => f.source)).toEqual(['auto']);
    expect((await jobsOf(u)).map((j) => [j.status, j.source, j.attempts, j.error_code])).toEqual([['failed', 'auto', 3, 'unavailable']]);
    expect((await get(u, '/teacher/status')).auto).toMatchObject({ retry: null, last: { status: 'failed', source: 'auto', message: expect.stringContaining('automatischen Auswertung') } });
    later(300);
    await env.app.jobs.tick();
    expect(runsOf(u)).toBe(3);
    expect(await feedbackOf(u)).toHaveLength(1);
  });

  it('an explicit request that keeps failing has the interim feedback of the rules – once', async () => {
    const u = user('explicit');
    await practise(u);
    behaviour.set(u.sub, fails('busy'));
    expect((await post(u, '/session/end')).json()).toEqual({ status: 'started' });
    await env.app.jobs.idle();
    expect((await feedbackOf(u)).map((f) => f.source)).toEqual(['auto']);
    for (const m of [3, 20]) {
      later(m);
      await env.app.jobs.tick();
    }
    expect(runsOf(u)).toBe(3);
    expect((await feedbackOf(u)).map((f) => f.source)).toEqual(['auto']);
    expect((await jobsOf(u)).map((j) => [j.status, j.source, j.attempts])).toEqual([['failed', 'auto', 3]]);
  });

  it('a run whose process died is taken over once its lease has run out – a live one is not', async () => {
    const u = user('crash');
    await practise(u);
    const session = (await env.app.jobs.lastSession(u.sub))!;
    const payload = { session: { attemptIds: session.attemptIds, drillIds: session.drillIds, minutes: session.minutes } };
    const insert = (key: string, until: string, attempts = 1) => env.sql`
      INSERT INTO teacher_jobs (user_id, kind, job_key, day, trigger, status, attempts, payload, locked_by, locked_until)
      VALUES (${u.sub}, 'session', ${key}, ${today()}, 'idle', 'running', ${attempts}, ${env.sql.json(payload)}, 'dead-pod', now() + ${until}::interval) RETURNING id`;
    await insert('k-live', '5 minutes');
    await insert('k-dead', '-1 minute');
    await env.app.jobs.tick();
    expect(runsOf(u)).toBe(1);
    expect((await jobsOf(u)).map((j) => [j.status, j.attempts, j.locked_by])).toEqual([['running', 1, 'dead-pod'], ['done', 2, null]]);
    expect((await get(u, '/teacher/status')).auto.running).toBe(true);
    // a job that died on every run is not tried a fourth time: the rules answer
    await env.sql`DELETE FROM teacher_jobs WHERE user_id = ${u.sub} AND job_key = 'k-live'`;
    await insert('k-dead-thrice', '-1 minute', 3);
    await env.app.jobs.tick();
    expect(runsOf(u)).toBe(1);
    const [job] = await env.sql`SELECT status, source, attempts FROM teacher_jobs WHERE user_id = ${u.sub} AND job_key = 'k-dead-thrice'`;
    expect(job).toMatchObject({ status: 'failed', source: 'auto', attempts: 4 });
    expect((await feedbackOf(u)).map((f) => f.source).sort()).toEqual(['auto', 'teacher']);
  });

  it('two replicas on one database never run a job twice nor two model runs of one learner at once', async () => {
    const sqlB = connect(process.env.DATABASE_URL!, 4);
    // the four retries count as session reviews of the day as well
    const config = testConfig({ teacherMode: 'api-key', teacherReviewsPerDay: 10 });
    let inFlight = new Map<string, number>();
    let maxPerUser = 0;
    const perJob = new Map<string, number>();
    const us = [user('rep1'), user('rep2')];
    const slow = (sql: () => Sql): TeacherRunner => {
      const inner = makeRunner(sql);
      return {
        mode: 'api-key', model: 'fake',
        async run(input) {
          // other learners of the test database may have a session due as well
          if (!us.some((u) => u.sub === input.userId)) return inner.run(input);
          perJob.set(input.jobId!, (perJob.get(input.jobId!) ?? 0) + 1);
          inFlight.set(input.userId, (inFlight.get(input.userId) ?? 0) + 1);
          maxPerUser = Math.max(maxPerUser, inFlight.get(input.userId)!);
          try {
            await sleep(60);
            return await inner.run(input);
          } finally {
            inFlight.set(input.userId, inFlight.get(input.userId)! - 1);
          }
        },
      };
    };
    const a = new TeacherJobs(env.sql, slow(() => env.sql), config, undefined, { instanceId: 'replica-a' });
    const b = new TeacherJobs(sqlB, slow(() => sqlB), config, undefined, { instanceId: 'replica-b' });
    try {
      for (const u of us) await practise(u);
      // per learner: the session (found by both schedulers) and four due retries
      for (const u of us) {
        const session = (await a.lastSession(u.sub))!;
        const payload = { session: { attemptIds: session.attemptIds, drillIds: session.drillIds, minutes: session.minutes } };
        for (let i = 0; i < 4; i++) {
          await env.sql`INSERT INTO teacher_jobs (user_id, kind, job_key, day, trigger, status, attempts, payload, next_run_at) VALUES (${u.sub}, 'session', ${'r' + i}, ${today()}, 'idle', 'retry', 1, ${env.sql.json(payload)}, now() - interval '1 minute')`;
        }
      }
      inFlight = new Map();
      for (let round = 0; round < 12; round++) {
        later(25 + round * 2, a);
        later(25 + round * 2, b);
        await Promise.all([a.tick(), b.tick(), a.tick(), b.tick()]);
        const open = await env.sql`SELECT count(*)::int AS n FROM teacher_jobs WHERE user_id IN ${env.sql(us.map((u) => u.sub))} AND status NOT IN ('done', 'failed')`;
        if (open[0].n === 0) break;
      }
      const jobs = await env.sql`SELECT id, job_key, status, source, attempts, locked_by FROM teacher_jobs WHERE user_id IN ${env.sql(us.map((u) => u.sub))}`;
      expect(jobs).toHaveLength(10);
      // each job ran once: the found session in its first run, the retries in their second (waiting for the learner does not count)
      expect(jobs.map((j) => [j.status, j.source, j.attempts, j.locked_by])).toEqual(jobs.map((j) => ['done', 'teacher', String(j.job_key).startsWith('r') ? 2 : 1, null]));
      expect(perJob.size).toBe(10);
      expect([...perJob.values()].every((n) => n === 1)).toBe(true);
      expect(maxPerUser).toBe(1);
      for (const u of us) expect(await feedbackOf(u)).toHaveLength(5);
    } finally {
      await a.close();
      await b.close();
      await sqlB.end({ timeout: 2 });
    }
  });

  it('a chat message queues while a job holds the learner and runs right after it – and a job waits while the chat (of another replica) does', async () => {
    const u = user('chatjob');
    await practise(u);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    behaviour.set(u.sub, async (input, sql) => {
      if (input.jobId) await gate;
      return input.jobId ? writes()(input, sql) : { text: 'Hallo!', tools: [], turns: 1 };
    });
    const thread = (await post(u, '/teacher/threads', {})).json().thread;
    const chat = async () => {
      const res = await post(u, `/teacher/threads/${thread.id}/messages`, { kind: 'chat', message: 'Hallo' });
      expect(res.statusCode).toBe(202);
      return res.json().run.id as string;
    };
    const statusOf = async (id: string) => (await get(u, `/teacher/runs/${id}`)).run.status;
    expect((await post(u, '/session/end')).json()).toEqual({ status: 'started' });
    for (let i = 0; i < 50 && !env.app.jobs.locks.holds(u.sub); i++) await sleep(10);
    expect(env.app.jobs.locks.holds(u.sub)).toBe(true);
    // the job holds the learner: the message is queued, not refused
    const queued = await chat();
    await sleep(300);
    expect(await statusOf(queued)).toBe('queued');
    open();
    await env.app.jobs.idle();
    await env.app.chat.idle();
    expect(await statusOf(queued)).toBe('done');
    expect(env.app.jobs.locks.holds(u.sub)).toBe(false);

    // another replica holds the learner (its chat runs): the chat here waits, a job here waits as well
    const sqlB = connect(process.env.DATABASE_URL!, 2);
    const other = new UserLocks(sqlB);
    try {
      const release = (await other.tryAcquire(u.sub))!;
      expect(release).toBeTypeOf('function');
      const waiting = await chat();
      await sleep(300);
      expect(await statusOf(waiting)).toBe('queued');
      const res = await post(u, '/attempts', { ...playPayload('u4-haenschen', { tempoPct: 60 }), durationMs: 400_000 });
      await env.sql`UPDATE attempts SET created_at = now() + interval '30 minutes' WHERE id = ${res.json().attemptId}`;
      const before = runsOf(u);
      later(55);
      await env.app.jobs.tick();
      expect(runsOf(u)).toBe(before);
      const [job] = await env.sql`SELECT status, attempts FROM teacher_jobs WHERE user_id = ${u.sub} ORDER BY id DESC LIMIT 1`;
      expect(job).toMatchObject({ status: 'retry', attempts: 0 });
      expect(await feedbackOf(u)).toHaveLength(1);
      await release();
      // the queued chat gets the lock first, then the job
      await env.app.chat.idle();
      expect(await statusOf(waiting)).toBe('done');
      expect(runsOf(u)).toBe(before + 1);
      later(57);
      await env.app.jobs.tick();
      expect(runsOf(u)).toBe(before + 2);
      expect((await feedbackOf(u)).map((f) => f.source)).toEqual(['teacher', 'teacher']);
    } finally {
      await other.close();
      await sqlB.end({ timeout: 2 });
    }
  });

  it('the lock of the chat is released when the run fails or is stopped – a client going away does not stop it', async () => {
    const u = user('chatfail');
    behaviour.set(u.sub, fails('timeout'));
    const res = await post(u, '/teacher/run', { kind: 'chat', message: 'Hallo' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('event: error');
    expect(env.app.jobs.locks.holds(u.sub)).toBe(false);
    let aborted = false;
    behaviour.set(u.sub, async (input) => {
      await new Promise<void>((resolve) => input.signal?.addEventListener('abort', () => resolve()));
      aborted = true;
      throw teacherError('timeout');
    });
    const address = await env.app.listen({ port: 0, host: '127.0.0.1' });
    const abort = new AbortController();
    const started = fetch(`${address}/api/teacher/run`, {
      method: 'POST', headers: { ...u.headers, 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'chat', message: 'Hallo' }), signal: abort.signal,
    }).then((r) => r.text()).catch(() => null);
    for (let i = 0; i < 500 && !env.app.jobs.locks.holds(u.sub); i++) await sleep(10);
    expect(env.app.jobs.locks.holds(u.sub)).toBe(true);
    abort.abort();
    await started;
    // the run is detached from the request: it keeps the lock and goes on
    await sleep(200);
    expect(aborted).toBe(false);
    expect(env.app.jobs.locks.holds(u.sub)).toBe(true);
    const [active] = (await get(u, '/teacher/runs')).runs;
    expect(active).toMatchObject({ status: 'running' });
    expect((await post(u, `/teacher/runs/${active.id}/stop`)).statusCode).toBe(200);
    await env.app.chat.idle();
    expect(aborted).toBe(true);
    expect(env.app.jobs.locks.holds(u.sub)).toBe(false);
    expect((await get(u, `/teacher/runs/${active.id}`)).run.status).toBe('stopped');
  });
});
