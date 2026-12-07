// Package A: enharmonic spelling, articulation, slurs, repeats, hairpins, pedal, transposition
// and the figure blocks of lesson texts.
import { describe, expect, it } from 'vitest';
import { CURRICULUM_SCORES, getScore, LESSONS } from '../../src/shared/curriculum';
import { STACCATO_RATIO, timeNotes } from '../../src/shared/engine/play';
import { layoutScore } from '../../src/shared/layout';
import { lessonBlockErrors, parseNotenBlock, parseTastaturBlock, splitLessonText } from '../../src/shared/lessonBlocks';
import { accIn, noteName, pitchClassName, scoreNoteName, spell, vexKey } from '../../src/shared/music';
import { parsePitchName, parseScoreText, ScoreParseError } from '../../src/shared/parser';
import { performNotes } from '../../src/shared/perform';
import { playOrder, writtenForm, writtenMeasureNumber } from '../../src/shared/repeats';
import { measureCount, measureLength, selectNotes, totalBeats } from '../../src/shared/score';
import { transposeKeySig, transposeScore } from '../../src/shared/transpose';

const names = (id: string) => getScore(id)!.notes.map((n) => pitchClassName(n.pitch, 'de', getScore(id)!.keySig, n.acc));

describe('enharmonic spelling from the source (A1)', () => {
  it('keeps dis and es apart', () => {
    const s = parseScoreText("R: dis'4 es' ais' b' | his4 ces' eis' fes' |");
    expect(s.notes.map((n) => n.acc)).toEqual([1, -1, 1, -1, 1, -1, 1, -1]);
    expect(s.notes.map((n) => n.pitch)).toEqual([63, 63, 70, 70, 60, 59, 65, 64]);
    expect(s.notes.map((n) => pitchClassName(n.pitch, 'de', 0, n.acc))).toEqual(['Dis', 'Es', 'Ais', 'B', 'His', 'Ces', 'Eis', 'Fes']);
    expect(s.notes.map((n) => vexKey(n.pitch, 0, n.acc).key)).toEqual(['d#/4', 'eb/4', 'a#/4', 'bb/4', 'b#/3', 'cb/4', 'e#/4', 'fb/4']);
    expect(noteName(60, 'de', 0, 1)).toBe('his');
    expect(noteName(59, 'de', 0, -1)).toBe('ces¹');
    expect(noteName(63, 'en', 0, 1)).toBe('D♯4');
  });
  it('falls back to the key signature without a source spelling', () => {
    expect(spell(63, 0)).toMatchObject({ letter: 2, acc: -1 });
    expect(spell(63, 0, 1)).toMatchObject({ letter: 1, acc: 1 });
    expect(spell(62, 0, 1)).toMatchObject({ letter: 1, acc: 0 }); // impossible spelling is ignored
  });
  it('Für Elise is written with Dis, the black-key exercise with sharps only', () => {
    const elise = names('u16-elise');
    expect(elise.slice(0, 4)).toEqual(['E', 'Dis', 'E', 'Dis']);
    expect(elise).not.toContain('Es');
    expect(elise).toContain('Gis');
    expect(new Set(names('u1-schwarze-tasten'))).toEqual(new Set(['Cis', 'Dis', 'Fis', 'Gis', 'Ais']));
    const s = getScore('u16-elise')!;
    expect(accIn(s, 75)).toBe(1); // a wrong d sharp in another octave is named like the piece spells it
    expect(noteName(63, 'de', s.keySig, accIn(s, 63))).toBe('dis¹');
    expect(scoreNoteName(s, s.notes[1])).toBe('dis²');
    expect(selectNotes(s)[1].acc).toBe(1);
  });
  it('carries the spelling into the layout', () => {
    const m = layoutScore(parseScoreText("R: <c' dis' g'>2 es'2 |"));
    expect(m[0].hands.R![0].accs).toEqual([undefined, 1, undefined]);
    expect(m[0].hands.R![1].accs).toEqual([-1]);
  });
  it('parses single pitch names', () => {
    expect(parsePitchName("c'")).toEqual({ pitch: 60 });
    expect(parsePitchName('b,')).toEqual({ pitch: 46, acc: -1 });
    expect(parsePitchName("fis''")).toEqual({ pitch: 78, acc: 1 });
    expect(parsePitchName('x')).toBeNull();
    expect(parsePitchName("c'4")).toBeNull();
  });
});

describe('rests and measures (A2, A4)', () => {
  it('gives an empty measure one whole rest in every meter', () => {
    const m = layoutScore(parseScoreText("takt: 3/4\nR: c'2. | r2. | c'4 r2 |  L: c2. | c2. | c2. |"));
    expect(m[1].hands.R).toHaveLength(1);
    expect(m[1].hands.R![0]).toMatchObject({ rest: true, fullRest: true, vexDur: 'w', dur: 3 });
    expect(m[2].hands.R!.map((t) => [t.rest, t.vexDur, !!t.fullRest])).toEqual([[false, 'q', false], [true, 'h', false]]);
  });
  it('shortens the last bar after a pickup: Saints and Elise', () => {
    const saints = getScore('u7-saints')!;
    const last = measureCount(saints) - 1;
    expect(measureLength(saints, last)).toBe(1);
    expect(layoutScore(saints)[last].hands.R!.every((t) => !t.rest)).toBe(true);
    const elise = getScore('u16-elise')!;
    expect(measureLength(elise, measureCount(elise) - 1)).toBe(1);
    expect(totalBeats(elise)).toBe(0.5 + 7 * 1.5 + 1);
  });
});

describe('articulation and slurs (A5)', () => {
  const s = parseScoreText("R: c'4-1-.( d'-. e'-> f'--) | <c' e'>2-. g'2-3-^ |");
  it('parses staccato, accent, tenuto, fermata and slurs', () => {
    expect(s.notes.map((n) => n.art)).toEqual(['staccato', 'staccato', 'accent', 'tenuto', 'staccato', 'staccato', undefined]);
    expect(s.notes[0].finger).toBe(1);
    expect(s.notes[6]).toMatchObject({ fermata: true, finger: 3 });
    expect(s.slurs).toEqual([{ hand: 'R', start: 0, end: 3 }]);
    expect(layoutScore(s)[1].hands.R!.map((t) => [t.art, !!t.fermata])).toEqual([['staccato', false], [undefined, true]]);
  });
  it('still reads dots as dotted values', () => {
    const d = parseScoreText("R: c'4. d'8 e'4.-. f'8 |");
    expect(d.notes.map((n) => n.dur)).toEqual([1.5, 0.5, 1.5, 0.5]);
    expect(d.notes[2].art).toBe('staccato');
  });
  it('rejects unbalanced slurs and articulation on rests', () => {
    expect(() => parseScoreText("R: c'4( d' e' f' |")).toThrow(/Bindebogen/);
    expect(() => parseScoreText("R: c'4) d' e' f' |")).toThrow(/Bindebogen/);
    expect(() => parseScoreText("R: c'4( d'( e') f') |")).toThrow(/noch offen/);
    expect(() => parseScoreText("R: r4-. c' c' c' |")).toThrow(ScoreParseError);
  });
  it('halves the expected duration of staccato notes', () => {
    const timed = timeNotes(selectNotes(s), 500);
    expect(STACCATO_RATIO).toBe(0.5);
    expect(timed[0].durMs).toBe(250);
    expect(timed[2].durMs).toBe(500);
    expect(timed[4].durMs).toBe(500); // half note chord, staccato
    // the demo plays them short
    const acts = performNotes(selectNotes(s), { beatMs: 500 });
    const off = acts.find((a) => a.kind === 'off' && a.pitch === 60)!;
    expect(off.t).toBeLessThanOrEqual(250);
  });
});

describe('repeats and voltas (A7)', () => {
  it('computes the play order', () => {
    expect(playOrder(4, { starts: [], ends: [1], voltas: [] })).toEqual([0, 1, 0, 1, 2, 3]);
    expect(playOrder(4, { starts: [1], ends: [2], voltas: [] })).toEqual([0, 1, 2, 1, 2, 3]);
    expect(playOrder(4, { starts: [0], ends: [1], voltas: [{ n: 1, from: 1, to: 1 }, { n: 2, from: 2, to: 2 }] })).toEqual([0, 1, 0, 2, 3]);
    expect(playOrder(4, { starts: [], ends: [1, 3], voltas: [] })).toEqual([0, 1, 0, 1, 2, 3, 2, 3]);
  });
  const s = parseScoreText("R: |: c'4 d' e' f' | [1 g'2 e'2 :| [2 g'2 c'2 | c'1 |\nL: |: c1 | [1 g1 :| [2 <c e g>1 | c1 |\nA: |: C:1 | [1 G:1 :| [2 C:1 | C:1");
  it('expands the notes into the played sequence', () => {
    expect(s.repeats).toEqual({ order: [0, 1, 0, 2, 3], starts: [0], ends: [1], voltas: [{ n: 1, from: 1, to: 1 }, { n: 2, from: 2, to: 2 }] });
    expect(measureCount(s)).toBe(5);
    expect(totalBeats(s)).toBe(20);
    expect(s.notes.filter((n) => n.hand === 'R').map((n) => [n.start, n.pitch])).toEqual([
      [0, 60], [1, 62], [2, 64], [3, 65], [4, 67], [6, 64], [8, 60], [9, 62], [10, 64], [11, 65], [12, 67], [14, 60], [16, 60],
    ]);
    expect(s.chords!.map((c) => [c.start, c.symbol])).toEqual([[0, 'C'], [4, 'G'], [8, 'C'], [12, 'C'], [16, 'C']]);
    // the engine selects by played measures
    expect(selectNotes(s, { hands: 'R', fromMeasure: 2, toMeasure: 3 }).map((n) => n.pitch)).toEqual([60, 62, 64, 65, 67, 60]);
    expect(writtenMeasureNumber(s, 2)).toBe(1);
    expect(writtenMeasureNumber(s, 3)).toBe(3);
  });
  it('folds back to the written form for engraving', () => {
    const wf = writtenForm(s);
    expect(measureCount(wf.score)).toBe(4);
    expect(wf.score.repeats).toBeUndefined();
    expect(wf.score.notes.filter((n) => n.hand === 'R').map((n) => n.start)).toEqual([0, 1, 2, 3, 4, 6, 8, 10, 12]);
    expect(wf.score.chords!.map((c) => c.start)).toEqual([0, 4, 8, 12]);
    // the first written note is played twice
    const first = wf.score.notes.findIndex((n) => n.hand === 'R' && n.start === 0);
    expect(wf.noteMap[first].map((i) => s.notes[i].start)).toEqual([0, 8]);
    expect(wf.noteMap.flat().sort((a, b) => a - b)).toEqual(s.notes.map((_n, i) => i));
    expect(wf.toWritten(9.5)).toBe(1.5);
    expect(wf.toWritten(13)).toBe(9);
    expect(wf.toWritten(17)).toBe(13);
    expect(wf.writtenMeasure(3)).toBe(2);
    expect(layoutScore(wf.score)).toHaveLength(4);
  });
  it('is the identity without repeats', () => {
    const plain = parseScoreText("R: c'1 | d'1 |");
    const wf = writtenForm(plain);
    expect(wf.score).toBe(plain);
    expect(wf.toWritten(5)).toBe(5);
    expect(plain.repeats).toBeUndefined();
  });
  it('repeats from the first full bar when there is a pickup', () => {
    const p = parseScoreText("auftakt: 1\nR: g'4 | c''1 :| c''2. |");
    expect(p.repeats!.order).toEqual([0, 1, 1, 2]);
    expect(p.notes.map((n) => n.start)).toEqual([0, 1, 5, 9]);
  });
  it('reports broken repeat structures', () => {
    expect(() => parseScoreText("R: :| c'1 |")).toThrow(/Anfang/);
    expect(() => parseScoreText("R: c'1 | [1 d'1 | [2 e'1 |")).toThrow(/Klammer 1/);
    expect(() => parseScoreText("R: c'2 [1 d'2 |")).toThrow(/Taktanfang/);
  });
});

describe('fermata, hairpins, pedal, text (A7)', () => {
  const s = parseScoreText("takt: 3/4\nR: e'4 g' e' | d'2. | c'2.-^ |\nD: p:2. | cresc:2. | f:4 dim:2 |\nP: ped:2. | _:4 ped:2 | ped:2. |\nT: eins:4 zwei:4 _:4 | lang_halten:2. | _:2. |");
  it('parses all tracks', () => {
    expect(s.dynamics).toEqual([{ start: 0, mark: 'p' }, { start: 6, mark: 'f' }]);
    expect(s.hairpins).toEqual([{ start: 3, end: 6, type: 'cresc' }, { start: 7, end: 9, type: 'dim' }]);
    expect(s.pedals).toEqual([{ start: 0, end: 3 }, { start: 4, end: 6 }, { start: 6, end: 9 }]);
    expect(s.lyrics).toEqual([{ start: 0, text: 'eins' }, { start: 1, text: 'zwei' }, { start: 3, text: 'lang halten' }]);
    expect(s.notes[4].fermata).toBe(true);
  });
  it('does not mistake chord symbols like D:1 or A:2 for a new voice', () => {
    const c = parseScoreText("R: c'1 | d'1 | e'1 |\nA: D:1 | A:2 D7:2 | G:1");
    expect(c.chords!.map((x) => x.symbol)).toEqual(['D', 'A', 'D7', 'G']);
    expect(c.dynamics).toBeUndefined();
  });
  it('explains wrong tokens', () => {
    expect(() => parseScoreText("R: c'1 |\nP: pedal:1")).toThrow(/Pedal/);
    expect(() => parseScoreText("R: c'1 |\nD: laut:1")).toThrow(/Dynamik/);
  });
});

describe('transposeScore (A6)', () => {
  const src = parseScoreText("tonart: C\nR: c'4-1 d' e' f' | g'2 fis'4 b' |\nL: <c e g>1 | <h, f g>1 |\nA: C:1 | G7:2 Bb:2");
  const spelled = (sc: typeof src) => sc.notes.filter((n) => n.hand === 'R').map((n) => noteName(n.pitch, 'de', sc.keySig, n.acc));
  it('moves C major to G major with F sharp', () => {
    const g = transposeScore(src, 7);
    expect(g.keySig).toBe(1);
    expect(spelled(g)).toEqual(['g¹', 'a¹', 'h¹', 'c²', 'd²', 'cis²', 'f²']);
    expect(g.chords!.map((c) => c.symbol)).toEqual(['G', 'D7', 'F']);
    expect(g.notes.find((n) => n.hand === 'R')!.finger).toBe(1);
    expect(src.notes[0].pitch).toBe(48); // the source is untouched
  });
  it('moves down to F major with B flat and keeps chromatic direction', () => {
    const f = transposeScore(src, -7);
    expect(f.keySig).toBe(-1);
    expect(spelled(f)).toEqual(['f', 'g', 'a', 'b', 'c¹', 'h', 'es¹']);
    expect(f.chords!.map((c) => c.symbol)).toEqual(['F', 'C7', 'Eb']);
  });
  it('spells every scale degree right in D and in E flat', () => {
    const scale = parseScoreText("R: c'4 d' e' f' | g' a' h' c'' |");
    expect(transposeScore(scale, 2).notes.map((n) => pitchClassName(n.pitch, 'de', 2, n.acc))).toEqual(['D', 'E', 'Fis', 'G', 'A', 'H', 'Cis', 'D']);
    const es = transposeScore(scale, 3);
    expect(es.keySig).toBe(-3);
    expect(es.notes.map((n) => pitchClassName(n.pitch, 'de', -3, n.acc))).toEqual(['Es', 'F', 'G', 'As', 'B', 'C', 'D', 'Es']);
  });
  it('lets the caller choose between enharmonic keys and checks the choice', () => {
    expect(transposeKeySig(0, 6)).toBe(6);
    expect(transposeScore(src, 6, -6).keySig).toBe(-6);
    expect(transposeScore(src, 12).keySig).toBe(0);
    expect(() => transposeScore(src, 7, 2)).toThrow(/does not match/);
    expect(() => transposeScore(src, 60)).toThrow(/range/);
  });
  it('keeps repeats, slurs and articulation', () => {
    const r = parseScoreText("R: |: c'4-.( d' e' f') :| g'1 |");
    const t = transposeScore(r, 2);
    expect(t.repeats).toEqual(r.repeats);
    expect(t.slurs).toEqual(r.slurs);
    expect(t.notes[0].art).toBe('staccato');
    expect(t.notes.length).toBe(r.notes.length);
  });
  it('transposes every curriculum score to a neighbouring key without losing notes', () => {
    for (const [id, c] of CURRICULUM_SCORES) {
      const lo = Math.min(...c.score.notes.map((n) => n.pitch));
      const up = lo + 2 >= 21 && Math.max(...c.score.notes.map((n) => n.pitch)) + 2 <= 108;
      if (!up) continue;
      const t = transposeScore(c.score, 2);
      expect(t.notes.length, id).toBe(c.score.notes.length);
      expect(t.notes.every((n, i) => n.pitch === c.score.notes[i].pitch + 2), id).toBe(true);
    }
  });
});

describe('figure blocks in lesson texts (A3)', () => {
  it('splits markdown and figures', () => {
    const segs = splitLessonText("Text davor\n\n```noten namen=oktave zaehlen\ntitel: Leitnoten\nR: c'1 | g'1 |\n```\n\nDazwischen\n\n```tastatur\ntasten: c'=1 e'=3\ntasten2: fis'\nnamen: markiert\ntext: C-Lage\n```\nDanach");
    expect(segs.map((s) => s.kind)).toEqual(['markdown', 'noten', 'markdown', 'tastatur', 'markdown']);
    const noten = segs[1];
    if (noten.kind !== 'noten' || !noten.figure) throw new Error('noten');
    expect(noten.figure).toMatchObject({ names: true, nameStyle: 'octave', counts: true, fingering: true, hideTime: false, caption: 'Leitnoten' });
    expect(noten.figure.score.notes.map((n) => n.pitch)).toEqual([60, 67]);
    const kb = segs[3];
    if (kb.kind !== 'tastatur' || !kb.figure) throw new Error('tastatur');
    expect(kb.figure).toMatchObject({ from: 60, to: 72, names: 'markiert', caption: 'C-Lage' });
    expect(kb.figure.keys).toEqual([{ pitch: 60, label: '1', group: 1 }, { pitch: 64, label: '3', group: 1 }, { pitch: 66, acc: 1, group: 2 }]);
  });
  it('leaves ordinary code blocks and plain text alone', () => {
    expect(splitLessonText('Nur Text')).toEqual([{ kind: 'markdown', text: 'Nur Text' }]);
    expect(splitLessonText('```js\nconst a = 1;\n```').map((s) => s.kind)).toEqual(['markdown']);
    expect(splitLessonText('')).toEqual([]);
  });
  it('never throws: errors become segments', () => {
    const segs = splitLessonText("```noten\nR: c'4 d' |\n```\n```noten quatsch\nR: c'1\n```\n```tastatur\ntasten: x9\n```\n```tastatur\nvon: c''\nbis: c'\n```\n```noten\nR: c'1");
    expect(segs).toHaveLength(5);
    expect(segs.every((s) => s.kind !== 'markdown' && !!s.error && !s.figure)).toBe(true);
    expect(lessonBlockErrors("```noten\nR: c'4 d' |\n```")[0]).toMatch(/noten: Takt 1/);
    expect(lessonBlockErrors("```tastatur\ntasten: c'\n```")).toEqual([]);
  });
  it('parses options and ranges', () => {
    expect(parseNotenBlock('ohne-finger ohne-takt', "R: c'1")).toMatchObject({ fingering: false, hideTime: true, names: false, counts: false });
    expect(parseNotenBlock('', "R: c'1").caption).toBeUndefined();
    expect(parseTastaturBlock("von: c\nbis: h'")).toMatchObject({ from: 48, to: 71, keys: [], names: 'keine' });
    expect(parseTastaturBlock("tasten: c, c''")).toMatchObject({ from: 36, to: 84 });
    expect(parseTastaturBlock('von: cis\nbis: b')).toMatchObject({ from: 48, to: 59 }); // widened to white keys
    expect(() => parseTastaturBlock("von: c'\nbis: c''\ntasten: c")).toThrow(/außerhalb/);
  });
  it('all lesson texts of the curriculum have valid figures, u1-puls shows real notation', () => {
    for (const l of LESSONS) expect(lessonBlockErrors(l.text), l.id).toEqual([]);
    const puls = LESSONS.find((l) => l.id === 'u1-puls')!;
    expect(splitLessonText(puls.text).some((s) => s.kind === 'noten' && s.figure?.counts)).toBe(true);
    expect(puls.text).not.toMatch(/[\u{1D100}-\u{1D1FF}]|♩/u);
  });
});
