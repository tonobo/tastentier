// Message bundles of the app shell, the account pages and the learner pages (Today, Path, Pieces, Progress,
// Settings, Teacher) and of the shared components: German and English must line up.

import { describe, expect, it } from 'vitest';
import { formatDate, translator, type Bundle, type Messages, type Msg } from '../../src/shared/i18n/core';
import { authMsg } from '../../src/web/auth.i18n';
import { bitsMsg, figureMsg, gateMsg, keyboardMsg, mascotMsg, skillMsg } from '../../src/web/components/components.i18n';
import { parseRich } from '../../src/web/lib/rich';
import { accountMsg } from '../../src/web/pages/Account.i18n';
import { pathMsg } from '../../src/web/pages/Path.i18n';
import { piecesMsg } from '../../src/web/pages/Pieces.i18n';
import { progressMsg } from '../../src/web/pages/Progress.i18n';
import { settingsMsg } from '../../src/web/pages/Settings.i18n';
import { teacherMsg } from '../../src/web/pages/Teacher.i18n';
import { todayMsg } from '../../src/web/pages/Today.i18n';
import { shellMsg } from '../../src/web/shell.i18n';
import { mascotMoveMsg, mascotSpeechMsg, mascotUiMsg } from '../../src/web/mascot/mascot.i18n';
import { handsMsg } from '../../src/web/components/Hands.i18n';

const BUNDLES: Record<string, Bundle<Messages>> = {
  shellMsg, authMsg, accountMsg, pathMsg, piecesMsg, progressMsg, settingsMsg, teacherMsg, todayMsg, bitsMsg, figureMsg, gateMsg, keyboardMsg, mascotMsg, skillMsg,
  mascotSpeechMsg, mascotUiMsg, mascotMoveMsg, handsMsg,
};

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
/** Kinds of markup in a message (a translation may use a tag more often, but not a different one). */
const tags = (s: string) => [...new Set(parseRich(s).flatMap((p) => (typeof p === 'string' ? [] : [p.tag])))].sort();
/** Texts that are rightly the same in both languages. */
const SAME = new Set(['dayTip', 'dayTitle', 'start', 'instrument', 'filter', 'colNote', 'clefBass', 'milestonesCount', 'directiveDrill', 'calProgress', 'panelTitle', 'simPause']);

describe.each(Object.entries(BUNDLES))('bundle %s', (_name, bundle) => {
  const de = bundle.de as Record<string, Msg>;
  const en = bundle.en as Record<string, Msg>;

  it('has the same keys in both languages', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
  });

  it('uses the same placeholders and markup in both languages', () => {
    for (const [key, d] of Object.entries(de)) {
      const e = en[key]!;
      expect(typeof e, key).toBe(typeof d);
      if (typeof d === 'string' && typeof e === 'string') {
        expect(placeholders(e), key).toEqual(placeholders(d));
        expect(tags(e), key).toEqual(tags(d));
      }
    }
  });

  it('is translated: English differs from German', () => {
    for (const [key, d] of Object.entries(de)) {
      if (typeof d !== 'string' || SAME.has(key) || !/[a-zäöü]{3}/i.test(d.replace(/\{\w+\}/g, ''))) continue;
      expect(en[key], key).not.toBe(d);
    }
  });

  it('plural messages fill every placeholder for one and many', () => {
    for (const lang of ['de', 'en'] as const) {
      for (const [key, m] of Object.entries(bundle[lang] as Record<string, Msg>)) {
        if (typeof m !== 'function') continue;
        const params = { n: 1, day: 'x', min: 5, perWeek: '2', name: 'x' };
        const one = m(params);
        const many = m({ ...params, n: 3 });
        expect(one, key).not.toMatch(/\{\w+\}/);
        expect(many, key).not.toMatch(/\{\w+\}/);
        expect(one, key).toContain('1');
        expect(many, key).toContain('3');
        expect(one, key).not.toBe(many.replace('3', '1'));
      }
    }
  });
});

describe('texts of the learner pages', () => {
  it('counts with the right plural form per language', () => {
    expect(translator(todayMsg, 'de')('practiceDays', { n: 1 })).toBe('1 Übetag');
    expect(translator(todayMsg, 'de')('practiceDays', { n: 4 })).toBe('4 Übetage');
    expect(translator(todayMsg, 'en')('practiceDays', { n: 1 })).toBe('1 practice day');
    expect(translator(todayMsg, 'en')('practiceDays', { n: 0 })).toBe('0 practice days');
    expect(translator(todayMsg, 'de')('toNextStage', { n: 1 })).toBe('noch 1 Meilenstein bis zur nächsten Stufe');
    expect(translator(progressMsg, 'en')('weekTip', { n: 1, day: '7 Dec', min: 12 })).toBe('Week from 7 Dec: 12 min on 1 day');
    expect(translator(progressMsg, 'de')('weekTip', { n: 3, day: '7. Dez.', min: 40 })).toBe('Woche ab 7. Dez.: 40 min an 3 Tagen');
    expect(translator(skillMsg, 'de')('behaviourDays', { n: 5, perWeek: '1,3' })).toBe('Übeverhalten: 5 Übetage in vier Wochen (1,3 pro Woche)');
  });

  it('keeps the week in the same order in both languages (Monday first)', () => {
    expect(translator(todayMsg, 'de')('weekdays').split(',')).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
    expect(translator(todayMsg, 'en')('weekdays').split(',')).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  });

  it('formats dates in the language, numeric dates as before in German', () => {
    expect(formatDate('de', '2026-12-07', {})).toBe('7.12.2026');
    expect(formatDate('en', '2026-12-07', {})).toBe('07/12/2026');
    expect(formatDate('de', '2026-12-07', { day: 'numeric', month: 'short' })).toBe('7. Dez.');
    expect(formatDate('en', '2026-12-07', { day: 'numeric', month: 'short' })).toBe('7 Dec');
    expect(formatDate('en', new Date('2026-12-07T12:00:00'), { weekday: 'long', day: 'numeric', month: 'long' })).toBe('Monday 7 December');
  });
});

describe('rich text messages', () => {
  it('splits text and tagged parts', () => {
    expect(parseRich('Mehr unter <a>Lehrer</a>.')).toEqual(['Mehr unter ', { tag: 'a', content: 'Lehrer' }, '.']);
    expect(parseRich('<b>3 von 5</b> Tagen')).toEqual([{ tag: 'b', content: '3 von 5' }, ' Tagen']);
    expect(parseRich('plain')).toEqual(['plain']);
  });

  it('leaves angle brackets that are no tags alone', () => {
    expect(parseRich('<code><c e g>2</code> Akkord')).toEqual([{ tag: 'code', content: '<c e g>2' }, ' Akkord']);
    expect(parseRich('a < b > c')).toEqual(['a < b > c']);
  });
});
