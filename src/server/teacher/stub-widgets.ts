// The stub teacher's widgets (TEACHER_STUB=1): when the learner's message asks about the C position or names bars
// ("Takt 7–8 links"), it calls show_keyboard, or show_score_excerpt + suggest_practice, and for "Video" show_video,
// through the same tool layer as the real teacher – so that the end-to-end tests can see widgets without a model.

import type { Lang } from '../../shared/i18n/core.js';
import { ToolInputError } from './toolkit.js';

/** The learner's own words in a chat prompt: what follows the context block (the whole prompt when there is none). */
export function learnerMessage(prompt: string): string {
  const i = prompt.lastIndexOf('</context>');
  return i < 0 ? prompt : prompt.slice(i + '</context>'.length);
}

/** Piece the stub shows bars of when the learner has no problem spot yet: eight bars, both hands. */
export const STUB_PIECE = 'u4-haenschen';

/** The video the stub "finds" (a made-up id: the tests only look at the link, they never open it). */
export const STUB_VIDEO = { url: 'https://www.youtube.com/watch?v=tastenTier1', title: 'Daumenuntersatz in der C-Dur-Tonleiter', channel: 'Tastentier', start: '1:23' } as const;
const VIDEO_NOTE = { de: 'Achte ab 1:23 auf den Daumen.', en: 'From 1:23, watch the thumb.' };

/** The stub's web search for a video question (shown as a WebSearch tool card). */
export const STUB_SEARCH = {
  query: { de: 'Klavier Daumenuntersatz Tonleiter Video', en: 'piano thumb under scale video' },
  result: `Web search results for query: "piano thumb under"\n\nLinks: [{"title":"${STUB_VIDEO.title}","url":"${STUB_VIDEO.url}"}]`,
};

/** The learner asks for a video ("Video", "videos"). */
export const asksForVideo = (message: string) => /\bvideos?\b/i.test(message);

const CAPTION = { de: 'C-Lage: Daumen auf c¹, jeder Finger eine Taste.', en: 'C position: thumb on middle C, one finger per key.' };

export async function stubWidgets(message: string, call: (name: string, args: unknown) => Promise<unknown>, lang: Lang, scoreId: string = STUB_PIECE): Promise<void> {
  const safe = async (name: string, args: unknown) => {
    try {
      await call(name, args);
    } catch (err) {
      if (!(err instanceof ToolInputError)) throw err;
    }
  };
  if (/C-Lage|C position/i.test(message)) {
    await safe('show_keyboard', { notes: ["c'", "d'", "e'", "f'", "g'"], fingers: [1, 2, 3, 4, 5], hand: 'right', caption: CAPTION[lang] });
  }
  if (asksForVideo(message)) {
    await safe('show_video', { url: STUB_VIDEO.url, title: STUB_VIDEO.title, channel: STUB_VIDEO.channel, start: STUB_VIDEO.start, note: VIDEO_NOTE[lang] });
  }
  const bars = /\b(?:Takte?|bars?)\s*(\d{1,3})(?:\s*(?:[–-]|bis|to)\s*(\d{1,3}))?/i.exec(message);
  if (bars) {
    const from = Number(bars[1]);
    const to = bars[2] ? Number(bars[2]) : from;
    const hand = /\blinks\b|\blinke\b|\bleft\b/i.test(message) ? 'left' : /\brechts\b|\brechte\b|\bright\b/i.test(message) ? 'right' : undefined;
    await safe('show_score_excerpt', { score_id: scoreId, from_bar: from, to_bar: to, ...(hand ? { hand } : {}) });
    await safe('suggest_practice', { target: 'piece', id: scoreId, from_bar: from, to_bar: to, ...(hand ? { hand } : {}), tempo_percent: 60, mode: 'play' });
  }
}
