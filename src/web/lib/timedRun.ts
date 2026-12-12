// A metronome-driven run with count-in that records input relative to beat 0.
// Used by the rhythm trainer and the latency calibration.

import type { RawEvent } from '../../shared/midi';
import { out, resumeAudio, Scheduler } from '../audio/output';
import { bus } from '../midi/bus';
import { lockPianoNav } from '../pianoNav/registry';

export interface TimedRunOptions {
  /** ms between clicks */
  intervalMs: number;
  /** clicks before beat 0 */
  leadClicks: number;
  /** clicks from beat 0 on */
  clicks: number;
  /** accent every n-th click (counted from beat 0) */
  accentEvery: number;
  /** subtracted from every input time */
  latencyMs: number;
  /** extra time after the last click before the run ends */
  tailMs?: number;
  onCount?: (label: string | null) => void;
  onStart?: () => void;
  onFrame?: (elapsedMs: number) => void;
  onFinish: (raw: RawEvent[], complete: boolean) => void;
}

export interface TimedRun {
  /** epoch ms of beat 0 (performance.timeOrigin based) */
  startEpoch: number;
  stop: () => void;
}

export function startTimedRun(o: TimedRunOptions): TimedRun {
  resumeAudio();
  const scheduler = new Scheduler();
  const startPerf = performance.now() + 350 + o.leadClicks * o.intervalMs;
  const endPerf = startPerf + (o.clicks - 1) * o.intervalMs + (o.tailMs ?? o.intervalMs);
  const raw: RawEvent[] = [];
  for (let i = -o.leadClicks; i < o.clicks; i++) {
    const accent = ((i % o.accentEvery) + o.accentEvery) % o.accentEvery === 0;
    scheduler.add(startPerf + i * o.intervalMs, (when) => {
      out.click(accent, when);
      if (i < 0) {
        const label = String((((i % o.accentEvery) + o.accentEvery) % o.accentEvery) + 1);
        window.setTimeout(() => !done && o.onCount?.(label), Math.max(0, when - performance.now()));
      }
    });
  }
  let done = false;
  let started = false;
  // every key is recorded (taps on any key): no piano navigation while the run goes on
  const unlock = lockPianoNav();
  let raf = 0;
  const off = bus.subscribe((e) => {
    const t = Math.round((e.t - startPerf - o.latencyMs) * 10) / 10;
    if (e.type === 'on') raw.push([t, 1, e.pitch, e.vel]);
    else if (e.type === 'off') raw.push([t, 0, e.pitch, 0]);
  });
  const finish = (complete: boolean) => {
    if (done) return;
    done = true;
    off();
    unlock();
    cancelAnimationFrame(raf);
    window.clearTimeout(timer);
    scheduler.stop();
    o.onCount?.(null);
    o.onFinish(raw, complete);
  };
  const frame = () => {
    const now = performance.now();
    if (!started && now >= startPerf) {
      started = true;
      o.onCount?.(null);
      o.onStart?.();
    }
    o.onFrame?.(now - startPerf);
    if (now >= endPerf) return finish(true);
    raf = requestAnimationFrame(frame);
  };
  const timer = window.setTimeout(() => finish(true), endPerf - performance.now() + 30);
  raf = requestAnimationFrame(frame);
  return { startEpoch: performance.timeOrigin + startPerf, stop: () => finish(false) };
}
