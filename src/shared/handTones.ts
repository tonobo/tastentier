// Skin tones of the drawn hands (setting `handTone`), one palette for every renderer (2D SVG hands, a later 3D hand).
// 'neutral' draws the hands in the light tint of their hand colour (right teal, left gold) instead of a skin tone.
// The hand itself (right/left) is always told apart by the outline and the finger-number dots, never by the skin.

export const HAND_TONES = ['tone1', 'tone2', 'tone3', 'tone4', 'tone5', 'tone6', 'neutral'] as const;
export type HandTone = (typeof HAND_TONES)[number];

export const DEFAULT_HAND_TONE: HandTone = 'tone3';

export interface HandToneColours {
  /** fill of palm and fingers */
  skin: string;
  /** finger outlines (a darker shade of the skin) */
  edge: string;
}

/** Light → dark. `neutral` has no skin colour: renderers use the tint of the hand colour. */
export const HAND_TONE_COLOURS: Record<Exclude<HandTone, 'neutral'>, HandToneColours> = {
  tone1: { skin: '#f7e0cf', edge: '#9c745a' },
  tone2: { skin: '#efc9a8', edge: '#a87b58' },
  tone3: { skin: '#d9a27c', edge: '#94613d' },
  tone4: { skin: '#b97f57', edge: '#7a4c2c' },
  tone5: { skin: '#8d5a3b', edge: '#55321d' },
  tone6: { skin: '#5e3a26', edge: '#1c0f08' },
};

/** Right hand teal, left hand gold: the outline of the palm and the finger-number dots. */
export const HAND_COLOURS = { R: '#235652', L: '#8a5a00' } as const;

export function isHandTone(x: unknown): x is HandTone {
  return typeof x === 'string' && (HAND_TONES as readonly string[]).includes(x);
}

/** The colours to draw with; null for 'neutral' (or anything unknown falls back to the default tone). */
export function handToneColours(tone: unknown): HandToneColours | null {
  if (tone === 'neutral') return null;
  return HAND_TONE_COLOURS[isHandTone(tone) ? (tone as Exclude<HandTone, 'neutral'>) : (DEFAULT_HAND_TONE as Exclude<HandTone, 'neutral'>)];
}
