// The skin tones of the drawn hands: one palette (shared/handTones.ts), light to dark, outlines darker than the skin,
// a default for missing or broken settings; the setting merges into old stored settings.

import { describe, expect, it } from 'vitest';
import { DEFAULT_HAND_TONE, HAND_TONE_COLOURS, HAND_TONES, handToneColours, isHandTone } from '../../src/shared/handTones';
import { DEFAULT_SETTINGS, mergeSettings } from '../../src/shared/settings';

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe('hand tones', () => {
  it('runs from light to dark, each outline visibly darker than its skin', () => {
    const tones = HAND_TONES.filter((t) => t !== 'neutral');
    const l = tones.map((t) => lum(HAND_TONE_COLOURS[t].skin));
    for (let i = 1; i < l.length; i++) expect(l[i]).toBeLessThan(l[i - 1]);
    for (const t of tones) expect(contrast(HAND_TONE_COLOURS[t].skin, HAND_TONE_COLOURS[t].edge), t).toBeGreaterThan(1.8);
  });

  it('keeps the hand visible on white keys from the lightest to the darkest tone (outline against the key)', () => {
    for (const t of ['tone1', 'tone6'] as const) expect(contrast(HAND_TONE_COLOURS[t].edge, '#fffefb'), t).toBeGreaterThan(3);
  });

  it('defaults to a medium tone; neutral has no skin; unknown values fall back', () => {
    expect(DEFAULT_HAND_TONE).toBe('tone3');
    expect(DEFAULT_SETTINGS.handTone).toBe('tone3');
    expect(mergeSettings({ naming: 'en' }).handTone).toBe('tone3');
    expect(mergeSettings({ handTone: 'tone6' }).handTone).toBe('tone6');
    expect(handToneColours('neutral')).toBeNull();
    expect(handToneColours('pink')).toEqual(HAND_TONE_COLOURS.tone3);
    expect(isHandTone('tone1')).toBe(true);
    expect(isHandTone('tone0')).toBe(false);
  });
});
