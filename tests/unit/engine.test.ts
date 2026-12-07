import { describe, expect, it } from 'vitest';
import { WaitSession, hintLimit, hintedEvents, lowErrorLimit, replayWait } from '../../src/shared/engine/wait';
import { classifyWrong, durationErrorLimit, isGhost, judge, scorePlay, SCORING_VERSION, tendencyLimit, timeNotes, windowsFor } from '../../src/shared/engine/play';
import { scoreAttempt } from '../../src/shared/engine/attempt';
import type { RawEvent } from '../../src/shared/midi';
import { dynamicsReport } from '../../src/shared/engine/dynamics';
import { parseScoreText } from '../../src/shared/parser';
import { buildEvents, isFullSelection, selectNotes } from '../../src/shared/score';
import type { PlayedNote } from '../../src/shared/midi';

const twoHands = parseScoreText("R: c'4 d' e' f' | <e' g'>2 c'2  L: c1 | c2 g,2");

describe('score selection', () => {
  it('groups simultaneous notes of both hands into one event', () => {
    const ev = buildEvents(twoHands);
    expect(ev.map((e) => e.notes.map((n) => n.pitch))).toEqual([[48, 60], [62], [64], [65], [48, 64, 67], [43, 60]]);
  });
  it('filters by hand and measure range', () => {
    expect(buildEvents(twoHands, { hands: 'L' }).map((e) => e.notes[0].pitch)).toEqual([48, 48, 43]);
    expect(selectNotes(twoHands, { fromMeasure: 1, toMeasure: 1, hands: 'R' }).map((n) => n.pitch)).toEqual([64, 67, 60]);
  });
  it('knows whether a selection is the whole piece', () => {
    expect(isFullSelection(twoHands, {})).toBe(true);
    expect(isFullSelection(twoHands, { hands: 'R' })).toBe(false);
    expect(isFullSelection(twoHands, { fromMeasure: 1 })).toBe(false);
    const oneHand = parseScoreText("R: c'1");
    expect(isFullSelection(oneHand, { hands: 'R' })).toBe(true);
  });
});

describe('WaitSession (learn mode)', () => {
  it('advances only when the expected note is pressed', () => {
    const w = new WaitSession(buildEvents(parseScoreText("R: c'4 d' e' f'")));
    expect(w.noteOn(60, 0)).toMatchObject({ completed: 0, wrong: false, finished: false });
    expect(w.noteOn(64, 100)).toMatchObject({ wrong: true });
    expect(w.index).toBe(1);
    expect(w.noteOn(62, 200).completed).toBe(1);
    w.noteOn(64, 300);
    expect(w.noteOn(65, 400)).toMatchObject({ completed: 3, finished: true });
    const r = w.result();
    expect(r).toMatchObject({ wrongNotes: 1, totalNotes: 4, totalEvents: 4, lowError: true, durationMs: 400 });
    expect(r.wrongByEvent).toEqual([0, 1, 0, 0]);
    expect(r.troubleNotes).toEqual([1]);
  });

  it('waits for all notes of a chord, held together', () => {
    const w = new WaitSession(buildEvents(parseScoreText('L: <c e g>1')));
    expect(w.noteOn(48, 0).completed).toBeUndefined();
    expect(w.missing).toEqual([52, 55]);
    w.noteOn(52, 10);
    w.noteOff(48); // released too early: must be pressed again
    expect(w.noteOn(55, 20).completed).toBeUndefined();
    expect(w.noteOn(48, 30)).toMatchObject({ completed: 0, finished: true });
  });

  it('requires a fresh press for repeated notes', () => {
    const w = new WaitSession(buildEvents(parseScoreText("R: c'4 c' c' c'")));
    w.noteOn(60, 0);
    expect(w.index).toBe(1);
    // key still held – nothing happens until it is struck again
    w.noteOff(60);
    w.noteOn(60, 10);
    expect(w.index).toBe(2);
  });

  it('counts wrong notes but never blocks; many mistakes are not "low error"', () => {
    const w = new WaitSession(buildEvents(parseScoreText("R: c'4 d' e' f'")));
    for (const p of [61, 63, 60, 61, 62, 64, 65]) w.noteOn(p, 0);
    const r = w.result();
    expect(w.finished).toBe(true);
    expect(r.wrongNotes).toBe(3);
    expect(r.lowError).toBe(false);
    expect(r.wrongByMeasure).toEqual({ 0: 3 });
    expect(r.accuracy).toBeCloseTo(4 / 7);
  });

  it('is not low-error while unfinished', () => {
    const w = new WaitSession(buildEvents(parseScoreText("R: c'4 d' e' f'")));
    w.noteOn(60, 0);
    expect(w.result().lowError).toBe(false);
    expect(lowErrorLimit(10)).toBe(1);
    expect(lowErrorLimit(100)).toBe(6);
  });

  it('records the time per grip and the wrong keys per event', () => {
    const w = new WaitSession(buildEvents(parseScoreText("R: c'4 d' e' f'")), 1000);
    w.noteOn(60, 1400);
    w.noteOn(63, 2000);
    w.noteOn(62, 4200);
    w.noteOn(64, 4500);
    const r = w.result();
    expect(r.eventMs).toEqual([400, 2800, 300]);
    expect(r.wrongPitches).toEqual([[], [63], [], []]);
  });

  it('derives the shown key hints from hesitation and wrong keys', () => {
    const r = { eventMs: [400, 2800, 300, 2100], wrongByEvent: [0, 1, 0, 0] };
    expect(hintedEvents(r, 2000)).toEqual([1, 3]); // one wrong key, one long hesitation
    expect(hintedEvents(r, 0)).toEqual([0, 1, 2, 3]); // marking always on
    expect(hintedEvents(r, null)).toEqual([]); // switched off
    expect(hintedEvents({ eventMs: [100, 100], wrongByEvent: [0, 2] }, 2000)).toEqual([1]);
    expect(hintLimit(10)).toBe(2);
    expect(hintLimit(40)).toBe(6);
  });

  it('replays a stored event log to the same result', () => {
    const events = buildEvents(parseScoreText("R: c'4 d' <e' g'>2"));
    const raw: RawEvent[] = [[300, 1, 60, 70], [350, 0, 60, 0], [900, 1, 61, 60], [950, 0, 61, 0], [1500, 1, 62, 70], [1600, 0, 62, 0], [4000, 1, 64, 70], [4010, 1, 67, 70]];
    const r = replayWait(events, raw);
    expect(r).toMatchObject({ finished: true, wrongNotes: 1, totalNotes: 4, totalEvents: 3, lowError: true });
    expect(r.eventMs).toEqual([300, 1200, 2510]);
    expect(r.wrongPitches![1]).toEqual([61]);
    expect(replayWait(events, raw.slice(0, 5)).finished).toBe(false);
  });
});

describe('timing windows', () => {
  it('follows scoring version 2: max(40 ms, 1/16 beat), max(90 ms, 1/8 beat), max(140 ms, 20 %)', () => {
    expect(SCORING_VERSION).toBe(2);
    expect(windowsFor(500)).toMatchObject({ perfekt: 40, gut: 90, ok: 140 });
    const slow = windowsFor(1500);
    expect(slow.perfekt).toBeCloseTo(93.75);
    expect(slow.gut).toBeCloseTo(187.5);
    expect(slow.ok).toBeCloseTo(300);
    expect(slow.match).toBeGreaterThanOrEqual(slow.ok);
    // the same limit for "eilt/schleppt" everywhere (UI and teacher)
    expect(tendencyLimit(500)).toBe(24);
    expect(tendencyLimit(1500)).toBeCloseTo(56.25);
  });
  it('judges by absolute deviation', () => {
    const w = windowsFor(500);
    expect(judge(0, w)).toBe('perfekt');
    expect(judge(40, w)).toBe('perfekt');
    expect(judge(41, w)).toBe('gut');
    expect(judge(90, w)).toBe('gut');
    expect(judge(91, w)).toBe('ok');
    expect(judge(140, w)).toBe('ok');
    expect(judge(141, w)).toBe('verpasst');
  });
});

describe('scorePlay (play mode)', () => {
  const score = parseScoreText("R: c'4 d' e' f' | g'2 e'2");
  const beatMs = 600; // 100 bpm
  const expected = timeNotes(selectNotes(score), beatMs);
  const play = (offsets: (number | null)[], extra: PlayedNote[] = []): PlayedNote[] => [
    ...expected.flatMap((e, i) => (offsets[i] === null ? [] : [{ pitch: e.pitch, t: e.timeMs + (offsets[i] as number), vel: 70, off: e.timeMs + (offsets[i] as number) + e.durMs * 0.9 }])),
    ...extra,
  ];

  it('scores a perfect run as clean', () => {
    const r = scorePlay(expected, play([0, 5, -8, 12, 3, -4]), { beatMs });
    expect(r.counts).toEqual({ perfekt: 6, gut: 0, ok: 0, verpasst: 0 });
    expect(r).toMatchObject({ clean: true, accuracy: 1, timingScore: 1, wrongNotes: 0, tendency: 'ausgeglichen', shortReleases: 0 });
  });

  it('distinguishes perfekt, gut, ok and verpasst by offset', () => {
    const r = scorePlay(expected, play([0, 50, -100, 200, 0, 0]), { beatMs });
    expect(r.notes.map((n) => n.judgment)).toEqual(['perfekt', 'gut', 'ok', 'verpasst', 'perfekt', 'perfekt']);
    expect(r.notes[3].delta).toBe(200);
    expect(r.late).toBe(1);
    expect(r.early).toBe(0);
    expect(r.wrongNotes).toBe(0); // late but recognisable: not also a wrong note
    expect(r.clean).toBe(false);
  });

  it('counts missing notes and wrong pitches', () => {
    const r = scorePlay(expected, play([0, null, 0, 0, 0, 0], [{ pitch: 61, t: 600, vel: 60, off: 900 }]), { beatMs, measureAt: (t) => Math.floor(t / (4 * beatMs)) });
    expect(r.counts.verpasst).toBe(1);
    expect(r.notes[1].delta).toBeUndefined();
    expect(r.wrongNotes).toBe(1);
    expect(r.extras[0]).toMatchObject({ pitch: 61, measure: 0 });
    expect(r.accuracy).toBeCloseTo(5 / 7, 2);
    expect(r.clean).toBe(false);
    expect(r.measures[0]).toMatchObject({ measure: 0, notes: 4, missed: 1, wrong: 1 });
  });

  it('is not clean when fewer than 85 % are at least "gut"', () => {
    const r = scorePlay(expected, play([0, 0, 100, 0, 0, 0]), { beatMs });
    expect(r.counts.ok).toBe(1);
    expect(r.counts.verpasst).toBe(0);
    expect(r.goodShare).toBeCloseTo(5 / 6, 2);
    expect(r.clean).toBe(false);
  });

  it('stays clean with a few "gut" notes', () => {
    const big = timeNotes(selectNotes(parseScoreText("R: c'4 d' e' f' | g' f' e' d' | c' d' e' f' | g' f' e' d'")), beatMs);
    const played = big.map((e, i) => ({ pitch: e.pitch, t: e.timeMs + (i === 3 ? 60 : 0), vel: 64, off: e.timeMs + 500 }));
    const r = scorePlay(big, played, { beatMs });
    expect(r.counts).toMatchObject({ perfekt: 15, gut: 1 });
    expect(r.clean).toBe(true);
  });

  it('detects rushing and dragging', () => {
    expect(scorePlay(expected, play([-45, -50, -40, -55, -45, -50]), { beatMs }).tendency).toBe('eilt');
    const drag = scorePlay(expected, play([45, 50, 40, 55, 45, 50]), { beatMs });
    expect(drag.tendency).toBe('schleppt');
    expect(drag.meanDelta).toBeCloseTo(47.5, 1);
  });

  it('matches repeated pitches to the closest onset (greedy)', () => {
    const rep = timeNotes(selectNotes(parseScoreText("R: c'4 c' c' c'")), beatMs);
    const r = scorePlay(rep, [{ pitch: 60, t: 10, vel: 60 }, { pitch: 60, t: 1210, vel: 60 }, { pitch: 60, t: 1790, vel: 60 }], { beatMs });
    expect(r.notes.map((n) => n.judgment)).toEqual(['perfekt', 'verpasst', 'perfekt', 'perfekt']);
    expect(r.notes[1].delta).toBeUndefined();
  });

  it('flags notes released before half of their length', () => {
    const played = expected.map((e) => ({ pitch: e.pitch, t: e.timeMs, vel: 64, off: e.timeMs + (e.dur === 2 ? 300 : 500) }));
    const r = scorePlay(expected, played, { beatMs });
    expect(r.shortReleases).toBe(2);
    expect(r.notes[4]).toMatchObject({ shortRelease: true, heldRatio: 0.25 });
    expect(r.clean).toBe(true); // note length is information, not a miss
  });

  it('uses the sounding duration when the pedal holds a note', () => {
    const played = expected.map((e) => ({ pitch: e.pitch, t: e.timeMs, vel: 64, off: e.timeMs + 100, soundOff: e.timeMs + e.durMs }));
    expect(scorePlay(expected, played, { beatMs }).shortReleases).toBe(0);
  });

  it('reports velocity evenness and per-hand statistics', () => {
    const two = timeNotes(selectNotes(twoHands), beatMs);
    const played = two.map((e, i) => ({ pitch: e.pitch, t: e.timeMs + (e.hand === 'L' ? 40 : 0), vel: 60 + (i % 2) * 20, off: e.timeMs + e.durMs }));
    const r = scorePlay(two, played, { beatMs });
    expect(r.velocityMean).toBeGreaterThan(60);
    expect(r.velocityStd).toBeGreaterThan(5);
    expect(r.byHand.L).toMatchObject({ notes: 3, missed: 0, meanDelta: 40 });
    expect(r.byHand.R!.meanDelta).toBe(0);
  });

  it('ignores ghost notes (soft and very short) for "clean" but reports them', () => {
    const ghost: PlayedNote = { pitch: 61, t: 620, vel: 14, off: 650 };
    expect(isGhost(ghost)).toBe(true);
    expect(isGhost({ pitch: 61, t: 620, vel: 60, off: 650 })).toBe(false); // short but firm
    expect(isGhost({ pitch: 61, t: 620, vel: 14, off: 900 })).toBe(false); // soft but held
    expect(isGhost({ pitch: 61, t: 620, vel: 14 })).toBe(false); // still held
    const r = scorePlay(expected, play([0, 0, 0, 0, 0, 0], [ghost]), { beatMs, measureAt: () => 0 });
    expect(r).toMatchObject({ clean: true, wrongNotes: 0, ghostNotes: 1, accuracy: 1 });
    expect(r.extras[0]).toMatchObject({ pitch: 61, ghost: true, cls: 'ghost', vel: 14 });
    expect(r.measures[0].wrong).toBe(0);
    // the same key struck properly is a wrong note
    const firm = scorePlay(expected, play([0, 0, 0, 0, 0, 0], [{ ...ghost, vel: 70, off: 900 }]), { beatMs });
    expect(firm).toMatchObject({ clean: false, wrongNotes: 1, ghostNotes: 0 });
    expect(firm.extras[0].cls).toBe('extra');
  });

  it('classifies wrong keys by their relation to the note they replaced', () => {
    expect(classifyWrong(60, 62)).toBe('neighbour'); // c → d
    expect(classifyWrong(64, 65)).toBe('neighbour'); // e → f: both white
    expect(classifyWrong(66, 65)).toBe('accidental'); // fis → f
    expect(classifyWrong(60, 61)).toBe('accidental'); // c → cis
    expect(classifyWrong(60, 72)).toBe('octave');
    expect(classifyWrong(60, 36)).toBe('octave');
    expect(classifyWrong(60, 67)).toBe('other');
    // d' is replaced by cis' (accidental), f' by f'' (octave), g' is simply missing, plus one key out of nowhere
    const r = scorePlay(expected, play([0, null, 0, null, null, 0], [
      { pitch: 61, t: 610, vel: 70, off: 1000 }, { pitch: 77, t: 1790, vel: 70, off: 2200 }, { pitch: 50, t: 3300, vel: 70, off: 3500 },
    ]), { beatMs });
    expect(r.notes[1]).toMatchObject({ judgment: 'verpasst', errorClass: 'accidental', playedPitches: [61] });
    expect(r.notes[3]).toMatchObject({ errorClass: 'octave', playedPitches: [77] });
    expect(r.notes[4].errorClass).toBe('missed');
    expect(r.notes[4].playedPitches).toBeUndefined();
    expect(r.extras.map((x) => x.cls)).toEqual(['accidental', 'octave', 'extra']);
    expect(r.extras[0].insteadOf).toBe(expected[1].idx);
    expect(r.extras[2].insteadOf).toBeUndefined();
    expect(r.wrongNotes).toBe(3);
  });

  it('labels notes that were meant but far off as early or late', () => {
    const r = scorePlay(expected, play([0, 200, 0, -200, 0, 0]), { beatMs });
    expect(r.notes[1].errorClass).toBe('late');
    expect(r.notes[3].errorClass).toBe('early');
    expect(r.notes[0].errorClass).toBeUndefined();
  });

  it('measures the spread of chord onsets as information', () => {
    const two = timeNotes(selectNotes(twoHands), beatMs);
    const tight = scorePlay(two, two.map((e) => ({ pitch: e.pitch, t: e.timeMs, vel: 64, off: e.timeMs + e.durMs })), { beatMs });
    expect(tight.chordSpread).toEqual({ chords: 3, mean: 0, max: 0 });
    // the three-note chord is rolled over 80 ms
    const rolled = scorePlay(two, two.map((e, i) => ({ pitch: e.pitch, t: e.timeMs + (i >= 4 && i <= 6 ? (i - 4) * 40 : 0), vel: 64, off: e.timeMs + e.durMs })), { beatMs });
    expect(rolled.chordSpread).toMatchObject({ chords: 3, max: 80 });
    expect(rolled.chordSpread!.mean).toBeCloseTo(26.7, 1);
    expect(rolled.clean).toBe(true); // information only in version 2
    expect(scorePlay(expected, play([0, 0, 0, 0, 0, 0]), { beatMs }).chordSpread).toBeNull();
  });

  it('notices notes held into a rest of the same hand', () => {
    const rests = timeNotes(selectNotes(parseScoreText("R: c'4 r4 e'4 r4 | g'1")), beatMs);
    const held = scorePlay(rests, rests.map((e, i) => ({ pitch: e.pitch, t: e.timeMs, vel: 64, off: e.timeMs + (i === 0 ? 1100 : e.durMs * 0.9) })), { beatMs });
    expect(held.overHolds).toBe(1);
    expect(held.notes[0].overHold).toBe(true);
    expect(held.clean).toBe(true);
    // legato into the next note is not an over-hold
    const legato = scorePlay(expected, expected.map((e) => ({ pitch: e.pitch, t: e.timeMs, vel: 64, off: e.timeMs + e.durMs + 200 })), { beatMs });
    expect(legato.overHolds).toBe(0);
  });

  it('counts held durations towards "clean" only in exercises about duration (decision 3.4)', () => {
    const rests = timeNotes(selectNotes(parseScoreText("R: c'4 r4 e'4 r4 | g'2 r2 | r4 g' r e' | c'1")), beatMs);
    const playWith = (off: (i: number, durMs: number) => number, durationCounts?: boolean) =>
      scorePlay(rests, rests.map((e, i) => ({ pitch: e.pitch, t: e.timeMs, vel: 64, off: e.timeMs + off(i, e.durMs) })), { beatMs, durationCounts });
    // everything held as written: clean either way, and the result says that durations counted
    const good = playWith((_, d) => d * 0.9, true);
    expect(good).toMatchObject({ clean: true, durationCounts: true, durationFailed: false, overHolds: 0, shortReleases: 0 });
    // two notes held far into their rests: fine elsewhere, not clean where rests are the topic
    const sloppy = (flag?: boolean) => playWith((i, d) => (i < 2 ? d + 600 : d * 0.9), flag);
    expect(sloppy()).toMatchObject({ clean: true, overHolds: 2 });
    expect(sloppy().durationCounts).toBeUndefined();
    expect(sloppy(true)).toMatchObject({ clean: false, durationFailed: true, overHolds: 2, goodShare: 1 });
    // one slip is tolerated, so the star is not a lottery
    expect(playWith((i, d) => (i === 0 ? d + 600 : d * 0.9), true)).toMatchObject({ clean: true, overHolds: 1 });
    expect(durationErrorLimit(6)).toBe(1);
    expect(durationErrorLimit(32)).toBe(3);
    // too short counts the same way
    expect(playWith((i, d) => (i < 3 ? d * 0.2 : d * 0.9), true)).toMatchObject({ clean: false, durationFailed: true, shortReleases: 3 });
    // wrong notes are not blamed on the durations
    const wrong = scorePlay(rests, [...rests.map((e) => ({ pitch: e.pitch, t: e.timeMs, vel: 64, off: e.timeMs + e.durMs * 0.9 })), { pitch: 61, t: 500, vel: 80, off: 900 }], { beatMs, durationCounts: true });
    expect(wrong).toMatchObject({ clean: false, durationFailed: false });
  });

  it('judges staccato against half the written value and passes the flag of the score on', () => {
    const stacc = parseScoreText("R: c'4-. e'-. g'-. e'-. | c'4-. e'-. g'2");
    stacc.durationCounts = true;
    const ev = (hold: number): RawEvent[] => selectNotes(stacc)
      .flatMap((n) => [[n.start * 500, 1, n.pitch, 70], [n.start * 500 + (n.art === 'staccato' ? hold : n.dur * 450), 0, n.pitch, 0]] as RawEvent[])
      .sort((a, b) => a[0] - b[0]);
    const sel = { hands: 'both' as const, fromMeasure: 0, toMeasure: 1, bpm: 120 };
    // short and springy: clean
    expect(scoreAttempt(stacc, sel, ev(180))).toMatchObject({ clean: true, durationCounts: true, overHolds: 0 });
    // every "staccato" note held like legato: all notes and the timing are right, yet it is not staccato
    const held = scoreAttempt(stacc, sel, ev(480));
    expect(held.overHolds).toBeGreaterThanOrEqual(5);
    expect(held).toMatchObject({ clean: false, durationFailed: true });
    // the same playing on a score without the flag stays clean
    expect(scoreAttempt({ ...stacc, durationCounts: undefined }, sel, ev(480))).toMatchObject({ clean: true });
  });

  it('reports timing bias, spread and touch per hand', () => {
    const two = timeNotes(selectNotes(twoHands), beatMs);
    const played = two.map((e, i) => ({ pitch: e.pitch, t: e.timeMs + (e.hand === 'L' ? 30 : i % 2 ? -20 : 20), vel: e.hand === 'L' ? 50 : 80, off: e.timeMs + e.durMs }));
    const r = scorePlay(two, played, { beatMs });
    expect(r.byHand.L).toMatchObject({ meanDelta: 30, stdDelta: 0, velocityMean: 50, velocityStd: 0 });
    expect(r.byHand.R!.stdDelta).toBeGreaterThan(15);
    expect(r.handBalance).toBe(30);
  });

  it('knows the position of every note inside its measure', () => {
    const score = { ...parseScoreText("R: c'4 d' e' f' | g'2 e'2"), id: 'x', title: 'x' };
    const raw: RawEvent[] = selectNotes(score).flatMap((n) => [[n.start * 600, 1, n.pitch, 70], [n.start * 600 + 300, 0, n.pitch, 0]] as RawEvent[]);
    const r = scoreAttempt(score, { hands: 'both', fromMeasure: 0, toMeasure: 1, bpm: 100 }, raw);
    expect(r.version).toBe(2);
    expect(r.notes.map((n) => [n.measure, n.beat])).toEqual([[0, 1], [0, 2], [0, 3], [0, 4], [1, 1], [1, 3]]);
  });

  it('can ignore pitch for rhythm drills', () => {
    const r = scorePlay(expected, expected.map((e) => ({ pitch: 40, t: e.timeMs + 10, vel: 64 })), { beatMs, ignorePitch: true });
    expect(r.counts.perfekt).toBe(6);
  });

  it('handles an empty performance', () => {
    const r = scorePlay(expected, [], { beatMs });
    expect(r).toMatchObject({ clean: false, accuracy: 0, timingScore: 0, meanDelta: null, tendency: null, velocityMean: null });
    expect(r.counts.verpasst).toBe(6);
  });
});

describe('dynamicsReport', () => {
  const score = parseScoreText("R: c'4 d' e' f' | c'4 d' e' f'\nD: f:1 | p:1");
  it('compares loud and quiet sections', () => {
    const res = score.notes.map((_, idx) => ({ idx, vel: idx < 4 ? 90 : 50 }));
    const r = dynamicsReport(score, res)!;
    expect(r).toMatchObject({ loud: 90, quiet: 50, contrast: true });
    expect(r.sections.map((s) => s.notes)).toEqual([4, 4]);
  });
  it('reports missing contrast', () => {
    const r = dynamicsReport(score, score.notes.map((_, idx) => ({ idx, vel: 68 + (idx % 3) })))!;
    expect(r).toMatchObject({ contrast: false, measurable: true });
  });
  it('does not judge dynamics when every note arrives with the same velocity', () => {
    const r = dynamicsReport(score, score.notes.map((_, idx) => ({ idx, vel: 70 })))!;
    expect(r).toMatchObject({ contrast: null, measurable: false });
  });
  it('returns null without dynamic marks', () => {
    expect(dynamicsReport(parseScoreText("R: c'1"), [])).toBeNull();
  });
});
