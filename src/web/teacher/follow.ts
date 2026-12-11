// Follows the event stream of one run until it is finished: reconnects after a dropped connection (with
// `after=` the last applied seq, so nothing is lost or applied twice) and when events arrive with a gap.

import { ApiError } from '../api';
import type { RunEvent, RunId } from '../../shared/teacherChat';
import type { ChatTransport } from './transport';

export interface FollowOptions {
  transport: Pick<ChatTransport, 'events'>;
  runId: RunId;
  /** the last seq the state has applied */
  lastSeq: () => number;
  /** apply an event; return true while the state waits for a gap to be filled */
  onEvent: (e: RunEvent) => boolean;
  /** the run is over (run_done applied) */
  finished: () => boolean;
  signal: AbortSignal;
  /** waits between reconnects, the last one repeats */
  delays?: number[];
  /** how long a gap may stay open before the stream is reopened */
  gapMs?: number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** the run does not exist (anymore) */
  onGone?: () => void;
}

const defaultSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });

/** Resolves 'done' when the run finished, 'aborted' when the caller stopped following, 'gone' for an unknown run. */
export async function followRun(o: FollowOptions): Promise<'done' | 'aborted' | 'gone'> {
  const delays = o.delays ?? [500, 1000, 2000, 4000, 8000];
  const sleep = o.sleep ?? defaultSleep;
  let failures = 0;
  while (!o.signal.aborted) {
    if (o.finished()) return 'done';
    const conn = new AbortController();
    const abortConn = () => conn.abort();
    o.signal.addEventListener('abort', abortConn, { once: true });
    let gapTimer: ReturnType<typeof setTimeout> | null = null;
    const before = o.lastSeq();
    try {
      await o.transport.events(
        o.runId,
        o.lastSeq(),
        (e) => {
          const waiting = o.onEvent(e);
          if (waiting && !gapTimer) gapTimer = setTimeout(() => conn.abort(), o.gapMs ?? 1500);
          else if (!waiting && gapTimer) (clearTimeout(gapTimer), (gapTimer = null));
        },
        conn.signal,
      );
    } catch (e) {
      if (o.signal.aborted) break;
      if (e instanceof ApiError && e.status === 404) {
        o.onGone?.();
        return 'gone';
      }
    } finally {
      if (gapTimer) clearTimeout(gapTimer);
      o.signal.removeEventListener('abort', abortConn);
    }
    if (o.finished()) return 'done';
    if (o.signal.aborted) break;
    // progress resets the backoff; a closed stream without progress waits longer each time
    failures = o.lastSeq() > before ? 0 : failures + 1;
    if (failures > 0) await sleep(delays[Math.min(failures - 1, delays.length - 1)]!, o.signal);
  }
  return 'aborted';
}
