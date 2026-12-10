import { describe, expect, it } from 'vitest';
import {
  ACCIDENTAL_DECK, accidentalCardId, accidentalDeck, accidentalWay, FAST_MS, READING_DECK, READING_STAGES, classifyReadingError, contrastCards, dueCount, isLearned, isScheduled, masteryStage, newCard, otherClefPitch, parseReadingCardId,
  personalFastMs, pickReadingCard, quality, readingCardId, reviewCard, slowMsFor, unlockedStage, type CardState,
} from '../../src/shared/srs';
import { mulberry32 } from '../../src/shared/rhythm';

const now = new Date('2026-03-02T10:00:00Z');
const MIN = 60_000;
const DAY = 86_400_000;
const at = (ms: number) => new Date(now.getTime() + ms);
const days = (c: CardState, ref = now) => (new Date(c.due).getTime() - ref.getTime()) / DAY;
const ok = (rtMs = 1000) => ({ correct: true, rtMs });

/** A card that was seen on day 1 and read correctly again on the following days. */
function learnedCard(id: string, start = now, extraDays = 1): CardState {
  let c = reviewCard(newCard(id, start), ok(900), start);
  for (let d = 1; d <= extraDays; d++) c = reviewCard(c, ok(900), new Date(start.getTime() + d * DAY));
  return c;
}

describe('card scheduling', () => {
  it('grades by correctness and reaction time, optionally against a personal threshold', () => {
    expect(quality(false, 500)).toBe(1);
    expect(quality(true, 900)).toBe(5);
    expect(quality(true, 2500)).toBe(4);
    expect(quality(true, 6000)).toBe(3);
    expect(quality(true, 1200, 1000)).toBe(4);
    expect(quality(true, 2400, 1000)).toBe(3);
    expect(slowMsFor(FAST_MS)).toBe(3500);
  });

  it('passes a learning step of ten minutes before the first day', () => {
    let c = reviewCard(newCard('r:t:60', now), ok(), now);
    expect(c).toMatchObject({ reps: 1, seen: 1, correct: 1, avgRtMs: 1000, retained: 0 });
    expect(days(c) * 1440).toBeCloseTo(10, 5);
    // again after the step: now it waits a day
    c = reviewCard(c, ok(), at(12 * MIN));
    expect(c).toMatchObject({ reps: 2, intervalDays: 1 });
    expect(days(c, at(12 * MIN))).toBeCloseTo(1, 5);
  });

  it('grows the interval only with scheduled reviews and from the time that really passed', () => {
    let c = reviewCard(newCard('r:t:60', now), ok(), now);
    c = reviewCard(c, ok(), at(DAY));
    expect(c).toMatchObject({ reps: 2, intervalDays: 1, retained: 1 });
    c = reviewCard(c, ok(), at(2 * DAY));
    expect(c.reps).toBe(3);
    expect(c.intervalDays).toBeGreaterThan(2);
    expect(c.intervalDays).toBeLessThan(3.5);
    expect(c.ease).toBeGreaterThan(2.3);
    // came back late and still knew it: the real gap counts
    const late = reviewCard(c, ok(), at(12 * DAY));
    expect(late.intervalDays).toBeGreaterThan(20);
    expect(late.intervalDays).toBeLessThanOrEqual(120);
  });

  it('ignores massed repetition: 20 reviews of 5 cards in one evening leave no interval above one day', () => {
    const ids = READING_STAGES[0].cards.map(([clef, p]) => readingCardId(clef, p));
    const cards = new Map<string, CardState>();
    // four passes through the five cards, a few seconds per answer, the passes spread over 40 minutes
    for (let i = 0; i < 20; i++) {
      const t = at(Math.floor(i / 5) * 13 * MIN + (i % 5) * 4000);
      const id = ids[i % 5];
      cards.set(id, reviewCard(cards.get(id) ?? newCard(id, t), ok(1100), t));
    }
    for (const c of cards.values()) {
      expect(c.seen).toBe(4);
      expect(c.correct).toBe(4);
      expect(c.intervalDays).toBeLessThanOrEqual(1);
      expect(c.reps).toBeLessThanOrEqual(2);
      expect(days(c)).toBeLessThanOrEqual(1.03);
      expect(isLearned(c)).toBe(false);
    }
    expect(unlockedStage(cards)).toBe(0);
    // within one four-second round nothing but the first sighting is scheduled
    let c = newCard('x', now);
    for (let i = 0; i < 20; i++) c = reviewCard(c, ok(), at(i * 4000));
    expect(c).toMatchObject({ reps: 1, seen: 20, correct: 20 });
    expect(c.intervalDays).toBeLessThan(0.01);
  });

  it('keeps statistics for unscheduled reviews but not the schedule', () => {
    const first = reviewCard(newCard('a', now), ok(1000), now);
    const again = reviewCard(first, ok(3000), at(30_000));
    expect(isScheduled(first, at(30_000))).toBe(false);
    expect(again).toMatchObject({ seen: 2, correct: 2, reps: first.reps, ease: first.ease, intervalDays: first.intervalDays, due: first.due });
    expect(again.avgRtMs).toBe(1600);
  });

  it('brings a wrong card back within the session and remembers the confusion', () => {
    let c = learnedCard('r:t:64');
    const easeBefore = c.ease;
    c = reviewCard(c, { correct: false, rtMs: 2000, answered: 67 }, at(DAY + 5000));
    expect(c).toMatchObject({ reps: 0, lapses: 1, intervalDays: 0, confusions: { 67: 1 } });
    expect(days(c, at(DAY + 5000))).toBeLessThan(0.01);
    expect(c.ease).toBeCloseTo(easeBefore - 0.2, 5);
    expect(c.avgRtMs).toBe(900);
    // a second wrong key while relearning is counted, but does not lower the ease again
    const twice = reviewCard(c, { correct: false, rtMs: 2000, answered: 67 }, at(DAY + 9000));
    expect(twice).toMatchObject({ lapses: 2, confusions: { 67: 2 } });
    expect(twice.ease).toBe(c.ease);
  });

  it('holds the interval for slow correct answers', () => {
    let c = learnedCard('a', now, 2);
    const before = c.intervalDays;
    const due = new Date(c.due);
    const slow = reviewCard(c, ok(8000), due);
    const fast = reviewCard(c, ok(800), due);
    expect(slow.intervalDays).toBe(before);
    expect(fast.intervalDays).toBeGreaterThan(before);
    expect(slow.ease).toBeLessThan(fast.ease);
    // slow on the learning step: stays there
    c = reviewCard(newCard('b', now), ok(900), now);
    const stay = reviewCard(c, ok(8000), at(11 * MIN));
    expect(stay.reps).toBe(1);
    expect(stay.intervalDays).toBeLessThan(0.01);
  });

  it('never lets ease or interval leave their bounds', () => {
    let c = newCard('a', now);
    for (let i = 0; i < 20; i++) c = reviewCard(c, { correct: false, rtMs: 1 }, at(i * DAY));
    expect(c.ease).toBe(1.3);
    let t = at(20 * DAY);
    for (let i = 0; i < 40; i++) {
      c = reviewCard(c, ok(1), t);
      t = new Date(c.due);
    }
    expect(c.ease).toBe(2.8);
    expect(c.intervalDays).toBe(120);
  });

  it('adapts the speed threshold to the own baseline', () => {
    const cards = (rt: number, n = 6) => Array.from({ length: n }, (_, i) => ({ ...learnedCard(`c${i}`), avgRtMs: rt }));
    expect(personalFastMs([])).toBe(1500);
    expect(personalFastMs(cards(1000, 4))).toBe(1500); // too little data
    expect(personalFastMs(cards(1000))).toBe(1100);
    expect(personalFastMs(cards(600))).toBe(900);
    expect(personalFastMs(cards(2500))).toBe(1500);
    // with a personal threshold 1.3 s is no longer "fast": the interval grows less
    const c = learnedCard('a', now, 2);
    const a = reviewCard(c, ok(1300), new Date(c.due));
    const b = reviewCard(c, ok(1300), new Date(c.due), { fastMs: 1000 });
    expect(b.ease).toBeLessThan(a.ease);
  });
});

describe('error classes', () => {
  it('maps a staff position to the other clef', () => {
    expect(otherClefPitch('treble', 64)).toBe(43); // bottom line: e¹ in treble, G in bass
    expect(otherClefPitch('bass', 43)).toBe(64);
    expect(otherClefPitch('treble', 60)).toBe(40);
  });

  it('classifies wrong answers', () => {
    expect(classifyReadingError('treble', 60, 72)).toBe('octave');
    expect(classifyReadingError('treble', 60, 48)).toBe('octave');
    expect(classifyReadingError('treble', 64, 65)).toBe('neighbor');
    expect(classifyReadingError('treble', 64, 62)).toBe('neighbor');
    expect(classifyReadingError('treble', 64, 43)).toBe('clef');
    expect(classifyReadingError('treble', 64, 55)).toBe('clef'); // read as bass, played an octave higher
    expect(classifyReadingError('bass', 48, 69)).toBe('clef');
    expect(classifyReadingError('treble', 66, 65)).toBe('accidental');
    expect(classifyReadingError('treble', 65, 66)).toBe('accidental');
    expect(classifyReadingError('treble', 60, 65)).toBe('other');
    expect(classifyReadingError('treble', 64, 67)).toBe('other'); // e¹ ↔ g¹: a line miscounted, not the bass clef
  });
});

describe('reading deck', () => {
  it('has unique ids that round-trip and a lesson for every stage', () => {
    expect(new Set(READING_DECK.map((c) => c.id)).size).toBe(READING_DECK.length);
    expect(parseReadingCardId(readingCardId('bass', 48))).toEqual({ clef: 'bass', pitch: 48 });
    expect(parseReadingCardId('x')).toBeNull();
    expect(READING_STAGES[0].cards.map((c) => c[1])).toEqual([60, 62, 64, 65, 67]);
    expect(READING_STAGES.every((s) => s.requires)).toBe(true);
    // accidentals come with u5-fis, ledger lines last
    expect(READING_STAGES.map((s) => s.id).slice(-2)).toEqual(['vorzeichen', 'hilfslinien']);
  });

  const learn = (ids: string[]) => new Map(ids.map((id) => [id, learnedCard(id)]));
  const stage0 = READING_DECK.filter((c) => c.stage === 0).map((c) => c.id);

  it('starts with the treble C position only', () => {
    const cards = new Map<string, CardState>();
    expect(unlockedStage(cards)).toBe(0);
    const rng = mulberry32(1);
    for (let i = 0; i < 50; i++) expect(pickReadingCard(cards, { now, rng }).stage).toBe(0);
    expect(dueCount(cards, now)).toBe(5);
  });

  it('counts a card as learned only after a correct scheduled review on a later day', () => {
    // same evening, even with the learning step passed: not learned
    let c = reviewCard(newCard(stage0[0], now), ok(), now);
    c = reviewCard(c, ok(), at(15 * MIN));
    expect(isLearned(c)).toBe(false);
    // next day
    c = reviewCard(c, ok(), at(DAY));
    expect(isLearned(c)).toBe(true);
    // a lapse un-learns it until it is answered again
    const lapsed = reviewCard(c, { correct: false, rtMs: 900, answered: 62 }, at(3 * DAY));
    expect(isLearned(lapsed)).toBe(false);
  });

  it('unlocks the bass clef once the first stage is learned', () => {
    expect(unlockedStage(learn(stage0.slice(0, 3)))).toBe(0);
    const cards = learn(stage0);
    expect(isLearned(cards.get(stage0[0]))).toBe(true);
    expect(unlockedStage(cards)).toBe(1);
    expect(dueCount(cards, at(DAY))).toBe(5); // the five new bass cards
    // the lesson gate can hold the trainer on an earlier stage
    expect(dueCount(cards, at(DAY), 0)).toBe(0);
    for (let i = 0; i < 30; i++) expect(pickReadingCard(cards, { now: at(DAY), stage: 0 }).stage).toBe(0);
  });

  it('never closes a stage again', () => {
    const cards = learn(stage0);
    expect(masteryStage(cards)).toBe(1);
    // two lapses: by the cards alone the stage would fall back
    for (const id of stage0.slice(0, 2)) cards.set(id, reviewCard(cards.get(id)!, { correct: false, rtMs: 900 }, at(3 * DAY)));
    expect(masteryStage(cards)).toBe(0);
    expect(unlockedStage(cards, 1)).toBe(1);
    expect(unlockedStage(new Map(), 3)).toBe(3);
    expect(unlockedStage(new Map(), 99)).toBe(READING_STAGES.length - 1);
  });

  it('never repeats the card that was just shown', () => {
    const cards = new Map<string, CardState>();
    const rng = mulberry32(7);
    let last: string | undefined;
    for (let i = 0; i < 100; i++) {
      const c = pickReadingCard(cards, { now, lastId: last, rng });
      expect(c.id).not.toBe(last);
      last = c.id;
    }
  });

  it('prefers weak and due cards over well-known ones', () => {
    const cards = learn(stage0.slice(0, 4));
    let weak = newCard(stage0[0], now);
    for (let i = 0; i < 4; i++) weak = reviewCard(weak, { correct: false, rtMs: 3000, answered: 62 }, new Date(now.getTime() - 3_600_000));
    cards.set(stage0[0], weak);
    const rng = mulberry32(3);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 400; i++) {
      const c = pickReadingCard(cards, { now, rng, sessionAccuracy: 0.6, introduced: 5 });
      counts[c.id] = (counts[c.id] ?? 0) + 1;
    }
    expect(counts[stage0[0]]).toBeGreaterThan(220);
    expect(counts[stage0[4]] ?? 0).toBe(0); // no new cards while accuracy is low
    // d¹ was played instead of c¹: it is part of the confusion pair and comes more often than the other known cards
    expect(counts[stage0[1]]).toBeGreaterThan(counts[stage0[2]]);
    expect(counts[stage0[1]]).toBeGreaterThan(counts[stage0[3]]);
  });

  it('shows the counter-note of a fresh confusion as a contrast pair', () => {
    const cards = learn(stage0);
    const card = READING_DECK.find((c) => c.id === readingCardId('treble', 64))!;
    expect(contrastCards(card, 67)).toEqual([readingCardId('treble', 67)]);
    expect(contrastCards(card, 55)).toEqual([readingCardId('bass', 55)]);
    expect(contrastCards(card, 30)).toEqual([]);
    const rng = mulberry32(11);
    let hits = 0;
    for (let i = 0; i < 400; i++) if (pickReadingCard(cards, { now, rng, stage: 0, lastId: card.id, contrast: contrastCards(card, 67) }).pitch === 67) hits++;
    expect(hits).toBeGreaterThan(200);
    // a counter-note outside the open stages is not forced in
    for (let i = 0; i < 50; i++) expect(pickReadingCard(cards, { now, rng, stage: 0, contrast: [readingCardId('bass', 55)] }).stage).toBe(0);
  });

  it('introduces new cards when things go well', () => {
    const cards = learn(stage0.slice(0, 4));
    const rng = mulberry32(5);
    let sawNew = false;
    for (let i = 0; i < 60; i++) if (pickReadingCard(cards, { now, rng, sessionAccuracy: 0.95, introduced: 0 }).id === stage0[4]) sawNew = true;
    expect(sawNew).toBe(true);
  });
});

describe('accidentals set', () => {
  it('spells every black key both ways in its own ids, apart from the staged deck', () => {
    expect(new Set(ACCIDENTAL_DECK.map((c) => c.id)).size).toBe(ACCIDENTAL_DECK.length);
    expect(accidentalCardId('treble', 66, 1)).toBe('r:t:66#');
    expect(accidentalCardId('treble', 66, -1)).toBe('r:t:66b');
    expect(parseReadingCardId('r:t:66#')).toEqual({ clef: 'treble', pitch: 66, acc: 1 });
    expect(parseReadingCardId('r:b:58b')).toEqual({ clef: 'bass', pitch: 58, acc: -1 });
    expect(parseReadingCardId('r:t:66x')).toBeNull();
    // the staged deck keeps its ids (stored progress) and never contains a spelled card
    const ids = new Set(READING_DECK.map((c) => c.id));
    expect(ACCIDENTAL_DECK.some((c) => ids.has(c.id))).toBe(false);
    expect(READING_DECK.every((c) => c.acc === undefined && parseReadingCardId(c.id)!.acc === undefined)).toBe(true);
    expect(ACCIDENTAL_DECK.every((c) => accidentalWay(c.pitch, c.acc) !== null)).toBe(true);
  });

  it('opens the bass cards with the bass clef lesson', () => {
    expect(accidentalDeck(new Set()).length).toBe(0);
    const treble = accidentalDeck(new Set(['u2-violinschluessel']));
    expect(treble.length).toBeGreaterThan(0);
    expect(treble.every((c) => c.clef === 'treble')).toBe(true);
    expect(accidentalDeck(new Set(['u2-violinschluessel', 'u3-bassschluessel'])).some((c) => c.clef === 'bass')).toBe(true);
    expect(accidentalDeck(new Set(), true).length).toBe(ACCIDENTAL_DECK.length);
  });

  it('does not change stages or due counts', () => {
    const cards = new Map<string, CardState>(ACCIDENTAL_DECK.map((c) => [c.id, newCard(c.id, now)]));
    expect(unlockedStage(cards)).toBe(0);
    expect(dueCount(cards, now)).toBe(5);
  });

  it('names the way from the letter to the black key', () => {
    expect(accidentalWay(66, 1)).toEqual({ base: 65, acc: 1, group: 'triplets' });
    expect(accidentalWay(66, -1)).toEqual({ base: 67, acc: -1, group: 'triplets' });
    expect(accidentalWay(63, -1)).toEqual({ base: 64, acc: -1, group: 'twins' });
    expect(accidentalWay(61)).toEqual({ base: 60, acc: 1, group: 'twins' }); // default spelling: cis
    expect(accidentalWay(70)).toEqual({ base: 71, acc: -1, group: 'triplets' }); // default spelling: b
    expect(accidentalWay(60)).toBeNull();
  });

  it('draws only from the given set and pairs both spellings of a confused key', () => {
    const deck = accidentalDeck(new Set(['u2-violinschluessel']));
    const rng = mulberry32(5);
    const cards = new Map<string, CardState>();
    for (let i = 0; i < 100; i++) expect(deck.map((c) => c.id)).toContain(pickReadingCard(cards, { now, rng, deck }).id);
    const fis = deck.find((c) => c.id === 'r:t:66#')!;
    expect(contrastCards(fis, 68, deck).sort()).toEqual(['r:t:68#', 'r:t:68b']);
    expect(contrastCards(fis, 67, deck)).toEqual([]);
  });
});
