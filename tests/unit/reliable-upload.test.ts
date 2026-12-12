// The client's uploads of attempts and drills: retried with the run's clientId, kept on the device when the server
// stays away, sent on the next occasion, and never sent under another user's login.

import { describe, expect, it } from 'vitest';
import { createUploader, PENDING_KEY, QueuedError, type FailureKind, type UploadPath } from '../../src/web/lib/reliableUpload';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

class HttpFail extends Error {
  constructor(public status: number) {
    super(`HTTP ${status}`);
  }
}
const classify = (e: unknown): FailureKind => {
  const s = e instanceof HttpFail ? e.status : 0;
  return s === 0 || s >= 500 ? 'retry' : s === 401 ? 'keep' : 'drop';
};

/** A server that fails the first `failures` requests with `status`, then records each clientId once. */
function fakeServer(failures: number, status = 0) {
  const calls: { path: UploadPath; clientId: string }[] = [];
  const recorded = new Set<string>();
  let left = failures;
  const send = async (path: UploadPath, body: unknown) => {
    const { clientId } = body as { clientId: string };
    calls.push({ path, clientId });
    if (left > 0) {
      left--;
      throw new HttpFail(status);
    }
    const duplicate = recorded.has(clientId);
    recorded.add(clientId);
    return { duplicate };
  };
  return { send, calls, recorded, setFailures: (n: number, s = status) => ((left = n), (status = s)) };
}

function setup(failures: number, status = 0) {
  const server = fakeServer(failures, status);
  const storage = new MemoryStorage();
  const waits: number[] = [];
  const up = createUploader({ send: server.send, classify, storage, delaysMs: [10, 20, 40], wait: async (ms) => void waits.push(ms) });
  up.setOwner('user-a');
  return { server, storage, waits, up };
}

const body = (clientId = crypto.randomUUID()) => ({ clientId, scoreId: 'u2-lamm', events: [[0, 1, 60, 70]] });

describe('reliable uploads', () => {
  it('retries a failed upload with backoff and the same clientId, and forgets it once recorded', async () => {
    const { server, storage, waits, up } = setup(2);
    const b = body();
    await expect(up.send('/attempts', b)).resolves.toEqual({ duplicate: false });
    expect(server.calls.map((c) => c.clientId)).toEqual([b.clientId, b.clientId, b.clientId]);
    expect(waits).toEqual([10, 20]);
    expect(storage.getItem(PENDING_KEY)).toBeNull();
  });

  it('keeps the run on the device when every try fails, and sends it on the next flush', async () => {
    const { server, storage, waits, up } = setup(99);
    const b = body();
    const err = await up.send('/drills', b).catch((e) => e);
    expect(err).toBeInstanceOf(QueuedError);
    expect(server.calls).toHaveLength(4);
    expect(waits).toEqual([10, 20, 40]);
    expect(up.pending().map((p) => [p.path, p.body.clientId])).toEqual([['/drills', b.clientId]]);

    // still offline: the flush stops at the first failure and keeps everything
    expect(await up.flush()).toBe(0);
    expect(up.pending()).toHaveLength(1);

    server.setFailures(0);
    expect(await up.flush()).toBe(1);
    expect(server.recorded.has(b.clientId)).toBe(true);
    expect(storage.getItem(PENDING_KEY)).toBeNull();
    expect(await up.flush()).toBe(0);
  });

  it('stores the run before the first try: a tab closed during the request still has it', async () => {
    const { storage, up } = setup(0);
    let seen: string | null = null;
    const b = body();
    const send = up.send('/attempts', b);
    seen = storage.getItem(PENDING_KEY);
    await send;
    expect(JSON.parse(seen!)[0].body.clientId).toBe(b.clientId);
  });

  it('an expired login keeps the run without retrying; a refused one is dropped', async () => {
    const expired = setup(1, 401);
    await expect(expired.up.send('/attempts', body())).rejects.toBeInstanceOf(QueuedError);
    expect(expired.server.calls).toHaveLength(1);
    expect(expired.up.pending()).toHaveLength(1);

    const refused = setup(1, 400);
    const err = await refused.up.send('/attempts', body()).catch((e) => e);
    expect(err).toBeInstanceOf(HttpFail);
    expect(refused.up.pending()).toHaveLength(0);
  });

  it('sends kept runs only for the user they belong to', async () => {
    const { server, up } = setup(99);
    const b = body();
    await up.send('/attempts', b).catch(() => {});
    server.setFailures(0);
    up.setOwner('user-b');
    expect(await up.flush()).toBe(0);
    expect(server.recorded.size).toBe(0);
    up.setOwner('user-a');
    expect(await up.flush()).toBe(1);
  });

  it('a duplicate answer (recorded by an earlier try whose answer got lost) also clears the kept run', async () => {
    const { server, up } = setup(0);
    const b = body();
    server.recorded.add(b.clientId);
    await expect(up.send('/attempts', b)).resolves.toEqual({ duplicate: true });
    expect(up.pending()).toHaveLength(0);
  });

  it('survives broken storage contents', async () => {
    const { storage, up } = setup(0);
    storage.setItem(PENDING_KEY, '{not json');
    expect(up.pending()).toEqual([]);
    await expect(up.send('/attempts', body())).resolves.toEqual({ duplicate: false });
  });
});
