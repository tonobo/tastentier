// The page context the floating chat sends: what each page says about itself, and the chip that shows it.

import { describe, expect, it } from 'vitest';
import { translator } from '../../src/shared/i18n/core';
import { contextKey, contextLabel, contextMsg, lessonContext, pageOf, practiceContext, routeContext, trainerContext, wrongPerBar } from '../../src/web/teacher/pageContext';

const de = translator(contextMsg, 'de');
const en = translator(contextMsg, 'en');

describe('page context builders', () => {
  it('names the page by its path', () => {
    expect(pageOf('/')).toBe('today');
    expect(pageOf('/ueben/u1-alle-c')).toBe('practice');
    expect(pageOf('/lernpfad')).toBe('path');
    expect(pageOf('/lernpfad/u1-l2')).toBe('lesson');
    expect(pageOf('/trainer/noten')).toBe('trainer');
    expect(pageOf('/fortschritt/')).toBe('progress');
    expect(pageOf('/irgendwo')).toBe('other');
    // Today and Progress say nothing more than where the learner is
    expect(routeContext('/fortschritt')).toEqual({ route: '/fortschritt', page: 'progress', data: {} });
  });

  it('practice: piece, mode, hands, loop, tempo, lesson and the last result', () => {
    const ctx = practiceContext({
      route: '/ueben/u1-alle-c', scoreId: 'u1-alle-c', title: 'Alle C finden', mode: 'learn', hands: 'R', bars: { from: 3, to: 4 }, tempoPct: 70,
      lesson: { id: 'u1-l2', title: 'Die C-Tasten' },
      last: { mode: 'learn', notes: 16, wrong: 3, clean: false, wrongPerBar: { 3: 2, 4: 1 } },
    });
    expect(ctx).toEqual({
      route: '/ueben/u1-alle-c', page: 'practice',
      data: {
        scoreId: 'u1-alle-c', title: 'Alle C finden', mode: 'learn', hands: 'right', bars: { from: 3, to: 4 }, tempoPct: 70, lesson: 'Die C-Tasten', lessonId: 'u1-l2',
        lastResult: { mode: 'learn', notes: 16, wrong: 3, clean: false, wrongPerBar: { 3: 2, 4: 1 } },
      },
    });
    // the whole piece, both hands, nothing played yet
    const whole = practiceContext({ route: '/ueben/x', scoreId: 'x', title: 'X', mode: 'play', hands: 'both', bars: null, tempoPct: 60 });
    expect(whole.data).toEqual({ scoreId: 'x', title: 'X', mode: 'play', hands: 'both', bars: 'all', tempoPct: 60 });
  });

  it('wrong keys per printed bar: repeats add up, bars without mistakes are left out', () => {
    // played measures 0..5 of a piece with bars 1–3 repeated: played 3 is printed bar 1 again
    const written = (m: number) => (m % 3) + 1;
    expect(wrongPerBar([[0, 1], [1, 0], [2, 2], [3, 1], [4, 0]], written)).toEqual({ 1: 2, 3: 2 });
    expect(wrongPerBar(Object.entries({}).map(([k, v]) => [Number(k), v as number]), written)).toEqual({});
  });

  it('lesson and trainer', () => {
    expect(lessonContext({ route: '/lernpfad/u1-l2', lessonId: 'u1-l2', title: 'Die C-Tasten', unit: 'Erste Töne', completed: false }).data)
      .toEqual({ lessonId: 'u1-l2', title: 'Die C-Tasten', unit: 'Erste Töne', completed: false });
    expect(trainerContext({ route: '/trainer/noten', trainer: 'noten', title: 'Noten lesen', level: 3 })).toEqual({ route: '/trainer/noten', page: 'trainer', data: { trainer: 'noten', title: 'Noten lesen', level: 3 } });
    expect(trainerContext({ route: '/trainer/gehoer', trainer: 'gehoer', title: 'Gehör', level: null }).data).toEqual({ trainer: 'gehoer', title: 'Gehör' });
  });
});

describe('the context chip', () => {
  it('says what the question is about, in the learner’s language', () => {
    const practice = practiceContext({ route: '/ueben/x', scoreId: 'x', title: 'Alle C finden', mode: 'learn', hands: 'both', bars: { from: 3, to: 4 }, tempoPct: 60 });
    expect(contextLabel(practice, de)).toBe('Alle C finden · Takt 3–4');
    expect(contextLabel(practice, en)).toBe('Alle C finden · Bars 3–4');
    expect(contextLabel(practiceContext({ route: '/ueben/x', scoreId: 'x', title: 'Menuett', mode: 'play', hands: 'L', bars: { from: 7, to: 7 }, tempoPct: 60 }), de)).toBe('Menuett · Takt 7 · linke Hand');
    expect(contextLabel(practiceContext({ route: '/ueben/x', scoreId: 'x', title: 'Menuett', mode: 'play', hands: 'both', bars: null, tempoPct: 60 }), de)).toBe('Menuett');
    expect(contextLabel(trainerContext({ route: '/trainer/noten', trainer: 'noten', title: 'Noten lesen', level: 3 }), de)).toBe('Noten lesen · Stufe 3');
    expect(contextLabel(lessonContext({ route: '/lernpfad/a', lessonId: 'a', title: 'Die C-Tasten' }), en)).toBe('Die C-Tasten');
    // pages without anything to name get no chip
    expect(contextLabel(routeContext('/'), de)).toBeNull();
    expect(contextLabel(null, de)).toBeNull();
  });

  it('a context has a stable key: the same page state gives the same key', () => {
    const a = lessonContext({ route: '/lernpfad/a', lessonId: 'a', title: 'A' });
    expect(contextKey(a)).toBe(contextKey(lessonContext({ route: '/lernpfad/a', lessonId: 'a', title: 'A' })));
    expect(contextKey(a)).not.toBe(contextKey(lessonContext({ route: '/lernpfad/b', lessonId: 'b', title: 'B' })));
    expect(contextKey(null)).toBe('');
  });
});
