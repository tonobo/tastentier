// The running echo ("Vor- und Nachspielen") on the practice page: one continuous metronome, the app's turns (sound,
// MIDI-Out and the 3D hands through the page), the learner's turns (recorded from the input bus and scored right
// after each turn), and the order of the turns. The pure rules are shared/engine/echo.ts; this file owns the clock.
//
// Every timer, the audio scheduler and the bus subscription belong to the run: `stop()` ends all of them at once,
// and nothing is reported after it (an unmounted page never records a run).

import { echoChunks, echoClicks, echoFinal, echoPair, echoWhole, EchoProgress, ECHO_DECIDE_LEAD_MS, scoreEchoTurn, turnEvents, type EchoChunk, type EchoChunkRecord, type EchoSlot } from '../../shared/engine/echo';
import type { PlayResult } from '../../shared/engine/play';
import type { RawEvent } from '../../shared/midi';
import { performNotes } from '../../shared/perform';
import { beatUnit, measureLen, selectNotes, type HandSel, type Score } from '../../shared/score';
import { out, resumeAudio, Scheduler } from '../audio/output';
import { bus } from '../midi/bus';

export type EchoTurnKind = 'countin' | 'app' | 'user' | 'cue';

/** What the page shows about the run right now. */
export interface EchoView {
  turn: EchoTurnKind;
  /** the chunk of this turn (the whole selection in the final pass); during the count-in the first chunk */
  chunk: EchoChunk;
  /** chunk number (1-based) and count; 0 in the final pass */
  chunkNo: number;
  chunks: number;
  /** turn of the learner on this chunk, 1-based */
  attempt: number;
  final: boolean;
  /** a number while the count-in or the cue bar counts, else null */
  count: number | null;
  /** increases with every new turn (for tests: a turn of the learner is a new one even when the chunk repeats) */
  seq: number;
  /** epoch ms (performance.timeOrigin based) of the first beat of the learner's coming or current turn */
  userEpoch: number | null;
}

export interface EchoTurnResult {
  chunk: EchoChunk;
  final: boolean;
  play: PlayResult;
  right: boolean;
  /** what happens now: the next chunk, the same once more, on after the last try, or the end */
  verdict: 'right' | 'repeat' | 'giveUp' | 'wrong';
  attempt: number;
}

export interface EchoSummary {
  chunks: EchoChunkRecord[];
  final: { play: PlayResult; right: boolean; events: RawEvent[] } | null;
  completed: boolean;
  durationMs: number;
}

export interface EchoCallbacks {
  onView: (v: EchoView) => void;
  /** the app plays chunk `chunk` with its first beat at `startPerf` (null: the app's turn is over) */
  onAppPlay: (p: { startPerf: number; beatMs: number; origin: number; chunk: EchoChunk } | null) => void;
  onTurnResult: (r: EchoTurnResult) => void;
  /** a key the learner struck while the app played: not scored, shown faintly at its beat */
  onIgnored: (x: { pitch: number; beat: number }) => void;
  onCursor: (beat: number | null) => void;
  onEnd: (s: EchoSummary) => void;
}

export interface EchoOptions {
  score: Score;
  hands: HandSel;
  from: number;
  to: number;
  chunkBars: number;
  beatMs: number;
  /** input latency (settings), subtracted from every recorded key */
  latencyMs: number;
  velocity?: (hand: 'L' | 'R') => number;
}

/** Chunks of a selection as the run will play them (empty: no note to play). */
export function echoPlanChunks(o: Pick<EchoOptions, 'score' | 'hands' | 'from' | 'to' | 'chunkBars'>): EchoChunk[] {
  return echoChunks(o.score, { hands: o.hands, from: o.from, to: o.to }, o.chunkBars);
}

/** Start an echo run. Returns `stop`: ends it at once; with `report` the summary of what was played goes to `onEnd`. */
export function startEchoRun(o: EchoOptions, cb: EchoCallbacks): { stop: (report: boolean) => void } | null {
  const { score, beatMs } = o;
  const chunks = echoPlanChunks(o);
  if (!chunks.length) return null;
  resumeAudio();
  const bar = measureLen(score);
  const unit = beatUnit(score);
  const bpm = 60_000 / beatMs;
  const whole = echoWhole(score, o.from, o.to);
  const progress = new EchoProgress(chunks);
  const scheduler = new Scheduler();
  const t0 = performance.now() + 350; // run beat 0: the first beat of the count-in bar
  const perfAt = (beat: number) => t0 + beat * beatMs;
  const raw: RawEvent[] = [];
  let ended = false;
  let seq = 0;
  let finalRun: EchoSummary['final'] = null;

  // own task list for what must not happen early (the turn's decision, the labels): checked every 15 ms
  let tasks: { at: number; fn: () => void }[] = [];
  const at = (when: number, fn: () => void) => {
    tasks.push({ at: when, fn });
    tasks.sort((a, b) => a.at - b.at);
  };
  const tick = () => {
    const now = performance.now();
    while (!ended && tasks.length && tasks[0].at <= now) tasks.shift()!.fn();
  };
  const timer = window.setInterval(tick, 15);

  // where the music is: the slots planned so far (for the cursor and the keys struck while the app plays)
  let slots: (EchoSlot | { kind: 'cue'; start: number; end: number; chunk: EchoChunk })[] = [];
  const slotAt = (beat: number) => slots.find((s) => beat >= s.start - 1e-6 && beat < s.end - 1e-6);

  const clicks = (from: number, to: number, counting: boolean) => {
    for (const c of echoClicks(from, to, bar, unit)) {
      const when = perfAt(c.beat);
      if (when < performance.now() - 5) continue;
      scheduler.add(when, (w) => out.click(c.accent, w));
      if (counting) {
        const n = Math.round((c.beat - from) / unit) + 1;
        at(when - 30, () => view({ count: n }));
      }
    }
  };

  let current: EchoView = {
    turn: 'countin', chunk: chunks[0], chunkNo: 1, chunks: chunks.length, attempt: 1, final: false, count: null, seq, userEpoch: null,
  };
  const view = (patch: Partial<EchoView>) => {
    current = { ...current, ...patch };
    if (!ended) cb.onView(current);
  };

  /** the app's turn and the learner's turn of chunk `c` from run beat `start` */
  const planPair = (c: EchoChunk, attempt: number, start: number) => {
    const pair = echoPair(c, start);
    slots.push(pair.app, pair.user);
    clicks(pair.app.start, pair.end, false);
    const notes = selectNotes(score, { hands: o.hands, fromMeasure: c.from, toMeasure: c.to });
    const contentPerf = perfAt(pair.app.content);
    for (const a of performNotes(notes, { beatMs, originBeat: c.origin, velocity: (n) => o.velocity?.(n.hand) ?? (n.hand === 'L' ? 62 : 76) })) {
      // every key of the app is let go before the learner's turn begins
      const when = Math.min(contentPerf + a.t, perfAt(pair.app.end) - 15);
      scheduler.add(when, (w) => (a.kind === 'on' ? out.noteOn(a.pitch, a.vel, w) : out.noteOff(a.pitch, w)));
    }
    const userEpoch = performance.timeOrigin + perfAt(pair.user.content);
    cb.onAppPlay({ startPerf: contentPerf, beatMs, origin: c.origin, chunk: c });
    at(perfAt(pair.app.start) - 40, () => view({ turn: 'app', chunk: c, chunkNo: c.index + 1, attempt, final: false, count: null, seq: ++seq, userEpoch }));
    at(perfAt(pair.user.start) - 40, () => {
      cb.onAppPlay(null);
      view({ turn: 'user', seq: ++seq, count: null });
    });
    at(perfAt(pair.user.end) - ECHO_DECIDE_LEAD_MS, () => decide(pair.user, attempt));
  };

  const planFinal = (start: number) => {
    const f = echoFinal(whole, start, bar);
    slots.push({ kind: 'cue', start: f.cue.start, end: f.cue.end, chunk: whole }, f.user);
    clicks(f.cue.start, f.cue.end, true);
    clicks(f.user.start, f.end, false);
    const userEpoch = performance.timeOrigin + perfAt(f.user.content);
    at(perfAt(f.cue.start) - 40, () => view({ turn: 'cue', chunk: whole, chunkNo: 0, attempt: 1, final: true, seq: ++seq, userEpoch }));
    at(perfAt(f.user.start) - 40, () => view({ turn: 'user', seq: ++seq, count: null }));
    at(perfAt(f.user.end) - ECHO_DECIDE_LEAD_MS, () => decide(f.user, 1));
  };

  const decide = (slot: EchoSlot, attempt: number) => {
    const events = turnEvents(raw, slot, beatMs);
    const final = slot.chunk.index < 0;
    const r = scoreEchoTurn(score, { hands: o.hands, from: slot.chunk.from, to: slot.chunk.to, bpm }, events);
    const { verdict, step } = progress.record(r.right);
    if (final) finalRun = { play: r.play, right: r.right, events };
    cb.onTurnResult({ chunk: slot.chunk, final, play: r.play, right: r.right, verdict, attempt });
    if (ended) return;
    if (step.kind === 'chunk') planPair(chunks[step.index], step.attempt, slot.end);
    else if (step.kind === 'final') planFinal(slot.end);
    else at(perfAt(slot.end), () => finish(true));
  };

  // count-in: one bar, counted aloud on the page
  slots.push({ kind: 'cue', start: 0, end: bar, chunk: chunks[0] });
  clicks(0, bar, true);
  view({ turn: 'countin', seq: ++seq });
  planPair(chunks[0], 1, bar);

  const off = bus.subscribe((e) => {
    const t = Math.round((e.t - t0 - o.latencyMs) * 10) / 10;
    if (e.type === 'on') {
      raw.push([t, 1, e.pitch, e.vel]);
      const s = slotAt(t / beatMs);
      if (s && s.kind === 'app') cb.onIgnored({ pitch: e.pitch, beat: s.chunk.origin + t / beatMs - s.content });
    } else if (e.type === 'off') raw.push([t, 0, e.pitch, 0]);
    else raw.push([t, 2, e.cc, e.value]);
  });

  let raf = 0;
  const frame = () => {
    const beat = (performance.now() - t0) / beatMs;
    const s = slotAt(beat);
    if (s && s.kind !== 'cue') cb.onCursor(Math.min(s.chunk.origin + s.chunk.length - 0.001, s.chunk.origin + Math.max(0, beat - s.content)));
    else if (s) cb.onCursor(s.chunk.origin);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  const cleanup = () => {
    ended = true;
    off();
    window.clearInterval(timer);
    cancelAnimationFrame(raf);
    tasks = [];
    slots = [];
    scheduler.stop();
    out.allOff();
    cb.onAppPlay(null);
    cb.onCursor(null);
  };
  const finish = (completed: boolean) => {
    if (ended) return;
    cleanup();
    cb.onEnd({ chunks: progress.summary(), final: finalRun, completed, durationMs: performance.now() - t0 });
  };
  return {
    stop: (report) => {
      if (ended) return;
      if (report) finish(false);
      else cleanup();
    },
  };
}
