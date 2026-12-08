// The mascot's decision logic: which event leads to which moves, variety without immediate repeats, cooldowns,
// stage-gated moves, calm moves while playing, motion levels, and the player's step/priority handling.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mascotBus } from '../../src/web/mascot/bus';
import { mascotMoveMsg, mascotSpeechMsg, mascotUiMsg } from '../../src/web/mascot/mascot.i18n';
import {
  BIG_MOVE_COOLDOWN_MS, effectiveMotion, EVENT_NAMES, IDLE_MOVES, MascotDirector, MascotPlayer, MOVE_NAMES, MOVES, mouthKey, practiceEvent, REACTIONS,
  scoreEvent, todayGreeting, variantsFor, type MascotEvent, type ReactContext,
} from '../../src/web/mascot/moves';

/** Deterministic random numbers. */
function seq(...xs: number[]) {
  let i = 0;
  return () => xs[i++ % xs.length]!;
}
const ctx = (over: Partial<ReactContext> = {}): ReactContext => ({ now: 0, stage: 5, motion: 'full', ...over });
const firstMoves = (d: MascotDirector, e: MascotEvent, n: number, step = BIG_MOVE_COOLDOWN_MS + 1) =>
  Array.from({ length: n }, (_, i) => d.plan(e, ctx({ now: i * step }))!.steps.map((s) => s.move).join('+'));

describe('mascot repertoire', () => {
  it('has a rich repertoire: 30+ moves, every reaction with variants', () => {
    expect(MOVE_NAMES.length).toBeGreaterThanOrEqual(30);
    for (const e of EVENT_NAMES) {
      if (['stageUp', 'waiting', 'playing'].includes(e)) continue;
      expect(REACTIONS[e].variants.length, e).toBeGreaterThanOrEqual(2);
    }
    expect(IDLE_MOVES.length).toBeGreaterThanOrEqual(4);
  });

  it('only uses known moves, and loops only inside sequences with a length', () => {
    for (const [e, def] of Object.entries(REACTIONS)) {
      for (const v of def.variants) {
        for (const step of v) {
          const move = Array.isArray(step) ? step[0] : step;
          expect(MOVES[move], `${e}: ${move}`).toBeDefined();
          if (v.length > 1 && MOVES[move].ms === 0) expect(Array.isArray(step), `${e}: loop ${move} needs a length`).toBe(true);
        }
      }
    }
  });

  it('has keyframes for every move in the stylesheet', () => {
    const css = readFileSync('src/web/mascot/mascot.css', 'utf8');
    for (const m of MOVE_NAMES) {
      if (m === 'idle') continue;
      expect(css, m).toContain(`[data-move="${m}"]`);
    }
  });

  it('has every speech line and label in German and English', () => {
    for (const e of EVENT_NAMES) {
      for (let i = 0; i < REACTIONS[e].lines; i++) {
        expect(mascotSpeechMsg.de, `${e}${i}`).toHaveProperty(`${e}${i}`);
        expect(mascotSpeechMsg.en, `${e}${i}`).toHaveProperty(`${e}${i}`);
      }
      expect(mascotMoveMsg.de).toHaveProperty(`ev${e}`);
    }
    for (const m of MOVE_NAMES) expect(mascotMoveMsg.en, m).toHaveProperty(m);
    for (const c of new Set(MOVE_NAMES.map((m) => MOVES[m].category))) expect(mascotUiMsg.de).toHaveProperty(`cat${c}`);
    // never shaming: no "bad" (only "not bad"), "wrong" or "fail" in the comfort lines
    for (const [k, v] of Object.entries(mascotSpeechMsg.en)) if (/^(mistakes|rough|nearMiss)/.test(k)) expect(v).not.toMatch(/(?<!not )\bbad\b|\bwrong|\bfail|\bpoor/i);
  });
});

describe('MascotDirector', () => {
  it('shows the signature variant first: a clean run celebrates', () => {
    const d = new MascotDirector(seq(0.5));
    expect(d.plan('cleanRun', ctx())!.steps[0]!.move).toBe('celebrate');
    expect(d.plan('greet', ctx({ now: 1 }))!.steps[0]!.move).toBe('wave');
    expect(d.plan('star', ctx({ now: 2 }))!.steps.map((s) => s.move)).toEqual(['surprised', 'celebrate']);
    expect(d.plan('stageUp', ctx({ now: 3 }))!.steps.map((s) => s.move)).toEqual(['surprised', 'levelUp']);
  });

  it('varies without immediate repeats', () => {
    const d = new MascotDirector(Math.random);
    for (const e of ['cleanRun', 'goodRun', 'mistakes', 'praise', 'greet'] as const) {
      const seen = firstMoves(d, e, 40);
      for (let i = 1; i < seen.length; i++) expect(seen[i], `${e} #${i}`).not.toBe(seen[i - 1]);
      expect(new Set(seen).size, e).toBeGreaterThanOrEqual(3);
    }
  });

  it('respects event cooldowns', () => {
    const d = new MascotDirector(seq(0.1));
    expect(d.plan('praise', ctx({ now: 0 }))).not.toBeNull();
    expect(d.plan('praise', ctx({ now: 300 }))).toBeNull();
    expect(d.plan('praise', ctx({ now: 900 }))).not.toBeNull();
    expect(d.plan('idleLong', ctx({ now: 1000 }))).not.toBeNull();
    expect(d.plan('idleLong', ctx({ now: 60_000 }))).toBeNull();
    expect(d.plan('idleLong', ctx({ now: 200_000 }))).not.toBeNull();
  });

  it('rate-limits whole-body moves but never a milestone', () => {
    const d = new MascotDirector(seq(0.3));
    expect(d.plan('cleanRun', ctx({ now: 0 }))!.steps[0]!.move).toBe('celebrate');
    // a second clean run right away: a calm variant (the fallback to "played well"), no second big jump
    const again = d.plan('cleanRun', ctx({ now: 1000 }))!;
    expect(again.steps.every((s) => MOVES[s.move].kind !== 'big')).toBe(true);
    expect(d.plan('milestone', ctx({ now: 1500 }))!.steps.map((s) => s.move)).toContain('fanfare');
  });

  it('allows only calm moves while an attempt runs', () => {
    const d = new MascotDirector(seq(0));
    expect(d.plan('cleanRun', ctx({ subtle: true }))).toBeNull();
    expect(d.plan('greet', ctx({ subtle: true }))).toBeNull();
    const p = d.plan('playing', ctx({ subtle: true }))!;
    expect(p.steps.map((s) => s.move)).toEqual(['tailMetronome']);
    expect(MOVES.tailMetronome.subtle).toBe(true);
  });

  it('does nothing when switched off', () => {
    const d = new MascotDirector();
    for (const e of EVENT_NAMES) expect(d.plan(e, ctx({ motion: 'off' })), e).toBeNull();
  });

  it('still reacts with reduced motion (the stylesheet shows poses instead of moves)', () => {
    expect(new MascotDirector().plan('cleanRun', ctx({ motion: 'reduced' }))).not.toBeNull();
  });

  it('uses accessory moves only from their stage on', () => {
    const moves = (stage: number) => variantsFor('praise', { stage }).flat().map((s) => s.move);
    expect(moves(0)).not.toContain('hatTip');
    expect(moves(0)).not.toContain('sparkle');
    expect(moves(4)).toContain('hatTip');
    expect(moves(4)).not.toContain('sparkle');
    expect(moves(5)).toContain('sparkle');
    expect(variantsFor('tip', { stage: 1 }).flat().map((s) => s.move)).toEqual(['think']);
  });

  it('greets by the time of day and with fireworks at the turn of the year', () => {
    const first = (date: Date) => variantsFor('greet', { stage: 0, date }).map((v) => v[0]!.move);
    expect(first(new Date(2026, 11, 7, 7, 30))).toContain('morningCoffee');
    expect(first(new Date(2026, 11, 7, 21, 0))).toContain('eveningPajama');
    expect(first(new Date(2026, 11, 7, 14, 0))).not.toContain('morningCoffee');
    expect(first(new Date(2026, 11, 31, 14, 0))[0]).toBe('fireworks');
  });

  it('dances to the tempo of the music', () => {
    const moves = (bpm: number) => variantsFor('listening', { stage: 0, bpm }).map((v) => v[0]!.move);
    expect(moves(60)).toContain('slowSway');
    expect(moves(60)).not.toContain('headbang');
    expect(moves(160)).toContain('headbang');
    expect(moves(100)).toContain('dance');
  });

  it('varies the speech lines', () => {
    const d = new MascotDirector(seq(0));
    const lines = Array.from({ length: 6 }, (_, i) => d.plan('goodRun', ctx({ now: i * 10_000 }))!.speech);
    for (let i = 1; i < lines.length; i++) expect(lines[i]).not.toBe(lines[i - 1]);
    expect(lines.every((l) => l && l.startsWith('goodRun'))).toBe(true);
    expect(d.plan('waiting', ctx())!.speech).toBeNull();
  });

  it('never picks the same idle behaviour twice in a row', () => {
    const d = new MascotDirector(Math.random);
    let last = '';
    for (let i = 0; i < 50; i++) {
      const m = d.idle();
      expect(m).not.toBe(last);
      expect(IDLE_MOVES).toContain(m);
      last = m;
    }
  });
});

describe('MascotPlayer', () => {
  it('plays a sequence step by step and returns to rest', () => {
    const p = new MascotPlayer(new MascotDirector(seq(0)));
    expect(p.trigger('star', ctx({ now: 0 }))).toBe(true);
    expect(p.state).toMatchObject({ move: 'surprised', event: 'star' });
    expect(p.state.speech).toMatch(/^star\d$/);
    expect(p.advance(500)).toBe(false);
    expect(p.advance(MOVES.surprised.ms)).toBe(true);
    expect(p.state.move).toBe('celebrate');
    p.advance(MOVES.surprised.ms + MOVES.celebrate.ms);
    expect(p.state).toMatchObject({ move: 'idle', event: null, speech: null });
    expect(p.nextDeadline()).toBeNull();
  });

  it('does not let a minor event interrupt a bigger reaction, but a milestone does', () => {
    const p = new MascotPlayer(new MascotDirector(seq(0)));
    p.trigger('cleanRun', ctx({ now: 0 }));
    expect(p.trigger('praise', ctx({ now: 100 }))).toBe(false);
    expect(p.state.move).toBe('celebrate');
    expect(p.trigger('milestone', ctx({ now: 200 }))).toBe(true);
    expect(p.state.move).toBe('surprised');
  });

  it('returns to an ambient loop after a reaction and stops it on request', () => {
    const p = new MascotPlayer(new MascotDirector(seq(0)));
    p.trigger('listening', ctx({ now: 0, bpm: 100 }));
    expect(p.state.move).toBe('dance');
    expect(p.nextDeadline()).toBeNull();
    p.trigger('goodRun', ctx({ now: 10 }));
    expect(p.state.move).toBe('hop');
    p.advance(10 + MOVES.hop.ms);
    expect(p.state.move).toBe('dance');
    p.stopAmbient('playing'); // a different loop: no effect
    expect(p.state.move).toBe('dance');
    p.stopAmbient('listening');
    expect(p.state.move).toBe('idle');
  });

  it('only idles when nothing else happens', () => {
    const p = new MascotPlayer(new MascotDirector(seq(0)));
    expect(p.idle('tailWag', 0)).toBe(true);
    p.advance(MOVES.tailWag.ms);
    p.trigger('goodRun', ctx({ now: 2000 }));
    expect(p.idle('earTwitch', 2100)).toBe(false);
  });

  it('wakes up after sleeping (long break)', () => {
    const p = new MascotPlayer(new MascotDirector(seq(0)));
    p.trigger('welcomeBack', ctx({ now: 0 }));
    expect(p.state.move).toBe('sleepy');
    p.advance(2400);
    expect(p.state.move).toBe('wakeStartled');
    p.advance(2400 + MOVES.wakeStartled.ms);
    expect(p.state.move).toBe('wave');
  });
});

describe('reaction mapping', () => {
  it('maps practice results to reactions', () => {
    expect(practiceEvent({ mode: 'play', clean: true, full: true, accuracy: 1 })).toBe('cleanRun');
    expect(practiceEvent({ mode: 'play', clean: true, full: false, accuracy: 1 })).toBe('goodRun');
    expect(practiceEvent({ mode: 'play', clean: true, full: false, accuracy: 1, events: ['passageReady'] })).toBe('cleanRun');
    expect(practiceEvent({ mode: 'play', clean: true, full: true, accuracy: 1, events: ['cleanRun', 'star1'] })).toBe('star');
    expect(practiceEvent({ mode: 'play', clean: false, full: true, accuracy: 0.9 })).toBe('goodRun');
    expect(practiceEvent({ mode: 'play', clean: false, full: true, accuracy: 0.75 })).toBe('nearMiss');
    expect(practiceEvent({ mode: 'play', clean: false, full: true, accuracy: 0.5 })).toBe('mistakes');
    expect(practiceEvent({ mode: 'play', clean: false, full: true, accuracy: 0.2 })).toBe('rough');
    expect(practiceEvent({ mode: 'learn', clean: true, full: true, accuracy: 1, finished: true })).toBe('goodRun');
    expect(practiceEvent({ mode: 'learn', clean: false, full: true, accuracy: 0.8, finished: true })).toBe('nearMiss');
    expect(practiceEvent({ mode: 'learn', clean: false, full: true, accuracy: 0.4, finished: true })).toBe('mistakes');
    expect(practiceEvent({ mode: 'learn', clean: false, full: true, accuracy: 0.4, finished: false })).toBeNull();
  });

  it('maps trainer scores to reactions', () => {
    expect(scoreEvent(1)).toBe('cleanRun');
    expect(scoreEvent(0.5, { clean: true })).toBe('cleanRun');
    expect(scoreEvent(0.9)).toBe('goodRun');
    expect(scoreEvent(0.7)).toBe('nearMiss');
    expect(scoreEvent(0.5)).toBe('mistakes');
    expect(scoreEvent(0)).toBe('rough');
  });

  it('greets once a day and is sleepy after a long break', () => {
    const base = { today: '2026-12-07', practisedToday: false, greetedOn: null };
    expect(todayGreeting({ ...base, lastPracticeBefore: '2026-12-06' })).toBe('greet');
    expect(todayGreeting({ ...base, lastPracticeBefore: null })).toBe('greet');
    expect(todayGreeting({ ...base, lastPracticeBefore: '2026-12-05' })).toBe('greet');
    expect(todayGreeting({ ...base, lastPracticeBefore: '2026-12-04' })).toBe('welcomeBack');
    expect(todayGreeting({ ...base, lastPracticeBefore: '2026-11-01', practisedToday: true })).toBe('greet');
    expect(todayGreeting({ ...base, lastPracticeBefore: '2026-11-01', greetedOn: '2026-12-07' })).toBeNull();
  });

  it('combines the setting with the system preference', () => {
    expect(effectiveMotion('full', false)).toBe('full');
    expect(effectiveMotion(undefined, false)).toBe('full');
    expect(effectiveMotion('full', true)).toBe('reduced');
    expect(effectiveMotion('reduced', false)).toBe('reduced');
    expect(effectiveMotion('off', true)).toBe('off');
    expect(effectiveMotion('off', false)).toBe('off');
  });

  it('lights the mouth key of the played pitch class', () => {
    expect(mouthKey(60)).toBe(0);
    expect(mouthKey(61)).toBe(1);
    expect(mouthKey(71)).toBe(11);
    expect(mouthKey(21)).toBe(9);
  });
});

describe('mascot bus', () => {
  it('delivers to the newest primary mascot, otherwise to the companions', () => {
    const got: string[] = [];
    const offC = mascotBus.subscribe((m) => got.push(`c:${m.event}`));
    mascotBus.emit('goodRun');
    const offA = mascotBus.subscribe((m) => got.push(`a:${m.event}`), { primary: true });
    const offB = mascotBus.subscribe((m) => got.push(`b:${m.event}`), { primary: true });
    mascotBus.emit('star');
    offB();
    mascotBus.emit('greet');
    offA();
    mascotBus.emit('milestone');
    offC();
    expect(got).toEqual(['c:goodRun', 'b:star', 'a:greet', 'c:milestone']);
  });
});
