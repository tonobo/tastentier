import { describe, expect, it } from 'vitest';
import { defineMessages, formatNumber, pickLang, plural, translator } from '../../src/shared/i18n/core';

const msg = defineMessages({
  de: { hi: 'Hallo {name}!', notes: (p) => plural('de', Number(p.n), { one: '1 Ton', other: '{n} Töne' }) },
  en: { hi: 'Hello {name}!', notes: (p) => plural('en', Number(p.n), { one: '1 note', other: '{n} notes' }) },
});

describe('i18n core', () => {
  it('translates with placeholders and plurals', () => {
    expect(translator(msg, 'de')('hi', { name: 'Anna' })).toBe('Hallo Anna!');
    expect(translator(msg, 'en')('hi', { name: 'Anna' })).toBe('Hello Anna!');
    expect(translator(msg, 'de')('notes', { n: 3 })).toBe('3 Töne');
    expect(translator(msg, 'en')('notes', { n: 1 })).toBe('1 note');
  });
  it('picks the language from browser preferences', () => {
    expect(pickLang(['de-AT', 'en'])).toBe('de');
    expect(pickLang('fr-FR,en;q=0.8')).toBe('en');
    expect(pickLang(['fr'])).toBe('en');
  });
  it('formats numbers per language', () => {
    expect(formatNumber('de', 3.25, 1)).toMatch(/^3,[23]$/);
    expect(formatNumber('en', 3.5, 1)).toBe('3.5');
  });
});
