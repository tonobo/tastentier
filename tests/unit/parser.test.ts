import { describe, expect, it } from 'vitest';
import { parseKeySig, parseScoreText, ScoreParseError, slug } from '../../src/shared/parser';
import { buildEvents, measureCount, measureOf, totalBeats } from '../../src/shared/score';

describe('parseScoreText', () => {
  it('parses the example from the spec', () => {
    const s = parseScoreText("R: c'4 d'4 e'4 f'4 | g'2 g'2  L: c2 g,2 | c1");
    expect(s.notes.filter((n) => n.hand === 'R').map((n) => n.pitch)).toEqual([60, 62, 64, 65, 67, 67]);
    expect(s.notes.filter((n) => n.hand === 'L').map((n) => [n.pitch, n.start, n.dur])).toEqual([[48, 0, 2], [43, 2, 2], [48, 4, 4]]);
    expect(s.timeSig).toEqual([4, 4]);
    expect(s.clefs).toEqual({ R: 'treble', L: 'bass' });
    expect(measureCount(s)).toBe(2);
  });

  it('uses German note names: h is B natural, b is B flat', () => {
    const s = parseScoreText("R: h4 b4 his4 ces'4");
    expect(s.notes.map((n) => n.pitch)).toEqual([59, 58, 60, 59]);
  });

  it('handles sharps and flats (cis, es, as, fis, ges)', () => {
    const s = parseScoreText("R: cis'4 es'4 as'4 fis'4 | ges'4 dis'4 ais'4 des'4");
    expect(s.notes.map((n) => n.pitch).sort((a, b) => a - b)).toEqual([61, 61, 63, 63, 66, 66, 68, 70]);
  });

  it('handles octave marks', () => {
    const s = parseScoreText("R: c,,4 c,4 c4 c'4 | c''4 c'''4 r2");
    expect(s.notes.map((n) => n.pitch)).toEqual([24, 36, 48, 60, 72, 84]);
  });

  it('keeps the previous duration when none is given and supports dots', () => {
    const s = parseScoreText("R: c'4. d'8 e'2 | f'8 g' a' h' c''2");
    expect(s.notes.map((n) => n.dur)).toEqual([1.5, 0.5, 2, 0.5, 0.5, 0.5, 0.5, 2]);
    expect(s.notes.map((n) => n.start)).toEqual([0, 1.5, 2, 4, 4.5, 5, 5.5, 6]);
  });

  it('supports rests, sixteenths and double dots', () => {
    const s = parseScoreText("R: r4 c'16 d' e' f' g'4.. a'16 | c'1");
    expect(s.notes[0].start).toBe(1);
    expect(s.notes[4]).toMatchObject({ pitch: 67, start: 2, dur: 1.75 });
    expect(s.notes[5]).toMatchObject({ pitch: 69, start: 3.75, dur: 0.25 });
  });

  it('parses fingerings', () => {
    const s = parseScoreText("R: c'4-1 d'-2 e'4-3 f'-4");
    expect(s.notes.map((n) => n.finger)).toEqual([1, 2, 3, 4]);
  });

  it('parses chords with fingerings', () => {
    const s = parseScoreText('L: <c-5 e-3 g-1>2 <h, f g>');
    expect(s.notes.map((n) => [n.pitch, n.start, n.dur, n.finger])).toEqual([
      [48, 0, 2, 5], [52, 0, 2, 3], [55, 0, 2, 1], [47, 2, 2, undefined], [53, 2, 2, undefined], [55, 2, 2, undefined],
    ]);
    expect(buildEvents(s)).toHaveLength(2);
  });

  it('merges tied notes into one long note', () => {
    const s = parseScoreText("R: c'2 c'2~ | c'2 d'2");
    expect(s.notes.map((n) => [n.pitch, n.start, n.dur])).toEqual([[60, 0, 2], [60, 2, 4], [62, 6, 2]]);
  });

  it('reads header lines', () => {
    const s = parseScoreText(`titel: Mein Stück\nkomponist: Ich\ntakt: 3/4\ntonart: G\ntempo: 100\nlizenz: CC0\nR: g'4 a' h' | d''2.`);
    expect(s).toMatchObject({ title: 'Mein Stück', composer: 'Ich', timeSig: [3, 4], keySig: 1, tempo: 100, license: 'CC0', id: 'mein-stueck' });
  });

  it('supports chord symbols and dynamics tracks', () => {
    const s = parseScoreText("R: c'1 | d'1 | e'1\nA: C:1 | G7:2 _:2 | F:1\nD: f:1 | p:1 | _:1");
    expect(s.chords).toEqual([{ start: 0, symbol: 'C' }, { start: 4, symbol: 'G7' }, { start: 8, symbol: 'F' }]);
    expect(s.dynamics).toEqual([{ start: 0, mark: 'f' }, { start: 4, mark: 'p' }]);
  });

  it('supports a pickup measure (Auftakt) and a short final bar', () => {
    const s = parseScoreText("auftakt: 1\nR: g'4 | c''4 c'' c'' c'' | c''2. |");
    expect(s.pickup).toBe(1);
    expect(measureCount(s)).toBe(3);
    expect(measureOf(s, 0)).toBe(0);
    expect(measureOf(s, 1)).toBe(1);
    expect(measureOf(s, 5)).toBe(2);
    expect(totalBeats(s)).toBe(8); // 1 + 4 + 3: the last bar completes the pickup
  });

  it('continues a hand across several sections', () => {
    const s = parseScoreText("R: c'1 |\nL: c1 |\nR: d'1 |\nL: g,1 |");
    expect(s.notes.map((n) => [n.hand, n.start])).toEqual([['L', 0], ['R', 0], ['L', 4], ['R', 4]]);
  });

  it('reports wrong bar lengths with bar number and hand', () => {
    expect(() => parseScoreText("R: c'4 d' e' | f'1")).toThrow(/Takt 1 \(rechte Hand\): 3 statt 4 Viertel/);
    expect(() => parseScoreText("R: c'1 | d'1 L: c1 | c2 c c |")).toThrow(/Takt 2 \(linke Hand\): 6 statt 4/);
    expect(() => parseScoreText("takt: 3/4\nR: c'4 d' e' f' |")).toThrow(ScoreParseError);
  });

  it('rejects an incomplete last bar', () => {
    expect(() => parseScoreText("R: c'1 | d'2")).toThrow(/unvollständig/);
  });

  it('rejects garbage with a helpful message', () => {
    expect(() => parseScoreText("R: c'4 x4")).toThrow(/nicht lesbar/);
    expect(() => parseScoreText('hallo')).toThrow(/Keine Stimme/);
    expect(() => parseScoreText("R: c'3")).toThrow(/Ungültige Notendauer/);
    expect(() => parseScoreText("R: <c' e'")).toThrow(/nicht geschlossen/);
    expect(() => parseScoreText('R: r1')).toThrow(/keine Noten/);
    expect(() => parseScoreText("takt: 5/3\nR: c'1")).toThrow(/Taktart/);
    expect(() => parseScoreText("R: c,,,,,4 r2.")).toThrow(/außerhalb/);
  });

  it('chooses clefs from the range', () => {
    expect(parseScoreText("R: c4 d e f").clefs.R).toBe('bass');
    expect(parseScoreText("L: c''4 d'' e'' f''").clefs.L).toBe('treble');
    expect(parseScoreText("schluessel: treble/treble\nL: c4 d e f").clefs.L).toBe('treble');
  });
});

describe('helpers', () => {
  it('parses key signatures by name and number', () => {
    expect(parseKeySig('C')).toBe(0);
    expect(parseKeySig('G-Dur')).toBe(1);
    expect(parseKeySig('F')).toBe(-1);
    expect(parseKeySig('B')).toBe(-2);
    expect(parseKeySig('Es')).toBe(-3);
    expect(parseKeySig('a-Moll')).toBe(0);
    expect(parseKeySig('-3')).toBe(-3);
    expect(() => parseKeySig('X')).toThrow();
  });
  it('builds slugs', () => {
    expect(slug('Für Elise (Anfang)')).toBe('fuer-elise-anfang');
  });
});
