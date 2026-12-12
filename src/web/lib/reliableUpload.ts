// Attempts, drills and echo runs must not get lost on a bad connection, a deploy or an expired login.
//
// Every upload carries a clientId made once per run; the server records a clientId once and answers a repeat as a
// duplicate, so sending the same run again is always safe. An upload is kept in localStorage *before* the first
// try and removed when the server has answered: a short outage is bridged by a few retries with backoff, a longer
// one (or a closed tab) by sending what is left on the next load, when the tab comes back online or visible.

export type UploadPath = '/attempts' | '/drills' | '/echo-runs';

export interface PendingUpload {
  path: UploadPath;
  /** the signed-in user the run belongs to: a shared browser never sends one learner's run as another's */
  owner: string;
  body: { clientId: string } & Record<string, unknown>;
  /** Date.now() when the run was finished */
  at: number;
}

/** What to do after a failed try: try again, keep it for later (login expired) or give up (the server refused it). */
export type FailureKind = 'retry' | 'keep' | 'drop';

export interface UploaderDeps {
  send: (path: UploadPath, body: unknown) => Promise<unknown>;
  classify: (err: unknown) => FailureKind;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** pauses between the tries of one upload; the number of retries is their count */
  delaysMs?: number[];
  /** resolves after `ms`, or earlier when the connection comes back */
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
}

export const PENDING_KEY = 'tastentier.pendingUploads';
export const RETRY_DELAYS_MS = [1000, 3000, 8000];
const MAX_PENDING = 50;
const MAX_AGE_MS = 30 * 86_400_000;

/** The upload is kept on this device and will be sent later. */
export class QueuedError extends Error {
  constructor(public override cause: unknown) {
    super('queued');
  }
}

export function createUploader(deps: UploaderDeps) {
  const delays = deps.delaysMs ?? RETRY_DELAYS_MS;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  let owner: string | null = null;
  const inFlight = new Set<string>();
  let flushing: Promise<number> | null = null;

  const read = (): PendingUpload[] => {
    try {
      const v: unknown = JSON.parse(deps.storage?.getItem(PENDING_KEY) ?? '[]');
      return Array.isArray(v) ? v.filter((p: PendingUpload) => p && typeof p.body?.clientId === 'string' && now() - p.at < MAX_AGE_MS) : [];
    } catch {
      return [];
    }
  };
  const write = (list: PendingUpload[]) => {
    try {
      if (list.length) deps.storage?.setItem(PENDING_KEY, JSON.stringify(list.slice(-MAX_PENDING)));
      else deps.storage?.removeItem(PENDING_KEY);
    } catch {
      /* storage full or unavailable: the retries in memory still run */
    }
  };
  const keep = (u: PendingUpload) => write([...read().filter((p) => p.body.clientId !== u.body.clientId), u]);
  const drop = (clientId: string) => write(read().filter((p) => p.body.clientId !== clientId));

  return {
    /** The signed-in user; uploads are kept and sent only for them. */
    setOwner(id: string | null) {
      owner = id;
    },

    /** Send one run: retried with the same clientId; throws QueuedError when it stays kept for later. */
    async send<T>(path: UploadPath, body: PendingUpload['body']): Promise<T> {
      const me = owner;
      const stored = me !== null;
      if (stored) keep({ path, owner: me, body, at: now() });
      inFlight.add(body.clientId);
      try {
        for (let i = 0; ; i++) {
          try {
            const r = (await deps.send(path, body)) as T;
            if (stored) drop(body.clientId);
            return r;
          } catch (e) {
            const kind = deps.classify(e);
            if (kind === 'drop') {
              if (stored) drop(body.clientId);
              throw e;
            }
            if (kind === 'keep') throw stored ? new QueuedError(e) : e;
            if (i >= delays.length) throw stored ? new QueuedError(e) : e;
            await wait(delays[i]);
          }
        }
      } finally {
        inFlight.delete(body.clientId);
      }
    },

    /** Send what earlier tries left behind for the signed-in user. Returns how many were recorded now. */
    flush(): Promise<number> {
      if (flushing) return flushing;
      const run = async () => {
        let sent = 0;
        for (const u of read()) {
          if (u.owner !== owner || inFlight.has(u.body.clientId)) continue;
          inFlight.add(u.body.clientId);
          try {
            await deps.send(u.path, u.body);
            drop(u.body.clientId);
            sent++;
          } catch (e) {
            const kind = deps.classify(e);
            if (kind === 'drop') drop(u.body.clientId);
            // still no connection, or the login has expired: the rest waits for the next occasion
            else break;
          } finally {
            inFlight.delete(u.body.clientId);
          }
        }
        return sent;
      };
      flushing = run().finally(() => (flushing = null));
      return flushing;
    },

    /** Kept uploads of the signed-in user (for tests and diagnostics). */
    pending(): PendingUpload[] {
      return read().filter((u) => u.owner === owner);
    },
  };
}
