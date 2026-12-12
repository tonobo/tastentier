// Piano navigation (src/web/pianoNav/machine.ts): the leader chord, the command keys, what is swallowed and what is
// handed on, the timeout, the zone switch for pieces down in the bass, and the bus interceptor itself.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus, type InputEvent, type InputSource } from '../../src/web/midi/bus';
import { HINT_KEYS, HINT_PAGE_SIZE, hintLabels, hintStep, readingOrder } from '../../src/web/pianoNav/hints';
import { abortAllowed, CHORD_MS, HOLD_MS, leaderKeys, PianoNavMachine, TIMEOUT_MS, type ActionKey, type NavConfig, type NavEffect } from '../../src/web/pianoNav/machine';

const A0 = 21;
const H0 = 23;

function setup(cfg: Partial<NavConfig> = {}, actions: Partial<Record<ActionKey, boolean>> = { D: true, E: true }) {
  const config: NavConfig = { enabled: true, locked: false, leader: [A0, H0], ...cfg };
  const delivered: InputEvent[] = [];
  const effects: NavEffect[] = [];
  const held = new Set<number>();
  const deliver = (e: InputEvent) => {
    if (e.type === 'on') held.add(e.pitch);
    if (e.type === 'off') held.delete(e.pitch);
    delivered.push(e);
  };
  const m = new PianoNavMachine({ config: () => config, deliver, effect: (e) => effects.push(e), heldCount: () => held.size, hasAction: (k) => !!actions[k] });
  let now = 1000;
  /** an event as the bus would get it: what the machine does not take is delivered right away */
  const send = (e: InputEvent) => {
    if (!m.handle(e)) deliver(e);
  };
  const on = (pitch: number, source: InputSource = 'midi', dt = 0) => {
    now += dt;
    send({ type: 'on', pitch, vel: 60, t: now, source });
  };
  const off = (pitch: number, source: InputSource = 'midi', dt = 0) => {
    now += dt;
    send({ type: 'off', pitch, t: now, source });
  };
  /** time passes for the events' time stamps and for the timers alike */
  const wait = (ms: number) => {
    now += ms;
    vi.advanceTimersByTime(ms);
  };
  const leader = (gap = 20) => {
    on(A0);
    wait(gap);
    on(H0);
  };
  const types = () => effects.map((e) => e.type);
  return { m, config, delivered, effects, held, on, off, wait, leader, types, send };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('leader chord', () => {
  it('opens the mode when both keys come within the window, in either order, and swallows them with their note-offs', () => {
    for (const order of [[A0, H0], [H0, A0]]) {
      const s = setup();
      s.on(order[0]);
      s.wait(CHORD_MS - 10);
      s.on(order[1]);
      expect(s.m.open).toBe(true);
      expect(s.types()).toEqual(['open']);
      s.off(A0, 'midi', 300);
      s.off(H0);
      expect(s.delivered).toEqual([]);
      expect(s.held.size).toBe(0);
    }
  });

  it('is no chord when the second key comes too late: the first one is handed on with its own time stamp', () => {
    const s = setup();
    s.on(A0);
    expect(s.delivered).toEqual([]); // held back while the chord may still come
    s.wait(CHORD_MS + 1);
    expect(s.delivered).toEqual([{ type: 'on', pitch: A0, vel: 60, t: 1000, source: 'midi' }]);
    s.on(H0);
    s.wait(CHORD_MS + 1);
    expect(s.m.open).toBe(false);
    expect(s.delivered.map((e) => e.type === 'on' && e.pitch)).toEqual([A0, H0]);
  });

  it('a lone leader key that is let go at once passes through as on + off', () => {
    const s = setup();
    s.on(A0);
    s.off(A0, 'midi', 40);
    expect(s.delivered.map((e) => `${e.type}${'pitch' in e ? e.pitch : ''}`)).toEqual(['on21', 'off21']);
    s.wait(500);
    expect(s.m.open).toBe(false);
  });

  it('is ignored when a third key is down', () => {
    const s = setup();
    s.on(60);
    s.leader();
    s.wait(CHORD_MS + 1);
    expect(s.m.open).toBe(false);
    expect(s.delivered.filter((e) => e.type === 'on').map((e) => 'pitch' in e && e.pitch)).toEqual([60, A0, H0]);
  });

  it('is ignored when another key comes between the two', () => {
    const s = setup();
    s.on(A0);
    s.on(22, 'midi', 10); // a forearm on the low keys: A0, B0, H0
    s.on(H0, 'midi', 10);
    s.wait(CHORD_MS + 1);
    expect(s.m.open).toBe(false);
    expect(s.delivered.filter((e) => e.type === 'on').map((e) => 'pitch' in e && e.pitch)).toEqual([A0, 22, H0]);
  });

  it('never comes from the computer keyboard or the on-screen keyboard', () => {
    const s = setup();
    s.on(A0, 'virtual');
    s.on(H0, 'virtual', 10);
    expect(s.m.open).toBe(false);
    expect(s.delivered).toHaveLength(2);
    // and virtual notes are not swallowed while the mode is open either
    s.off(A0, 'virtual');
    s.off(H0, 'virtual');
    s.leader();
    expect(s.m.open).toBe(true);
    s.on(60, 'virtual');
    expect(s.delivered.at(-1)).toMatchObject({ type: 'on', pitch: 60, source: 'virtual' });
    expect(s.m.open).toBe(true);
  });

  it('claims nothing while locked (a run) or switched off', () => {
    for (const cfg of [{ locked: true }, { enabled: false }]) {
      const s = setup(cfg);
      s.leader();
      expect(s.m.open).toBe(false);
      expect(s.delivered).toHaveLength(2);
    }
  });

  it('CC (the pedal) always passes through', () => {
    const s = setup();
    s.leader();
    expect(s.m.handle({ type: 'cc', cc: 64, value: 127, t: 0, source: 'midi' })).toBe(false);
  });
});

describe('command mode', () => {
  it('C = main action, A = back, H = today in any octave; each closes the mode', () => {
    for (const [pitch, type] of [[60, 'main'], [84, 'main'], [57, 'back'], [33, 'back'], [71, 'today'], [107, 'today']] as const) {
      const s = setup();
      s.leader();
      s.wait(200);
      s.on(pitch);
      expect(s.types()).toEqual(['open', type, 'close']);
      expect(s.effects.at(-1)).toEqual({ type: 'close', reason: 'command' });
      expect(s.m.open).toBe(false);
      // the command key and its note-off never reach the app, even after the mode closed
      s.off(pitch, 'midi', 500);
      expect(s.delivered).toEqual([]);
    }
  });

  it('G opens the go menu; there C D E F G A H are the seven pages in nav order', () => {
    const whites = [48, 50, 52, 53, 55, 57, 59];
    whites.forEach((pitch, index) => {
      const s = setup();
      s.leader();
      s.wait(200);
      s.on(67);
      expect(s.m.currentMenu).toBe('go');
      s.on(pitch, 'midi', 300);
      expect(s.effects.slice(1)).toEqual([{ type: 'menu', menu: 'go' }, { type: 'go', index }, { type: 'close', reason: 'command' }]);
    });
  });

  it('Cis and Dis move the focus and keep the mode open; other keys do nothing', () => {
    const s = setup();
    s.leader();
    s.wait(200);
    s.on(61);
    s.on(63, 'midi', 100);
    s.on(66, 'midi', 100); // Fis: nothing
    s.on(70, 'midi', 100); // Ais: nothing
    expect(s.effects.slice(1)).toEqual([{ type: 'focus', dir: -1 }, { type: 'focus', dir: 1 }, { type: 'ignored', pitch: 66 }, { type: 'ignored', pitch: 70 }]);
    expect(s.m.open).toBe(true);
    expect(s.delivered).toEqual([]);
  });

  it('the leader again closes it; a lone A0 in the mode is "back" once the chord window is over', () => {
    const s = setup();
    s.leader();
    s.off(A0, 'midi', 200);
    s.off(H0);
    s.leader();
    expect(s.effects.at(-1)).toEqual({ type: 'close', reason: 'leader' });
    s.off(A0, 'midi', 100);
    s.off(H0);
    s.leader();
    s.off(A0, 'midi', 200);
    s.off(H0);
    s.on(A0, 'midi', 300);
    expect(s.m.open).toBe(true); // still waiting whether H0 follows
    s.wait(CHORD_MS + 1);
    expect(s.types().slice(-2)).toEqual(['back', 'close']);
    expect(s.delivered).toEqual([]);
  });

  it('closes after the timeout; every key starts the time again', () => {
    const s = setup();
    s.leader();
    s.wait(TIMEOUT_MS - 1000);
    s.on(61); // a focus move resets the timer
    s.wait(TIMEOUT_MS - 1000);
    expect(s.m.open).toBe(true);
    s.wait(1001);
    expect(s.m.open).toBe(false);
    expect(s.effects.at(-1)).toEqual({ type: 'close', reason: 'timeout' });
  });

  it('closes by Esc (close()) and when a lock comes on', () => {
    const s = setup();
    s.leader();
    s.m.close('escape');
    expect(s.effects.at(-1)).toEqual({ type: 'close', reason: 'escape' });
    s.off(A0, 'midi', 100);
    s.off(H0);
    s.leader();
    s.config.locked = true;
    s.on(60, 'midi', 200);
    expect(s.effects.at(-1)).toEqual({ type: 'close', reason: 'locked' });
    expect(s.delivered.at(-1)).toMatchObject({ type: 'on', pitch: 60 });
  });

  it('a key held from before the mode opened lets go normally', () => {
    const s = setup();
    s.on(40);
    s.off(40, 'midi', 10); // let go: no third key now
    s.on(62, 'midi', 10);
    s.off(62, 'midi', 10);
    s.leader();
    expect(s.m.open).toBe(true);
    // 72 pressed before the mode? simulate a key whose on reached the app
    s.held.add(72);
    s.off(72);
    expect(s.delivered.at(-1)).toMatchObject({ type: 'off', pitch: 72 });
  });
});

describe('where the leader sits', () => {
  it('the two lowest white keys of the instrument', () => {
    expect(leaderKeys(21, 108, null)).toEqual({ keys: [21, 23], zone: 'low' });
    expect(leaderKeys(36, 96, null)).toEqual({ keys: [36, 38], zone: 'low' }); // 61 keys: C2 + D2
    expect(leaderKeys(28, 103, null)).toEqual({ keys: [28, 29], zone: 'low' }); // 76 keys: E1 + F1
    expect(leaderKeys(22, 108, null).keys).toEqual([23, 24]); // starts on a black key
  });

  it('moves to the top two keys when the piece reaches into the bottom zone (A0–H1)', () => {
    expect(leaderKeys(21, 108, 48)).toEqual({ keys: [21, 23], zone: 'low' });
    expect(leaderKeys(21, 108, 36)).toEqual({ keys: [21, 23], zone: 'low' }); // C2 is just above the zone
    expect(leaderKeys(21, 108, 35)).toEqual({ keys: [107, 108], zone: 'high' }); // H1
    expect(leaderKeys(21, 108, 28)).toEqual({ keys: [107, 108], zone: 'high' });
    expect(leaderKeys(36, 96, 40)).toEqual({ keys: [95, 96], zone: 'high' });
  });

  it('the top leader works like the bottom one', () => {
    const s = setup({ leader: [107, 108] });
    s.on(A0);
    s.on(H0, 'midi', 10);
    expect(s.m.open).toBe(false);
    s.on(108, 'midi', 300);
    s.on(107, 'midi', 30);
    expect(s.m.open).toBe(false); // A0 and H0 are still held: a third key is down
    s.off(A0);
    s.off(H0);
    s.off(107);
    s.off(108);
    s.on(108, 'midi', 300);
    s.on(107, 'midi', 30);
    expect(s.m.open).toBe(true);
  });
});

describe('bus interceptor', () => {
  it('an intercepted event reaches neither held, the stats nor the listeners; deliver() hands it on', () => {
    const seen: InputEvent[] = [];
    const offSub = bus.subscribe((e) => seen.push(e));
    const notes = bus.stats.notes;
    const offInt = bus.intercept((e) => e.type === 'on' && e.pitch === A0);
    bus.emit({ type: 'on', pitch: A0, vel: 50, t: 1, source: 'midi' });
    expect(seen).toEqual([]);
    expect(bus.held.has(A0)).toBe(false);
    expect(bus.stats.notes).toBe(notes);
    bus.emit({ type: 'on', pitch: 60, vel: 50, t: 2, source: 'midi' });
    expect(seen).toHaveLength(1);
    bus.deliver({ type: 'on', pitch: A0, vel: 50, t: 1, source: 'midi' });
    expect(seen).toHaveLength(2);
    expect(bus.held.has(A0)).toBe(true);
    offInt();
    bus.emit({ type: 'off', pitch: A0, t: 3, source: 'midi' });
    bus.emit({ type: 'off', pitch: 60, t: 3, source: 'midi' });
    expect(bus.held.size).toBe(0);
    offSub();
  });

  it('a failing interceptor does not lose the event', () => {
    const seen: InputEvent[] = [];
    const offSub = bus.subscribe((e) => seen.push(e));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const offInt = bus.intercept(() => {
      throw new Error('boom');
    });
    bus.emit({ type: 'cc', cc: 64, value: 0, t: 1, source: 'midi' });
    expect(seen).toHaveLength(1);
    offInt();
    offSub();
    err.mockRestore();
  });
});

describe('D and E', () => {
  it('run the page’s second and third action and close; unbound they do nothing and the mode stays open', () => {
    const s = setup();
    s.leader();
    s.on(50, 'midi', 200); // D
    expect(s.effects.slice(1)).toEqual([{ type: 'action', key: 'D' }, { type: 'close', reason: 'command' }]);
    s.off(A0);
    s.off(H0);
    s.leader();
    s.on(76, 'midi', 200); // E
    expect(s.effects.slice(-2)).toEqual([{ type: 'action', key: 'E' }, { type: 'close', reason: 'command' }]);

    const u = setup({}, {});
    u.leader();
    u.on(62, 'midi', 200);
    u.on(64, 'midi', 100);
    expect(u.effects.slice(1)).toEqual([{ type: 'ignored', pitch: 62 }, { type: 'ignored', pitch: 64 }]);
    expect(u.m.open).toBe(true);
  });
});

describe('abort a run by holding the leader', () => {
  const run = { locked: true, abortable: true };

  it(`holding both leader keys for ${HOLD_MS} ms aborts; the keys never reach the run, nor their note-offs`, () => {
    const s = setup(run);
    s.on(A0);
    expect(s.types()).toEqual([]);
    s.on(H0, 'midi', 300); // not a chord in time: a hold only needs both down together
    expect(s.types()).toEqual(['hold']);
    expect(s.effects[0]).toEqual({ type: 'hold', on: true });
    s.wait(HOLD_MS - 1);
    expect(s.types()).toEqual(['hold']);
    s.wait(1);
    expect(s.types()).toEqual(['hold', 'abort']);
    s.off(A0, 'midi', 100);
    s.off(H0);
    expect(s.delivered).toEqual([]);
    expect(s.m.open).toBe(false);
  });

  it('letting go too early aborts nothing; a single leader key is swallowed too (it is never a wrong note)', () => {
    const s = setup(run);
    s.on(A0);
    s.on(H0, 'midi', 20);
    s.wait(HOLD_MS - 100);
    s.off(H0);
    s.wait(1000);
    expect(s.types()).toEqual(['hold', 'hold']);
    expect(s.effects[1]).toEqual({ type: 'hold', on: false });
    s.off(A0);
    s.on(A0, 'midi', 100);
    s.off(A0, 'midi', 100);
    expect(s.delivered).toEqual([]);
  });

  it('the music goes on meanwhile: other keys pass through and do not stop the hold; a key between the two does', () => {
    const s = setup(run);
    s.on(60);
    s.leader();
    s.on(64, 'midi', 100);
    s.wait(HOLD_MS);
    expect(s.types()).toEqual(['hold', 'abort']);
    expect(s.delivered.map((e) => e.type === 'on' && e.pitch)).toEqual([60, 64]);

    const t = setup(run);
    t.leader();
    t.on(22, 'midi', 50); // A0, B0, H0: a forearm
    t.wait(HOLD_MS);
    expect(t.types()).toEqual(['hold', 'hold']);
    expect(t.delivered.map((e) => e.type === 'on' && e.pitch)).toEqual([22]);
  });

  it('does nothing when the run cannot be aborted (a timed run, the piece uses the leader keys) or is over', () => {
    const s = setup({ locked: true, abortable: false });
    s.leader();
    s.wait(HOLD_MS * 2);
    expect(s.types()).toEqual([]);
    expect(s.delivered).toHaveLength(2);

    const t = setup(run);
    t.leader();
    t.config.locked = false; // the run ended by itself during the hold
    t.wait(HOLD_MS);
    expect(t.types()).toEqual(['hold', 'hold']);
    // their note-offs are still swallowed
    t.off(A0);
    t.off(H0);
    expect(t.delivered).toEqual([]);
  });

  it('cancelHold() stops a hold under way', () => {
    const s = setup(run);
    s.leader();
    s.m.cancelHold();
    s.wait(HOLD_MS);
    expect(s.types()).toEqual(['hold', 'hold']);
  });

  it('zone check: the abort is only allowed when the music on screen uses neither leader key', () => {
    expect(abortAllowed([21, 23], null)).toBe(true);
    expect(abortAllowed([21, 23], [48, 60, 72])).toBe(true);
    expect(abortAllowed([21, 23], [22, 60])).toBe(true); // B0 is not a leader key
    expect(abortAllowed([21, 23], [23, 60])).toBe(false);
    // a piece down in the bass moves the leader up; there the top keys are checked
    const lk = leaderKeys(21, 108, 28).keys;
    expect(lk).toEqual([107, 108]);
    expect(abortAllowed(lk, [28, 60, 96])).toBe(true);
    expect(abortAllowed(lk, [28, 60, 108])).toBe(false);
  });
});

describe('hint labels', () => {
  const key = (l: readonly number[]) => l.join(',');

  it('single white keys around middle C first: c¹ … h¹, then c² … h²', () => {
    expect(hintLabels(0)).toEqual([]);
    expect(hintLabels(3)).toEqual([[60], [62], [64]]);
    expect(hintLabels(14)).toEqual(HINT_KEYS.map((p) => [p]));
    expect(HINT_KEYS.every((p) => [0, 2, 4, 5, 7, 9, 11].includes(p % 12))).toBe(true);
    expect(Math.min(...HINT_KEYS)).toBe(60);
    expect(Math.max(...HINT_KEYS)).toBe(83);
  });

  it('more than 14 targets: the top keys become prefixes of two-key labels, as few as needed', () => {
    const l = hintLabels(15);
    expect(l.slice(0, 13)).toEqual(HINT_KEYS.slice(0, 13).map((p) => [p]));
    expect(l.slice(13)).toEqual([[83, 60], [83, 62]]);
    expect(hintLabels(28).filter((x) => x.length === 1)).toHaveLength(12);
    expect(hintLabels(HINT_PAGE_SIZE).every((x) => x.length === 2)).toBe(true);
    expect(hintLabels(HINT_PAGE_SIZE + 50)).toHaveLength(HINT_PAGE_SIZE);
  });

  it('every count gets distinct labels, and no label is the start of another', () => {
    for (let n = 1; n <= HINT_PAGE_SIZE; n++) {
      const l = hintLabels(n);
      expect(l).toHaveLength(n);
      expect(new Set(l.map(key)).size).toBe(n);
      const singles = new Set(l.filter((x) => x.length === 1).map((x) => x[0]));
      expect(l.some((x) => x.length === 2 && singles.has(x[0]))).toBe(false);
    }
  });

  it('hintStep: a single picks, a prefix waits for the second key, anything else misses', () => {
    const l = hintLabels(20);
    expect(hintStep(l, null, 60)).toEqual({ kind: 'pick', index: 0 });
    expect(hintStep(l, null, 83)).toEqual({ kind: 'prefix', pitch: 83 });
    expect(hintStep(l, 83, 64)).toEqual({ kind: 'pick', index: 15 });
    expect(hintStep(l, 83, 79)).toEqual({ kind: 'miss' }); // only 7 pairs are in use
    expect(hintStep(l, null, 48)).toEqual({ kind: 'miss' }); // c, an octave too low
  });

  it('reading order: rows from the top, left to right inside a row', () => {
    const items = [{ id: 'c', top: 100, left: 10 }, { id: 'b', top: 12, left: 300 }, { id: 'a', top: 10, left: 20 }, { id: 'd', top: 105, left: 5 }];
    expect(readingOrder(items).map((x) => x.id)).toEqual(['a', 'b', 'd', 'c']);
  });
});

describe('hint mode in the machine', () => {
  const openHints = (count: number) => {
    const s = setup();
    s.leader();
    s.on(65, 'midi', 200); // F
    expect(s.m.currentMenu).toBe('hint');
    s.m.setHintCount(count);
    return s;
  };

  it('F opens it; the page then reports its targets and gets the labels', () => {
    const s = openHints(5);
    expect(s.effects.slice(1)).toEqual([{ type: 'menu', menu: 'hint' }, { type: 'hints', page: 0, pages: 1, labels: [[60], [62], [64], [65], [67]], prefix: null }]);
    s.on(64, 'midi', 100);
    expect(s.effects.slice(-2)).toEqual([{ type: 'hintPick', index: 2 }, { type: 'close', reason: 'command' }]);
    expect(s.delivered).toEqual([]);
  });

  it('two-key labels: the first key narrows, the second picks; a wrong second key starts over', () => {
    const s = openHints(20);
    s.on(83, 'midi', 100);
    expect(s.effects.at(-1)).toMatchObject({ type: 'hints', prefix: 83 });
    s.on(50, 'midi', 100); // d: no label
    expect(s.effects.at(-1)).toEqual({ type: 'ignored', pitch: 50 });
    expect(s.m.open).toBe(true);
    s.on(83, 'midi', 100);
    s.on(62, 'midi', 100);
    expect(s.effects.slice(-2)).toEqual([{ type: 'hintPick', index: 14 }, { type: 'close', reason: 'command' }]);
  });

  it('an A that labels nothing leaves it; an A that is a label picks', () => {
    const s = openHints(3);
    s.on(69, 'midi', 100); // a¹: only c¹ d¹ e¹ are labels
    expect(s.effects.at(-1)).toEqual({ type: 'close', reason: 'escape' });
    const t = openHints(6);
    t.on(69, 'midi', 100);
    expect(t.effects.slice(-2)).toEqual([{ type: 'hintPick', index: 5 }, { type: 'close', reason: 'command' }]);
    const u = openHints(6);
    u.on(57, 'midi', 100); // a: an octave below the labels
    expect(u.effects.at(-1)).toEqual({ type: 'close', reason: 'escape' });
  });

  it('the black keys page when one page is not enough', () => {
    const s = openHints(HINT_PAGE_SIZE + 4);
    expect(s.effects.at(-1)).toMatchObject({ type: 'hints', page: 0, pages: 2 });
    s.on(63, 'midi', 100); // Dis: on
    expect(s.effects.at(-1)).toEqual({ type: 'hints', page: 1, pages: 2, labels: [[60], [62], [64], [65]], prefix: null });
    s.on(65, 'midi', 100);
    expect(s.effects.slice(-2)).toEqual([{ type: 'hintPick', index: HINT_PAGE_SIZE + 3 }, { type: 'close', reason: 'command' }]);
    const t = openHints(10);
    t.on(61, 'midi', 100); // Cis with one page: nothing
    expect(t.effects.at(-1)).toEqual({ type: 'ignored', pitch: 61 });
  });

  it('the leader again, Esc and the timeout close it', () => {
    const s = openHints(4);
    s.off(A0);
    s.off(H0);
    s.leader();
    expect(s.effects.at(-1)).toEqual({ type: 'close', reason: 'leader' });
    const t = openHints(4);
    t.wait(TIMEOUT_MS);
    expect(t.effects.at(-1)).toEqual({ type: 'close', reason: 'timeout' });
  });
});
