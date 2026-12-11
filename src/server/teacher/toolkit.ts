// Shared base of the teacher tools: context, tool definition and the error the model may read.
//
// Everything the model reads here is English: tool descriptions, the keys of the JSON a tool returns, its error
// messages. Texts the learner reads – titles of pieces and lessons, skill names, evidence sentences, reasons – are
// in the learner's language, so that the teacher can quote them as they appear in the app.

import { z } from 'zod';
import { CURRICULUM_SCORES } from '../../shared/curriculum/index.js';
import { DEFAULT_LANG, type Lang } from '../../shared/i18n/core.js';
import { scoreTitle } from '../../shared/localTitles.js';
import { noteName, type NoteNaming } from '../../shared/music.js';
import { instrumentRange, type Settings } from '../../shared/settings.js';
import type { ChatWidget } from '../../shared/teacherChat.js';
import type { Sql } from '../db.js';
import * as store from '../store.js';

export interface ToolContext {
  sql: Sql;
  userId: string;
  /** the learner's local calendar day */
  today: string;
  /** background job this run belongs to (feedback is linked to it) */
  jobId?: string;
  /** what give_feedback writes in this run (default: session) */
  feedbackKind?: 'session' | 'week' | 'checkpoint';
  /** the learner's language (default: the language of the settings); filled in by `learnerLocale` */
  lang?: Lang;
  /** the learner's note naming (default: the settings); filled in by `learnerLocale` */
  naming?: NoteNaming;
  /**
   * Chat runs only: place a widget into the answer, right after what the teacher has written so far (the tool's
   * own card). Undefined in background jobs and scripted tests – tools must work without it.
   */
  emitWidget?: (w: ChatWidget) => void;
}

export interface TeacherTool<Shape extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  description: string;
  shape: Shape;
  readOnly: boolean;
  /** what the tool card in the chat says while the tool runs, in the learner's language ("Liest dein Lernprofil") */
  label?: { de: string; en: string };
  /** one-line outcome for the tool card ("12 Versuche in 7 Tagen"); gets what `run` returned, as JSON (no Dates) */
  summarize?: (result: unknown, lang: Lang) => string;
  run: (args: z.infer<z.ZodObject<Shape>>, ctx: ToolContext) => Promise<unknown>;
}

export function def<Shape extends z.ZodRawShape>(t: TeacherTool<Shape>): TeacherTool<Shape> {
  return t;
}

/** Errors the model should read and react to (wrong id, invalid exercise text …). */
export class ToolInputError extends Error {}

export const round = (x: number | null | undefined, digits = 0) => (x === null || x === undefined ? null : Math.round(x * 10 ** digits) / 10 ** digits);

/** Language and note naming of the learner; read from the settings once per context. */
export async function learnerLocale(ctx: ToolContext): Promise<{ lang: Lang; naming: NoteNaming }> {
  if (!ctx.lang || !ctx.naming) {
    const { settings } = await store.getUser(ctx.sql, ctx.userId);
    ctx.lang ??= settings.language ?? DEFAULT_LANG;
    ctx.naming ??= settings.naming;
  }
  return { lang: ctx.lang, naming: ctx.naming };
}

/** Titles of all scores the learner can see, in the learner's language. */
export async function scoreTitles(ctx: ToolContext): Promise<Map<string, string>> {
  const { lang } = await learnerLocale(ctx);
  const titles = new Map<string, string>();
  for (const id of CURRICULUM_SCORES.keys()) titles.set(id, scoreTitle(id, lang));
  for (const c of await store.listCustomScores(ctx.sql, ctx.userId)) titles.set(c.id, c.title);
  return titles;
}

/** The learner's instrument as the teacher sees it (from the instrument profile in the settings). */
export function instrumentSummary(s: Settings): { keys: number; range: string; touch_sensitive: string } {
  const r = instrumentRange(s);
  const notMeasurable = 'loudness and evenness of touch cannot be measured';
  const touch = s.velocityMode === 'on' ? 'yes (set by the learner)'
    : s.velocityMode === 'off' ? `no (set by the learner) – ${notMeasurable}`
    : s.velocityDetected === 'fixed' ? `no (detected: every note arrives with the same velocity) – ${notMeasurable}`
    : s.velocityDetected === 'sensitive' ? 'yes (detected)' : 'unknown so far';
  return { keys: r.keys, range: `${noteName(r.low, s.naming)} to ${noteName(r.high, s.naming)}`, touch_sensitive: touch };
}

/** How the learner is addressed and how notes are named – part of every briefing, so that the language rule of the system prompt has its facts. */
export function languageSummary(lang: Lang, naming: NoteNaming): { language: string; note_naming: string } {
  return {
    language: lang === 'de' ? 'German (de) – write to the learner in German, informal "du"' : 'English (en) – write to the learner in English',
    note_naming: naming === 'de' ? 'German (H = B natural, B = B flat; c¹ = middle C)' : 'English (B = B natural, B♭; C4 = middle C)',
  };
}
