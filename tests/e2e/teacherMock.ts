// A stand-in for the teacher chat endpoints (threads, runs, event streams), served through Playwright routing.
// It lets the E2E tests drive the chat UI deterministically – hold a run mid-answer, queue behind it, stop it,
// reload in between – independent of the server's own engine. The event stream is answered per connection
// with the events after `after=`, then closed (the client reconnects, exactly as after a dropped connection);
// when nothing is new the request waits for the next event (long poll).

import type { BrowserContext, Route } from 'playwright-core';
import type { ChatAttachment, ChatBlock, ChatKind, ChatMessage, ChatModels, ChatThread, RunEvent } from '../../src/shared/teacherChat';

type Body<E> = E extends unknown ? Omit<E, 'seq' | 'runId'> : never;
export type Step = Body<RunEvent> | { type: 'hold' } | { type: 'wait'; ms: number };

interface MockRun {
  id: string;
  threadId: string;
  user: ChatMessage;
  events: RunEvent[];
  status: 'queued' | 'running' | 'done' | 'error' | 'stopped';
  blocks: ChatBlock[];
  waiters: (() => void)[];
  release?: () => void;
  model?: string;
}

const now = () => new Date().toISOString();

export class TeacherMock {
  threads: ChatThread[] = [];
  messages = new Map<string, ChatMessage[]>();
  runs = new Map<string, MockRun>();
  /** what the teacher does for a message; default: a short answer with one tool card and a widget */
  script: (kind: ChatKind, text: string, ctx: { images: number; model: string }) => Step[] = defaultScript;
  /** GET /teacher/models (null: the endpoint answers 404) */
  models: ChatModels | null = MODELS;
  uploads = new Map<string, { att: ChatAttachment; body: Buffer }>();
  requests: { method: string; path: string; body?: unknown }[] = [];
  private n = 0;

  /** ids start with `prefix`, so several mocks in one browser profile never share a thread id */
  constructor(private prefix = `mock${Math.random().toString(36).slice(2, 7)}-`) {}

  private id(kind: string) {
    return `${this.prefix}${kind}${++this.n}`;
  }

  seedThread(title: string, msgs: { role: 'user' | 'assistant'; text: string }[] = [], extra: Partial<ChatThread> = {}): ChatThread {
    const th: ChatThread = { id: this.id('th'), title, createdAt: now(), updatedAt: new Date(Date.now() - this.threads.length * 60_000).toISOString(), archived: false, activeRunId: null, model: null, effort: null, ...extra };
    this.threads.push(th);
    this.messages.set(th.id, msgs.map((m) => this.msg(th.id, m.role, 'chat', m.text, m.role === 'assistant' ? [{ type: 'text', text: m.text }] : [])));
    return th;
  }

  /** release a run that is waiting at a `hold` step */
  release(runId?: string) {
    const run = runId ? this.runs.get(runId) : [...this.runs.values()].find((r) => r.release);
    const go = run?.release;
    if (!go) {
      // not at its hold yet: let the next hold pass
      this.credits++;
      return;
    }
    run.release = undefined;
    go();
  }
  private credits = 0;

  runOf(text: string): MockRun | undefined {
    return [...this.runs.values()].find((r) => r.user.content === text);
  }

  async install(context: BrowserContext) {
    await context.route((url) => /\/api\/teacher\/(threads|runs|models|attachments)(\/|$|\?)/.test(url.pathname), (route) => this.handle(route));
  }

  private msg(threadId: string, role: 'user' | 'assistant', kind: ChatKind, content: string, blocks: ChatBlock[]): ChatMessage {
    return { id: this.id('m'), threadId, role, kind, content, blocks, tools: blocks.flatMap((b) => (b.type === 'tool' ? [b.name] : [])), createdAt: now() };
  }

  private emit(run: MockRun, e: Body<RunEvent>) {
    run.events.push(structuredClone({ ...e, seq: run.events.length + 1, runId: run.id }) as RunEvent);
    const w = run.waiters.splice(0);
    for (const f of w) f();
  }

  private thread(id: string) {
    return this.threads.find((t) => t.id === id)!;
  }

  private async execute(run: MockRun) {
    const th = this.thread(run.threadId);
    run.status = 'running';
    th.activeRunId = run.id;
    run.user = { ...run.user };
    delete run.user.queued;
    const list = this.messages.get(run.threadId)!;
    list.splice(list.findIndex((m) => m.id === run.user.id), 1, run.user);
    this.emit(run, { type: 'run_started', userMessage: run.user });
    const model = this.models ? (th.model && this.models.models.some((m) => m.id === th.model) ? th.model : this.models.default) : 'stub';
    run.model = model;
    for (const step of this.script(run.user.kind, run.user.content, { images: run.user.attachments?.length ?? 0, model })) {
      if (run.status !== 'running') return;
      if (step.type === 'hold') {
        if (this.credits > 0) this.credits--;
        else await new Promise<void>((r) => (run.release = r));
      }
      else if (step.type === 'wait') await new Promise((r) => setTimeout(r, step.ms));
      else {
        if (run.status !== 'running') return;
        if (step.type === 'block_start') run.blocks[step.index] = structuredClone(step.block);
        if (step.type === 'text_delta') {
          const b = run.blocks[step.index];
          if (b?.type === 'text') b.text += step.text;
        }
        if (step.type === 'tool_end') {
          const b = run.blocks[step.index];
          if (b?.type === 'tool') Object.assign(b, { status: step.status, summary: step.summary });
        }
        if (step.type === 'run_done') return this.finish(run, step.status, step.error);
        this.emit(run, step);
      }
    }
    if (run.status === 'running') this.finish(run, 'done');
  }

  private finish(run: MockRun, status: 'done' | 'error' | 'stopped', error?: { code: string; message: string }) {
    if (run.status !== 'running' && run.status !== 'queued') return;
    const wasRunning = run.status === 'running';
    run.status = status;
    let message: ChatMessage | null = null;
    const list = this.messages.get(run.threadId)!;
    if (run.user.queued) {
      run.user = { ...run.user };
      delete run.user.queued;
      list.splice(list.findIndex((m) => m.id === run.user.id), 1, run.user);
    }
    if (status !== 'error' && run.blocks.some(Boolean)) {
      const blocks = run.blocks.filter(Boolean).map((b) => (b.type === 'tool' && b.status === 'running' ? { ...b, status: 'error' as const } : b));
      message = { ...this.msg(run.threadId, 'assistant', run.user.kind, blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n\n'), blocks), ...(run.model ? { model: run.model } : {}) };
      list.splice(list.findIndex((m) => m.id === run.user.id) + 1, 0, message);
    }
    this.emit(run, { type: 'run_done', status, message, ...(error ? { error } : {}) });
    const th = this.thread(run.threadId);
    th.updatedAt = now();
    if (!wasRunning) return;
    th.activeRunId = null;
    const next = [...this.runs.values()].find((r) => r.threadId === run.threadId && r.status === 'queued');
    if (next) void this.execute(next);
  }

  private async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api/, '');
    const method = req.method();
    let m0: RegExpMatchArray | null;
    if (path === '/teacher/models') return this.models ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(this.models) }) : route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' });
    if (path === '/teacher/attachments' && method === 'POST') {
      const buf = req.postDataBuffer() ?? Buffer.alloc(0);
      const mime = (await req.headerValue('content-type')) as ChatAttachment['mime'];
      const name = decodeURIComponent((await req.headerValue('x-filename')) ?? 'bild');
      // PNG: the size is in the IHDR chunk
      const png = mime === 'image/png' && buf.length > 24;
      const att: ChatAttachment = { id: this.id('att'), mime, name, bytes: buf.length, ...(png ? { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) } : {}) };
      this.uploads.set(att.id, { att, body: buf });
      this.requests.push({ method, path, body: att });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(att) });
    }
    if ((m0 = path.match(/^\/teacher\/attachments\/([^/]+)$/))) {
      const up = this.uploads.get(m0[1]!);
      return up ? route.fulfill({ status: 200, contentType: up.att.mime, body: up.body }) : route.fulfill({ status: 404, body: '' });
    }
    const body = req.postData() ? JSON.parse(req.postData()!) : undefined;
    this.requests.push({ method, path, body });
    const json = (status: number, data: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    let m: RegExpMatchArray | null;
    if (path === '/teacher/threads' && method === 'GET') return json(200, { threads: this.threads });
    if (path === '/teacher/threads' && method === 'POST') {
      const th: ChatThread = { id: this.id('th'), title: body?.title ?? '', createdAt: now(), updatedAt: now(), archived: false, activeRunId: null, model: null, effort: null };
      this.threads.unshift(th);
      this.messages.set(th.id, []);
      return json(200, { thread: th });
    }
    if ((m = path.match(/^\/teacher\/threads\/([^/]+)$/)) && method === 'PATCH') {
      const th = this.thread(m[1]!);
      Object.assign(th, body, { updatedAt: now() });
      return json(200, { thread: th });
    }
    if ((m = path.match(/^\/teacher\/threads\/([^/]+)\/messages$/))) {
      const id = m[1]!;
      if (method === 'GET') return json(200, { messages: this.messages.get(id) ?? [] });
      const th = this.thread(id);
      const label = body.kind === 'evaluation' ? 'Stunde auswerten' : body.kind === 'weekly' ? 'Wochenrückblick' : (body.message ?? '');
      const attachments = ((body.attachmentIds ?? []) as string[]).map((a) => this.uploads.get(a)!.att);
      const user = { ...this.msg(id, 'user', body.kind, label, []), ...(attachments.length ? { attachments } : {}) };
      if (!th.title) th.title = (label || 'Bild').slice(0, 40);
      const busy = th.activeRunId !== null;
      const run: MockRun = { id: this.id('run'), threadId: id, user: busy ? { ...user, queued: true } : user, events: [], status: 'queued', blocks: [], waiters: [] };
      this.runs.set(run.id, run);
      this.messages.get(id)!.push(run.user);
      if (busy) this.emit(run, { type: 'run_queued', userMessage: run.user });
      else void this.execute(run);
      return json(200, { runId: run.id, userMessage: run.user });
    }
    if ((m = path.match(/^\/teacher\/runs\/([^/]+)\/stop$/))) {
      const run = this.runs.get(m[1]!);
      if (run) this.finish(run, 'stopped');
      run?.release?.();
      return route.fulfill({ status: 204 });
    }
    if ((m = path.match(/^\/teacher\/runs\/([^/]+)\/events$/))) {
      const run = this.runs.get(m[1]!);
      if (!run) return json(404, { error: 'not_found', message: 'Nicht gefunden.' });
      const after = Number(url.searchParams.get('after') ?? 0);
      if (run.events.length <= after && run.status !== 'done' && run.status !== 'error' && run.status !== 'stopped')
        await new Promise<void>((r) => {
          run.waiters.push(r);
          setTimeout(r, 8000);
        });
      // give a burst of events the chance to go out together
      await new Promise((r) => setTimeout(r, 30));
      const out = run.events.filter((e) => e.seq > after);
      const sse = out.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }, body: sse }).catch(() => {});
    }
    return route.continue();
  }
}

export const C_POSITION: ChatBlock = {
  type: 'widget',
  widget: { type: 'keyboard', notes: [60, 62, 64, 65, 67], fingers: [1, 2, 3, 4, 5], hand: 'right', caption: 'Rechte Hand in der C-Lage: Daumen auf c¹' },
};

export const MODELS: ChatModels = {
  models: [
    { id: 'claude-sonnet-test', label: 'Sonnet', description: { de: 'Ausgewogen und schnell', en: 'Balanced and quick' } },
    { id: 'claude-opus-test', label: 'Opus', description: { de: 'Am gründlichsten', en: 'Most thorough' } },
  ],
  default: 'claude-sonnet-test',
  efforts: ['low', 'medium', 'high'],
};

export function defaultScript(kind: ChatKind, text: string, ctx: { images: number; model: string } = { images: 0, model: 'stub' }): Step[] {
  const intro = ctx.images ? `${ctx.images} ${ctx.images === 1 ? 'Bild' : 'Bilder'} angesehen. ` : '';
  return [
    { type: 'block_start', index: 0, block: { type: 'thinking', text: '' } },
    { type: 'thinking_delta', index: 0, text: 'Die Frage ist praktisch – erst die letzten Versuche ansehen.' },
    { type: 'block_start', index: 1, block: { type: 'tool', toolUseId: 't1', name: 'get_recent_attempts', label: 'Schaut sich deine letzten Versuche an', input: { limit: 10 }, status: 'running' } },
    { type: 'wait', ms: 150 },
    { type: 'tool_end', index: 1, status: 'ok', summary: '12 Versuche gefunden' },
    { type: 'block_start', index: 2, block: { type: 'text', text: '' } },
    { type: 'text_delta', index: 2, text: intro + (kind === 'chat' ? `Zu „${text}“: ` : 'Deine Stunde: ') },
    { type: 'text_delta', index: 2, text: 'Leg den **Daumen** der rechten Hand auf das c¹, die anderen Finger auf die Tasten daneben.' },
    { type: 'block_start', index: 3, block: C_POSITION },
  ];
}
