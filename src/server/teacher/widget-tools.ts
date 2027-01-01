// Teacher tools that put something to look at or to click into the chat answer (see ChatWidget in
// shared/teacherChat.ts): a keyboard diagram with finger numbers, a few bars of a piece, a "practise now" button
// that opens the practice page with hand, bars, tempo and mode already set, and a video card (YouTube / Vimeo
// only, checked here). They change nothing for the learner.
// Outside the chat (background jobs) there is nowhere to show them; the tool says so to the model.

import { z } from 'zod';
import { getLesson } from '../../shared/curriculum/index.js';
import type { DrillKind } from '../../shared/curriculum/types.js';
import { HAND_OF, excerptScore, writtenBarCount } from '../../shared/excerpt.js';
import { quote } from '../../shared/format.js';
import { completedLessonIds, drillTitle, gateText, isDrillKind, isDrillUnlocked, nextLockedStage } from '../../shared/gating.js';
import { defineMessages, translator, type Lang } from '../../shared/i18n/core.js';
import { lessonTitle } from '../../shared/localTitles.js';
import { noteName } from '../../shared/music.js';
import { NoteInputError, fittedRange, parseNotesInput } from '../../shared/noteInput.js';
import { measureWord, writtenForm } from '../../shared/repeats.js';
import { beatInBar, beatUnit, measureOf, type Score } from '../../shared/score.js';
import { instrumentRange } from '../../shared/settings.js';
import { formatVideoTime, parseVideoTime, parseVideoUrl, videoWatchUrl, type ChatWidget } from '../../shared/teacherChat.js';
import * as store from '../store.js';
import { ToolInputError, def, learnerLocale, scoreTitles, type ToolContext } from './toolkit.js';

export const widgetToolMsg = defineMessages({
  de: {
    practiseNow: 'Jetzt üben',
    practiseBars: '{bars} üben',
    practiseBarsHand: '{bars} {hand} üben',
    left: 'links', right: 'rechts',
    labelKeyboard: 'Zeichnet die Tasten',
    labelExcerpt: 'Sucht die Takte heraus',
    labelPractice: 'Bereitet die Übung vor',
    labelVideo: 'Legt das Video bereit',
    shownVideo: 'Video {title}',
    shownKeyboard: 'Tastatur mit {n} markierten Tasten',
    shownExcerpt: '{bars} aus {piece}',
    shownPractice: 'Knopf „{label}“',
    notShown: 'Nur im Chat sichtbar',
  },
  en: {
    practiseNow: 'Practise now',
    practiseBars: 'Practise {bars}',
    practiseBarsHand: 'Practise {bars}, {hand}',
    left: 'left hand', right: 'right hand',
    labelKeyboard: 'Drawing the keys',
    labelExcerpt: 'Picking out the bars',
    labelPractice: 'Preparing the exercise',
    labelVideo: 'Preparing the video',
    shownVideo: 'Video {title}',
    shownKeyboard: 'Keyboard with {n} marked keys',
    shownExcerpt: '{bars} of {piece}',
    shownPractice: 'Button “{label}”',
    notShown: 'Only visible in the chat',
  },
});

const handShape = z.enum(['left', 'right', 'both']);
const MAX_EXCERPT_BARS = 8;

/** Drill ids of the curriculum and the trainer names of the chat protocol. */
export const TRAINER_OF: Record<DrillKind, 'reading' | 'rhythm' | 'interval' | 'ear' | 'sightread'> = {
  noten: 'reading', rhythmus: 'rhythm', intervalle: 'interval', gehoer: 'ear', blattspiel: 'sightread',
};
const DRILL_OF = Object.fromEntries(Object.entries(TRAINER_OF).map(([d, t]) => [t, d])) as Record<string, DrillKind>;

const NOT_SHOWN = 'Not shown: widgets only appear in the chat. Describe it in words instead.';

function emit(ctx: ToolContext, widget: ChatWidget): boolean {
  if (!ctx.emitWidget) return false;
  ctx.emitWidget(widget);
  return true;
}

async function requirePiece(ctx: ToolContext, scoreId: string): Promise<{ score: Score; title: string }> {
  const score = await store.resolveScore(ctx.sql, ctx.userId, scoreId);
  if (!score) throw new ToolInputError(`Unknown piece "${scoreId}". Ids are listed in get_curriculum and get_learner_profile (pieces).`);
  return { score, title: (await scoreTitles(ctx)).get(scoreId) ?? score.title };
}

/** The notes of the printed bars with the beat they start on, so that the teacher does not have to guess the rhythm. */
function notesWithBeats(score: Score, from: number, to: number, hand: z.infer<typeof handShape> | undefined, naming: Parameters<typeof noteName>[1]) {
  const written = writtenForm(score).score;
  return written.notes
    .map((n) => ({ n, bar: measureOf(written, n.start) + 1 }))
    .filter(({ n, bar }) => bar >= from && bar <= to && (!hand || hand === 'both' || n.hand === HAND_OF[hand]))
    .sort((a, b) => a.n.start - b.n.start || a.n.pitch - b.n.pitch)
    .map(({ n, bar }) => ({
      bar, hand: n.hand === 'R' ? 'right' : 'left', note: noteName(n.pitch, naming, written.keySig, n.acc), beat: beatInBar(written, n.start),
      length_in_beats: Math.round((n.dur / beatUnit(written)) * 100) / 100,
    }));
}

/** Validate printed bars of a piece: inside the piece, at most `max` bars, with notes (of the hand, if one is given). */
function checkBars(score: Score, title: string, from: number, to: number, hand: z.infer<typeof handShape> | undefined, max = MAX_EXCERPT_BARS): void {
  const count = writtenBarCount(score);
  if (to < from || to > count) throw new ToolInputError(`Invalid bars ${from}–${to}: "${title}" has the bars 1 to ${count} (as printed).`);
  if (to - from + 1 > max) throw new ToolInputError(`At most ${max} bars – pick the narrowest spot.`);
  const ex = excerptScore(score, from, to, hand ?? 'both');
  if (!ex.notes.length) throw new ToolInputError(`Bars ${from}–${to}${hand && hand !== 'both' ? ` have no notes for the ${hand} hand` : ' have no notes'} in "${title}".`);
}

const tw = (lang: Lang) => translator(widgetToolMsg, lang);
const toolLabel = (key: 'labelKeyboard' | 'labelExcerpt' | 'labelPractice' | 'labelVideo') => ({ de: tw('de')(key), en: tw('en')(key) });

const showKeyboard = def({
  name: 'show_keyboard',
  description:
    'Shows the learner a keyboard diagram in the chat with the given keys marked and, optionally, finger numbers on them – use it for hand positions (e.g. C position: c\'–g\' with fingers 1–5), ' +
    'chords, scales and fingerings instead of describing keys in words. Notes as MIDI numbers (60 = middle C) or names: scientific with octave number (C4 = middle C, F#4, Bb3) ' +
    'or the text format (c\' = middle C, fis\', b = B flat, h = B natural). Read-only.',
  shape: {
    notes: z.array(z.union([z.number().int(), z.string().min(1).max(8)])).min(1).max(16).describe('Keys to mark, low to high'),
    fingers: z.array(z.number().int().min(1).max(5).nullable()).max(16).optional().describe('Finger number per note, same order (null = no number)'),
    hand: handShape.optional().describe('Hand that plays the marked keys (colours the keys and names the hand)'),
    caption: z.string().max(200).optional().describe('One short line under the diagram, in the learner’s language'),
  },
  readOnly: true,
  label: toolLabel('labelKeyboard'),
  summarize: (result, lang) => {
    const r = (result ?? {}) as { shown?: boolean; keys?: string[] };
    return r.shown ? tw(lang)('shownKeyboard', { n: r.keys?.length ?? 0 }) : tw(lang)('notShown');
  },
  run: async (args, ctx) => {
    let notes: number[];
    try {
      notes = parseNotesInput(args.notes);
    } catch (err) {
      if (err instanceof NoteInputError) throw new ToolInputError(err.message);
      throw err;
    }
    if (args.fingers && args.fingers.length > notes.length) throw new ToolInputError(`${args.fingers.length} finger numbers for ${notes.length} notes – give one per note (null for none).`);
    const { naming } = await learnerLocale(ctx);
    const fingers = args.fingers?.length ? notes.map((_n, i) => (args.fingers![i] ?? null) as 1 | 2 | 3 | 4 | 5 | null) : undefined;
    const widget: ChatWidget = {
      type: 'keyboard', notes, range: fittedRange(notes),
      ...(fingers ? { fingers } : {}), ...(args.hand ? { hand: args.hand } : {}), ...(args.caption ? { caption: args.caption } : {}),
    };
    const shown = emit(ctx, widget);
    const range = instrumentRange((await store.getUser(ctx.sql, ctx.userId)).settings);
    const outside = notes.filter((n) => n < range.low || n > range.high);
    return {
      shown, keys: notes.map((n) => noteName(n, naming)),
      ...(shown ? {} : { hint: NOT_SHOWN }),
      ...(outside.length ? { hint_range: `Outside the learner’s instrument: ${outside.map((n) => noteName(n, naming)).join(', ')}.` } : {}),
    };
  },
});

const showScoreExcerpt = def({
  name: 'show_score_excerpt',
  description:
    `Shows a few bars of a piece in the chat, engraved like on the practice page (with fingering), optionally one hand only – use it when you talk about a spot (problem bars, a fingering, a rhythm). ` +
    `Bars as printed in the music (1-based, inclusive), at most ${MAX_EXCERPT_BARS}. Returns every note with the beat it starts on. Piece ids from get_curriculum / get_learner_profile. Read-only.`,
  shape: {
    score_id: z.string(),
    from_bar: z.number().int().min(1).max(999),
    to_bar: z.number().int().min(1).max(999).optional().describe('Last bar; without it = from_bar'),
    hand: handShape.optional(),
    caption: z.string().max(200).optional().describe('One short line under the excerpt, in the learner’s language'),
  },
  readOnly: true,
  label: toolLabel('labelExcerpt'),
  summarize: (result, lang) => {
    const r = (result ?? {}) as { shown?: boolean; bars_learner?: string; piece?: string };
    return r.shown ? tw(lang)('shownExcerpt', { bars: r.bars_learner ?? '', piece: quote(r.piece ?? '', lang) }) : tw(lang)('notShown');
  },
  run: async (args, ctx) => {
    const { lang, naming } = await learnerLocale(ctx);
    const { score, title } = await requirePiece(ctx, args.score_id);
    const to = args.to_bar ?? args.from_bar;
    checkBars(score, title, args.from_bar, to, args.hand);
    const widget: ChatWidget = {
      type: 'score_excerpt', scoreId: args.score_id, fromBar: args.from_bar, toBar: to,
      ...(args.hand ? { hand: args.hand } : {}), ...(args.caption ? { caption: args.caption } : {}),
    };
    const shown = emit(ctx, widget);
    return { shown, piece: title, bars: measureWord(args.from_bar, to, 'en'), bars_learner: measureWord(args.from_bar, to, lang),
      notes: notesWithBeats(score, args.from_bar, to, args.hand, naming), beats_hint: 'beat = metronome beat of the bar, counted from 1; 2.5 lies between beats 2 and 3', ...(shown ? {} : { hint: NOT_SHOWN }) };
  },
});

const suggestPractice = def({
  name: 'suggest_practice',
  description:
    'Puts a "practise now" button into the chat. For a piece it opens the practice page with presets: hand, a loop over bars (as printed, at most 8), tempo in percent and mode (learn/play) – ' +
    'use it whenever you recommend practising a concrete spot (e.g. after show_score_excerpt). It can also open a lesson (lesson id) or a trainer (noten, rhythmus, intervalle, blattspiel, gehoer). ' +
    'Changes nothing by itself; the learner decides. Read-only.',
  shape: {
    target: z.enum(['piece', 'lesson', 'trainer']),
    id: z.string().describe('Piece id, lesson id or trainer id (noten, rhythmus, intervalle, blattspiel, gehoer)'),
    hand: handShape.optional().describe('piece only'),
    from_bar: z.number().int().min(1).max(999).optional().describe('piece only: first bar of the loop (as printed)'),
    to_bar: z.number().int().min(1).max(999).optional().describe('piece only: last bar of the loop; without it = from_bar'),
    tempo_percent: z.number().int().min(40).max(150).optional().describe('piece only: tempo in percent of the target tempo (play mode)'),
    mode: z.enum(['learn', 'play']).optional().describe('piece only: learn mode waits for the right notes, play mode runs with the metronome'),
    label: z.string().min(3).max(60).optional().describe('Button text in the learner’s language, e.g. "Takt 7–8 links üben"; default: a fitting short text'),
  },
  readOnly: true,
  label: toolLabel('labelPractice'),
  summarize: (result, lang) => {
    const r = (result ?? {}) as { shown?: boolean; label?: string };
    return r.shown ? tw(lang)('shownPractice', { label: r.label ?? '' }) : tw(lang)('notShown');
  },
  run: async (args, ctx) => {
    const { lang } = await learnerLocale(ctx);
    const t = tw(lang);
    let widget: Extract<ChatWidget, { type: 'practice' }>;
    let opens: string;
    if (args.target === 'piece') {
      const { score, title } = await requirePiece(ctx, args.id);
      const hasBars = args.from_bar !== undefined;
      const from = args.from_bar ?? 1;
      const to = args.to_bar ?? from;
      if (args.to_bar !== undefined && !hasBars) throw new ToolInputError('to_bar needs from_bar.');
      if (hasBars) checkBars(score, title, from, to, args.hand);
      const handWord = args.hand && args.hand !== 'both' ? t(args.hand) : '';
      const bars = measureWord(from, to, lang);
      const label = args.label ?? (hasBars ? (handWord ? t('practiseBarsHand', { bars, hand: handWord }) : t('practiseBars', { bars })) : t('practiseNow'));
      widget = {
        type: 'practice', target: { kind: 'piece', scoreId: args.id }, label,
        ...(args.hand ? { hand: args.hand } : {}), ...(hasBars ? { fromBar: from, toBar: to } : {}),
        ...(args.tempo_percent ? { tempoPercent: args.tempo_percent } : {}), ...(args.mode ? { mode: args.mode } : {}),
      };
      opens = `practice page of "${title}"${hasBars ? `, ${measureWord(from, to, 'en')}` : ''}`;
    } else {
      const presets = [args.hand, args.from_bar, args.to_bar, args.tempo_percent, args.mode].some((x) => x !== undefined);
      if (presets) throw new ToolInputError('hand, bars, tempo and mode only apply to a piece. Leave them out for a lesson or a trainer.');
      if (args.target === 'lesson') {
        const lesson = getLesson(args.id);
        if (!lesson) throw new ToolInputError(`Unknown lesson "${args.id}". Ids are listed in get_curriculum.`);
        const title = lessonTitle(lesson, lang);
        widget = { type: 'practice', target: { kind: 'lesson', lessonId: lesson.id }, label: args.label ?? title };
        opens = `lesson "${title}"`;
      } else {
        const drill = isDrillKind(args.id) ? args.id : DRILL_OF[args.id];
        if (!drill) throw new ToolInputError(`Unknown trainer "${args.id}". Valid: noten, rhythmus, intervalle, blattspiel, gehoer.`);
        const done = completedLessonIds(await store.getLessons(ctx.sql, ctx.userId));
        if (!isDrillUnlocked(drill, done)) {
          const gate = nextLockedStage(drill, done);
          throw new ToolInputError(`"${drillTitle(drill, 'en')}" is still locked${gate ? ` (${gateText(gate, 'en')})` : ''}. Suggest the lesson that opens it instead.`);
        }
        widget = { type: 'practice', target: { kind: 'trainer', trainer: TRAINER_OF[drill] }, label: args.label ?? drillTitle(drill, lang) };
        opens = `trainer "${drillTitle(drill, 'en')}"`;
      }
    }
    const shown = emit(ctx, widget);
    return { shown, opens, label: widget.label, ...(shown ? {} : { hint: NOT_SHOWN }) };
  },
});

const showVideo = def({
  name: 'show_video',
  description:
    'Shows the learner a video card in the chat: title, channel, a preview image and the start time; a click opens the video at that time. ' +
    'Only YouTube (youtube.com, youtu.be, youtube-nocookie.com) and Vimeo addresses are accepted – find them with WebSearch first and only pass an address you actually found. ' +
    'Use it for a short, reputable clip that shows what words cannot (finger technique, hand position, how a piece sounds or is performed), with start at the moment that matters. Read-only.',
  shape: {
    url: z.string().min(10).max(500).describe('The video address as found (YouTube or Vimeo)'),
    title: z.string().min(2).max(150).describe('The video title as shown on the video page'),
    channel: z.string().max(80).optional().describe('Channel or author, as shown on the video page'),
    start: z.union([z.number().int().min(0), z.string().max(12)]).optional().describe('Where to start: seconds or "m:ss" (default: the t= of the address, else the beginning)'),
    note: z.string().max(200).optional().describe('One short line in the learner’s language: what to watch for'),
  },
  readOnly: true,
  label: toolLabel('labelVideo'),
  summarize: (result, lang) => {
    const r = (result ?? {}) as { shown?: boolean; title?: string };
    return r.shown ? tw(lang)('shownVideo', { title: quote(r.title ?? '', lang) }) : tw(lang)('notShown');
  },
  run: async (args, ctx) => {
    const parsed = parseVideoUrl(args.url);
    if (!parsed) throw new ToolInputError('Only YouTube or Vimeo video addresses are accepted (a single video, e.g. https://www.youtube.com/watch?v=… or https://vimeo.com/123456). Search with WebSearch and pass an address you found.');
    const start = args.start !== undefined ? parseVideoTime(args.start) : parsed.start;
    if (args.start !== undefined && start === null) throw new ToolInputError(`Invalid start "${args.start}": give seconds (83) or minutes:seconds ("1:23").`);
    const widget: ChatWidget = {
      type: 'video', provider: parsed.provider, videoId: parsed.videoId, title: args.title.trim(),
      ...(args.channel?.trim() ? { channel: args.channel.trim() } : {}), ...(start ? { start } : {}), ...(args.note?.trim() ? { note: args.note.trim() } : {}),
    };
    const shown = emit(ctx, widget);
    return { shown, title: widget.title, opens: videoWatchUrl(widget), ...(start ? { starts_at: formatVideoTime(start) } : {}), ...(shown ? {} : { hint: NOT_SHOWN }) };
  },
});

export const WIDGET_TOOLS = [showKeyboard, showScoreExcerpt, suggestPractice, showVideo] as const;
