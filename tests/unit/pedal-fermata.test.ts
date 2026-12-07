import { describe, expect, it } from 'vitest';
import { pedalMarks, scoreAttempt } from '../../src/shared/engine/attempt';
import { pedalErrorLimit, pedalWindowsFor } from '../../src/shared/engine/pedal';
import { FERMATA_HOLD_MIN, fermataMaxPause } from '../../src/shared/engine/play';
import { hasPedalEvents, notesFromRaw, pedalIntervals, type RawEvent } from '../../src/shared/midi';
import { parseScoreText } from '../../src/shared/parser';
import { actionsToRaw, performNotes } from '../../src/shared/perform';
import { buildEvents, measureCount, selectNotes, type Score } from '../../src/shared/score';
import { hintedEvents, replayWait, WaitSession } from '../../src/shared/engine/wait';
import { MidiKeyboardEmulator, type EmulatorAction } from '../../tools/midi-keyboard-emulator';

// four bars, one chord each, a pedal change on every bar line (like u13-pedal); 60 bpm = 1000 ms per beat
const PEDAL = parseScoreText(`
tempo: 60
R: e'2 g'2 | f'2 a'2 | d'2 f'2 | e'1 |
L: <c e g>1 | <c f a>1 | <h, f g>1 | <c e g>1 |
P: ped:1 | ped:1 | ped:1 | ped:1`);

const all = (score: Score, bpm = 60) => ({ hands: 'both' as const, fromMeasure: 0, toMeasure: measureCount(score) - 1, bpm });

/** The notes played exactly in time, held for `art` of their value. */
function play(score: Score, art = 0.9, bpm = 60, offsetMs?: (start: number) => number): RawEvent[] {
  return actionsToRaw(performNotes(selectNotes(score), { beatMs: 60_000 / bpm, articulation: art, offsetMs: offsetMs && ((n) => offsetMs(n.start)) }));
}

const down = (t: number): RawEvent => [t, 2, 64, 127];
const up = (t: number): RawEvent => [t, 2, 64, 0];

/** Legato pedal: down `after` ms after each bar line, up again just after the next attack. */
function legatoPedal(bars: number, after = 150, barMs = 4000): RawEvent[] {
  const out: RawEvent[] = [down(after)];
  for (let b = 1; b < bars; b++) out.push(up(b * barMs + 40), down(b * barMs + after));
  out.push(up(bars * barMs + 100));
  return out;
}

describe('pedal messages', () => {
  it('turns CC 64 into down stretches and knows whether a pedal was heard', () => {
    const ev: RawEvent[] = [down(100), [150, 2, 64, 100], up(900), [950, 2, 67, 127], down(1000)];
    expect(pedalIntervals(ev)).toEqual([{ down: 100, up: 900 }, { down: 1000, up: null }]);
    expect(hasPedalEvents(ev)).toBe(true);
    expect(hasPedalEvents([[0, 2, 67, 127], [10, 1, 60, 80]])).toBe(false);
  });

  it('a note let go under a pedal that is never lifted keeps sounding (sustained)', () => {
    const notes = notesFromRaw([down(0), [10, 1, 60, 80], [200, 0, 60, 0]]);
    expect(notes[0]).toMatchObject({ off: 200, sustained: true });
    expect(notes[0].soundOff).toBeUndefined();
  });

  it('finds the written marks of a selection: changes, gaps, marks of a loop', () => {
    const s = parseScoreText("tempo: 60\nR: c'1 | c'1 | c'1 |\nP: ped:2 _:2 | ped:1 | ped:1");
    const m = pedalMarks(s, { fromMeasure: 0, toMeasure: 2 }, 1000);
    expect(m.spans.map((x) => [x.start, x.end, x.change])).toEqual([[0, 2000, false], [4000, 8000, false], [8000, 12000, true]]);
    expect(m.gaps.map((g) => [g.start, g.end])).toEqual([[2000, 4000]]);
    const loop = pedalMarks(s, { fromMeasure: 2, toMeasure: 2 }, 1000);
    // a loop starts fresh: the first mark is a plain press, not a change
    expect(loop.spans.map((x) => [x.start, x.end, x.change])).toEqual([[0, 4000, false]]);
  });
});

describe('pedal in play mode', () => {
  it('legato pedal on every change: all spans ok, clean', () => {
    const r = scoreAttempt(PEDAL, all(PEDAL), [...play(PEDAL), ...legatoPedal(4)]);
    expect(r.pedal).toMatchObject({ total: 4, heard: true, counts: true, ok: 4, late: 0, early: 0, missing: 0, blurred: 0 });
    expect(r.pedal!.spans.map((s) => s.change)).toEqual([false, true, true, true]);
    expect(r.pedal!.spans[1].downDelta).toBe(150);
    expect(r.clean).toBe(true);
  });

  it('pressed late is judged late but still clean (beginners)', () => {
    const w = pedalWindowsFor(1000);
    const r = scoreAttempt(PEDAL, all(PEDAL), [...play(PEDAL), ...legatoPedal(4, w.okLate + 500)]);
    expect(r.pedal).toMatchObject({ ok: 0, late: 4, missing: 0 });
    expect(r.clean).toBe(true);
  });

  it('held straight through the changes: missing, the run is not clean although the notes are', () => {
    const r = scoreAttempt(PEDAL, all(PEDAL), [...play(PEDAL), down(150), up(16_100)]);
    expect(r.pedal).toMatchObject({ ok: 1, missing: 3, failed: true });
    expect(r.counts.verpasst).toBe(0);
    expect(r.clean).toBe(false);
  });

  it('one missing change out of four is forgiven', () => {
    expect(pedalErrorLimit(4)).toBe(1);
    const ev = [down(150), up(4040), down(4150), up(12_040), down(12_150), up(16_100)]; // no change at bar 3
    const r = scoreAttempt(PEDAL, all(PEDAL), [...play(PEDAL), ...ev]);
    expect(r.pedal).toMatchObject({ ok: 3, missing: 1 });
    expect(r.clean).toBe(true);
  });

  it('changed before the new chord (catches the old harmony) or let go too soon: early', () => {
    const ev = [down(150), up(3400), down(3500), up(8040), down(8150), up(9000), up(16_100)];
    const r = scoreAttempt(PEDAL, all(PEDAL), [...play(PEDAL), ...ev]);
    // bar 2: re-pressed 500 ms before the attack; bar 3: lifted after one beat and never pressed again
    expect(r.pedal!.spans.map((s) => s.judgment)).toEqual(['ok', 'early', 'early', 'missing']);
    expect(r.clean).toBe(false);
  });

  it('pedal held where none is written is only a hint', () => {
    const s = parseScoreText("tempo: 60\nR: c'2 e'2 | g'2 e'2 | c'1 |\nP: ped:1 | _:1 | ped:1");
    const r = scoreAttempt(s, all(s), [...play(s), down(100), up(12_100)]);
    expect(r.pedal).toMatchObject({ total: 2, blurred: 1 });
    expect(r.pedal!.blurs[0]).toMatchObject({ startBeat: 4, endBeat: 8, measure: 1 });
    // the second span is fine: the pedal is down at its start
    expect(r.pedal!.spans.map((x) => x.judgment)).toEqual(['ok', 'ok']);
    expect(r.clean).toBe(true);
  });

  it('without any pedal message the marks do not count (keyboard without pedal, on-screen keys)', () => {
    const r = scoreAttempt(PEDAL, all(PEDAL), play(PEDAL));
    expect(r.pedal).toMatchObject({ total: 4, heard: false, counts: false, missing: 0, spans: [] });
    expect(r.clean).toBe(true);
  });

  it("the setting 'on' (a pedal is connected) counts a run without pedal; 'off' never evaluates", () => {
    const on = scoreAttempt(PEDAL, all(PEDAL), play(PEDAL), { pedal: 'on' });
    expect(on.pedal).toMatchObject({ heard: false, counts: true, missing: 4, failed: true });
    expect(on.clean).toBe(false);
    const off = scoreAttempt(PEDAL, all(PEDAL), [...play(PEDAL), down(150), up(16_100)], { pedal: 'off' });
    expect(off.pedal).toBeUndefined();
    expect(off.clean).toBe(true);
  });

  it('pieces without pedal marks have no pedal result', () => {
    const s = parseScoreText("tempo: 60\nR: c'4 d' e' f'");
    expect(scoreAttempt(s, all(s), [...play(s), down(0), up(3000)]).pedal).toBeUndefined();
  });

  it('a loop judges only the marks inside it', () => {
    const r = scoreAttempt(PEDAL, { hands: 'both', fromMeasure: 2, toMeasure: 3, bpm: 60 }, [
      ...actionsToRaw(performNotes(selectNotes(PEDAL, { fromMeasure: 2, toMeasure: 3 }), { beatMs: 1000, originBeat: 8 })),
      ...legatoPedal(2),
    ]);
    expect(r.pedal).toMatchObject({ total: 2, ok: 2 });
  });
});

describe('note durations with the pedal', () => {
  const DUR = parseScoreText("tempo: 60\nR: c'2 e'2 | g'2 e'2 | c'1 |\nP: ped:1 | ped:1 | ped:1");
  const durSel = all(DUR);

  it('short key releases under the pedal are no duration error', () => {
    const withPedal = scoreAttempt({ ...DUR, durationCounts: true }, durSel, [...play(DUR, 0.3), ...legatoPedal(3)]);
    expect(withPedal.shortReleases).toBe(0);
    expect(withPedal.clean).toBe(true);
    const without = scoreAttempt({ ...DUR, durationCounts: true }, durSel, play(DUR, 0.3));
    expect(without.shortReleases).toBe(5);
    expect(without.durationFailed).toBe(true);
  });

  it('a pedal never lifted keeps the notes sounding: not short', () => {
    const r = scoreAttempt({ ...DUR, durationCounts: true }, durSel, [...play(DUR, 0.3), down(50)]);
    expect(r.shortReleases).toBe(0);
  });

  it('sound carried into a rest by a written pedal mark is no over-hold; by an unwritten pedal it is', () => {
    const s = parseScoreText("tempo: 60\nR: c'2 r2 | e'2 r2 | g'1 |\nP: ped:1 | _:1 | _:1");
    const ev = [...play(s, 0.9), down(100), up(3900), down(4100), up(9000)];
    const r = scoreAttempt({ ...s, durationCounts: true }, all(s), ev, { pedal: 'off' });
    // with the pedal not evaluated both notes ring into their rests
    expect(r.overHolds).toBe(2);
    const judged = scoreAttempt({ ...s, durationCounts: true }, all(s), ev);
    expect(judged.notes.map((n) => !!n.overHold)).toEqual([false, true, false]);
    expect(judged.pedal!.blurred).toBe(1);
  });
});

// three quarter notes with a fermata on the half note, then a bar that should follow the pause
const FERM = parseScoreText("tempo: 60\nR: c'4 d' e'2-^ | f'4 g' a'2 |");

/** Play FERM: the fermata note held `holdMs`, the second bar `pauseMs` later than written. */
function playFermata(holdMs: number, pauseMs: number, offsetsAfter = 0): RawEvent[] {
  return [
    [0, 1, 60, 80], [900, 0, 60, 0], [1000, 1, 62, 80], [1900, 0, 62, 0], [2000, 1, 64, 80], [2000 + holdMs, 0, 64, 0],
    ...[[65, 4000], [67, 5000], [69, 6000]].flatMap(([p, t]) => [[t + pauseMs + offsetsAfter, 1, p, 80], [t + pauseMs + 900, 0, p, 0]] as RawEvent[]),
  ];
}

describe('fermata in play mode', () => {
  it('a held fermata moves the timeline: the notes after it are on time', () => {
    const r = scoreAttempt(FERM, all(FERM), playFermata(3500, 1500));
    expect(r.fermata).toMatchObject({ total: 1, held: 1, short: 0, counts: false });
    expect(r.fermata!.points[0]).toMatchObject({ idx: 2, measure: 0, heldRatio: 1.75, held: true, pauseMs: 1500, beat: 3 });
    expect(r.counts.perfekt).toBe(6);
    expect(r.clean).toBe(true);
    expect(r.notes[2]).toMatchObject({ fermata: true, fermataHeld: true });
    expect(r.overHolds).toBe(0);
  });

  it('timing after the fermata is judged from where the music went on', () => {
    // the bar after the pause is played 300 ms late against its first note: the rest follows the first note
    const ev = playFermata(3000, 1000).map((e): RawEvent => (e[1] === 1 && e[2] === 67 ? [e[0] + 200, 1, 67, 80] : e));
    const r = scoreAttempt(FERM, all(FERM), ev);
    expect(r.notes[3].delta).toBe(0);
    expect(r.notes[4].delta).toBe(200);
  });

  it('a fermata held too short is a hint only', () => {
    const r = scoreAttempt(FERM, all(FERM), playFermata(1800, 0));
    expect(r.fermata).toMatchObject({ held: 0, short: 1 });
    expect(r.fermata!.points[0].heldRatio).toBe(0.9);
    expect(r.notes[2].fermataHeld).toBe(false);
    expect(r.clean).toBe(true);
  });

  it('… unless the fermata is the topic of the exercise', () => {
    const r = scoreAttempt({ ...FERM, fermataCounts: true }, all(FERM), playFermata(1800, 0));
    expect(r.fermata).toMatchObject({ counts: true, short: 1, failed: true });
    expect(r.clean).toBe(false);
    const held = scoreAttempt({ ...FERM, fermataCounts: true }, all(FERM), playFermata(3200, 1200));
    expect(held.fermata!.short).toBe(0);
    expect(held.clean).toBe(true);
    expect(FERMATA_HOLD_MIN).toBeLessThanOrEqual(1.5);
  });

  it('the pause is bounded: far too long a wait makes the next notes late', () => {
    const max = fermataMaxPause(2000, 1000);
    const r = scoreAttempt(FERM, all(FERM), playFermata(6000, max + 400));
    expect(r.fermata!.points[0].pauseMs).toBe(max);
    expect(r.notes[3].delta).toBe(400);
    expect(r.notes[3].judgment).toBe('verpasst');
    expect(r.notes[3].errorClass).toBe('late');
  });

  it('notes ending with a fermata may ring into its pause; a final fermata still held at the end counts as held', () => {
    const s = parseScoreText("tempo: 60\nR: c'2 e'2-^ | g'1-^ |\nL: c1 | c1 |");
    const ev: RawEvent[] = [
      [0, 1, 48, 70], [0, 1, 60, 80], [1900, 0, 60, 0], [2000, 1, 64, 80], [5800, 0, 64, 0], [5800, 0, 48, 0],
      [6000, 1, 55 + 12, 80], [6000, 1, 48, 70],
    ];
    const r = scoreAttempt({ ...s, durationCounts: true }, all(s), ev);
    expect(r.fermata!.points.map((p) => [p.held, p.pauseMs])).toEqual([[true, 2000], [true, 0]]);
    expect(r.overHolds).toBe(0);
    expect(r.counts.verpasst).toBe(0);
  });

  it('pedal marks after a fermata move with the pause', () => {
    const s = parseScoreText("tempo: 60\nR: c'2 e'2-^ | g'1 |\nP: ped:1 | ped:1");
    const ev: RawEvent[] = [[0, 1, 60, 80], [1900, 0, 60, 0], [2000, 1, 64, 80], [5900, 0, 64, 0], [6000, 1, 67, 80], [9900, 0, 67, 0], down(150), up(6040), down(6200), up(10_000)];
    const r = scoreAttempt(s, all(s), ev);
    expect(r.fermata!.points[0].pauseMs).toBe(2000);
    expect(r.pedal).toMatchObject({ ok: 2, missing: 0 });
    expect(r.pedal!.spans[1].downDelta).toBe(200);
  });
});

describe('learn mode (waiting): fermata and pedal', () => {
  it('the time until the grip after a fermata runs from the release, so a long hold is no hesitation', () => {
    const w = new WaitSession(buildEvents(FERM), 0);
    w.noteOn(60, 100);
    w.noteOff(60, 500);
    w.noteOn(62, 900);
    w.noteOff(62, 1300);
    w.noteOn(64, 1700);
    expect(w.holdingFermata).toBe(true);
    expect(w.noteOff(64, 6700)).toBe(true);
    expect(w.holdingFermata).toBe(false);
    w.noteOn(65, 7300);
    expect(w.result().eventMs).toEqual([100, 800, 800, 600]);
    // replayed from the event log the server gets the same
    const raw: RawEvent[] = [[100, 1, 60, 80], [500, 0, 60, 0], [900, 1, 62, 80], [1300, 0, 62, 0], [1700, 1, 64, 80], [6700, 0, 64, 0], [7300, 1, 65, 80]];
    expect(replayWait(buildEvents(FERM), raw).eventMs).toEqual([100, 800, 800, 600]);
    // and the hint rule (hesitation ≥ 2 s) does not fire after the fermata
    expect(hintedEvents(w.result(), 2000)).toEqual([]);
  });

  it('pedal marks: pressed or changed after the grip that starts them (information only)', () => {
    const events = buildEvents(PEDAL);
    const chord = (i: number, t: number): RawEvent[] => events[i].notes.map((n): RawEvent => [t, 1, n.pitch, 70]);
    const release = (i: number, t: number): RawEvent[] => events[i].notes.map((n): RawEvent => [t, 0, n.pitch, 0]);
    // events: 0 bar 1 chord, 1 g', 2 bar 2 chord, 3 a', 4 bar 3 chord, 5 f', 6 bar 4 chord
    const raw: RawEvent[] = [
      ...chord(0, 0), down(200), ...release(0, 900), ...chord(1, 1000), ...release(1, 1500),
      ...chord(2, 2000), up(2100), down(2300), ...release(2, 2900), ...chord(3, 3000), ...release(3, 3500),
      ...chord(4, 4000), ...release(4, 4900), ...chord(5, 5000), ...release(5, 5500), // no change at bar 3
      ...chord(6, 6000), up(6100), down(6200),
    ];
    const r = replayWait(events, raw, { pedals: PEDAL.pedals });
    expect(r.finished).toBe(true);
    expect(r.pedal).toEqual({ total: 3, ok: 2 });
    expect(r.lowError).toBe(true);
    // nothing heard: no pedal information
    expect(replayWait(events, raw.filter((e) => e[1] !== 2), { pedals: PEDAL.pedals }).pedal).toBeUndefined();
  });
});

describe('MIDI keyboard emulator: pedal and fermata actions (used by the end-to-end tests)', () => {
  const emu = new MidiKeyboardEmulator({ device: '/dev/null', seed: 3 });
  const toRaw = (actions: EmulatorAction[]): RawEvent[] =>
    actions.map((a): RawEvent => (a.kind === 'pedal' ? [a.t, 2, 64, a.down ? 127 : 0] : [a.t, a.kind === 'on' ? 1 : 0, a.pitch, a.vel]));

  it('treads a legato pedal at the written marks; skipped marks are held through', () => {
    const opts = { bpm: 60, pedal: {} };
    const good = scoreAttempt(PEDAL, all(PEDAL), toRaw([...emu.scoreActions(PEDAL, opts), ...emu.pedalActions(PEDAL, opts)]));
    expect(good.pedal).toMatchObject({ ok: 4, missing: 0 });
    expect(good.clean).toBe(true);
    const held = { bpm: 60, pedal: { skipMarks: [2, 3] } };
    const bad = scoreAttempt(PEDAL, all(PEDAL), toRaw([...emu.scoreActions(PEDAL, held), ...emu.pedalActions(PEDAL, held)]));
    expect(bad.pedal).toMatchObject({ ok: 2, missing: 2, failed: true });
  });

  it('holds fermata notes longer', () => {
    const r = scoreAttempt(FERM, all(FERM), toRaw(emu.scoreActions(FERM, { bpm: 60, fermataHold: 1.8 })));
    expect(r.fermata!.points[0].heldRatio).toBe(1.8);
  });
});
