// Pure helpers of the chat widgets (unit-tested): where the teacher's "practise now" button leads – for a piece the
// practice page applies the presets from the URL (see practicePresets in pages/practiceFlow.ts): bars as printed
// (`takt`), hand, tempo, mode – and the keyboard widget as a lesson keyboard figure.

import type { KeyboardFigure, KeyMark } from '../../../shared/lessonBlocks';
import { fittedRange } from '../../../shared/noteInput';
import type { ChatWidget } from '../../../shared/teacherChat';

type PracticeWidget = Extract<ChatWidget, { type: 'practice' }>;

const TRAINER_PATH = { reading: 'noten', rhythm: 'rhythmus', interval: 'intervalle', ear: 'gehoer', sightread: 'blattspiel' } as const;

export function practiceHref(w: PracticeWidget): string {
  const t = w.target;
  if (t.kind === 'lesson') return `/lernpfad/${encodeURIComponent(t.lessonId)}`;
  if (t.kind === 'trainer') return `/trainer/${TRAINER_PATH[t.trainer]}`;
  const q = new URLSearchParams();
  if (w.mode) q.set('modus', w.mode === 'play' ? 'spiel' : 'lern');
  if (w.hand === 'left') q.set('haende', 'L');
  if (w.hand === 'right') q.set('haende', 'R');
  if (w.fromBar !== undefined) q.set('takt', w.toBar !== undefined && w.toBar !== w.fromBar ? `${w.fromBar}-${w.toBar}` : String(w.fromBar));
  if (w.tempoPercent !== undefined) q.set('tempo', String(w.tempoPercent));
  q.set('vorgabe', 'lehrer');
  return `/ueben/${encodeURIComponent(t.scoreId)}?${q.toString()}`;
}

type KeyboardWidgetData = Extract<ChatWidget, { type: 'keyboard' }>;

const isWhite = (p: number) => ![1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);

/** The widget as a lesson keyboard figure: marked keys in the colour of the hand, finger numbers on them. */
export function keyboardFigureOf(w: KeyboardWidgetData): KeyboardFigure {
  const notes = w.notes.filter((p) => Number.isInteger(p) && p >= 21 && p <= 108);
  let [from, to] = w.range ?? fittedRange(notes.length ? notes : [60]);
  // the picture covers every marked key and starts and ends on white keys
  from = Math.min(from, ...notes);
  to = Math.max(to, ...notes);
  while (!isWhite(from)) from--;
  while (!isWhite(to)) to++;
  const hand = w.hand === 'left' ? 'L' : w.hand === 'right' ? 'R' : undefined;
  const keys: KeyMark[] = notes.map((pitch, i) => {
    const finger = w.fingers?.[i];
    return { pitch, group: hand === 'L' ? 2 : 1, ...(finger ? { label: String(finger) } : {}), ...(hand ? { hand } : {}) };
  });
  return { from, to, keys, names: 'keine', ...(w.caption ? { caption: w.caption } : {}) };
}

