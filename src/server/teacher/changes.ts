// Change log of the teacher (table teacher_changes, migration 011): every writing tool records what it changed for
// the learner, with the state before and after, and puts a "change" card into the chat. The learner can undo a
// change from the card. An undo reverts exactly that change and nothing else, and only while the state is still the
// one the change left behind – once the learner (or anything else) moved on, it is refused with a friendly message.
//
// Undo per kind:
//   plan        the plan of that day goes back to the one before (none before: the teacher's plan is removed and the
//               app builds the automatic one again). Refused when the plan changed since (a block ticked off, a newer plan).
//   directive   set_focus / set_pace / set_tempo_target / set_learn_mode / prescribe_drill / pause_new: the new directive is lifted and the
//               directives it replaced come back if they have not expired. Refused when it is no longer active.
//   revoke      the lifted directive is active again. Refused when it has expired, or a newer one of the same kind is active.
//   exercise    the exercise the teacher wrote is removed. Refused once it was played or is part of a plan from today on.
//   note_add    the note is removed. Refused when it was changed since.
//   note_update the note gets its previous topic and text back. Refused when it was changed since (or deleted).
//   milestone   not undoable (the learner has already been congratulated); recorded for the log only.

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { defineMessages, formatDate, translator, type Lang } from '../../shared/i18n/core.js';
import type { DailyPlan } from '../../shared/plan.js';
import type { ChatWidget } from '../../shared/teacherChat.js';
import { refreshUntouchedPlan } from '../adaptive.js';
import { tx, type Sql } from '../db.js';
import * as store from '../store.js';
import { MAX_TEACHER_DIRECTIVES, keyOf, type DirectiveKind, type DirectivePayload } from './directives.js';
import type { ToolContext } from './toolkit.js';

export type ChangeKind = 'plan' | 'directive' | 'revoke' | 'exercise' | 'note_add' | 'note_update' | 'milestone';

export interface TeacherChange {
  id: string;
  tool: string;
  kind: ChangeKind;
  summary: string;
  undoable: boolean;
  undone: boolean;
  createdAt: string;
  undoneAt: string | null;
}

export const changeMsg = defineMessages({
  de: {
    plan: 'Tagesplan für {day} gesetzt: {blocks}',
    today: 'heute',
    tomorrow: 'morgen',
    focus: 'Fokus bis {until}: {what}',
    pace: 'Tempo im Lernpfad bis {until}: {pace}',
    paceSlower: 'langsamer', paceNormal: 'normal', paceFaster: 'schneller',
    tempo: 'Übetempo für {piece} bis {until}: {pct} %',
    learnOnly: 'Nur Lernmodus für {piece} bis {until}',
    drill: 'Trainer fest im Plan bis {until}: {drill}',
    pauseNew: 'Neuer Stoff pausiert bis {until}',
    revoke: 'Vorgabe aufgehoben: {what}',
    exercise: 'Neue Übung unter Stücke: {title}',
    noteAdd: 'Gemerkt: {topic}',
    noteUpdate: 'Notiz aktualisiert: {topic}',
    milestone: 'Meilenstein verliehen: {title}',
    bars: 'Takt {from}', barsRange: 'Takte {from}–{to}',
    leftHand: 'linke Hand', rightHand: 'rechte Hand',
    kindFocus: 'Fokus', kindPace: 'Tempo im Lernpfad', kindTempo: 'Übetempo', kindLearnOnly: 'nur Lernmodus', kindDrill: 'fester Trainer', kindPauseNew: 'Pause für neuen Stoff',
    // refusals of an undo
    notFound: 'Diese Änderung gibt es nicht.',
    notUndoable: 'Diese Änderung lässt sich nicht rückgängig machen.',
    movedOnPlan: 'Der Tagesplan hat sich seitdem geändert (zum Beispiel wurde ein Block abgehakt) – ich lasse ihn deshalb so.',
    movedOnDirective: 'Die Vorgabe gilt schon nicht mehr (abgelaufen, ersetzt oder aufgehoben) – es gibt nichts mehr zurückzunehmen.',
    movedOnRevoke: 'Die Vorgabe kann nicht zurückkommen: sie ist inzwischen abgelaufen oder es gilt schon eine neue derselben Art.',
    tooManyDirectives: 'Es sind schon zu viele Vorgaben des Lehrers aktiv – hebe zuerst eine auf.',
    movedOnExercise: 'Die Übung bleibt: du hast sie schon gespielt oder sie steht im Plan. Unter Stücke kannst du sie selbst löschen.',
    movedOnNote: 'Die Notiz wurde seitdem geändert – ich lasse sie deshalb so.',
  },
  en: {
    plan: 'Daily plan for {day} set: {blocks}',
    today: 'today',
    tomorrow: 'tomorrow',
    focus: 'Focus until {until}: {what}',
    pace: 'Pace on the path until {until}: {pace}',
    paceSlower: 'slower', paceNormal: 'normal', paceFaster: 'faster',
    tempo: 'Practice tempo for {piece} until {until}: {pct}%',
    learnOnly: 'Learn mode only for {piece} until {until}',
    drill: 'Trainer fixed in the plan until {until}: {drill}',
    pauseNew: 'New material paused until {until}',
    revoke: 'Directive lifted: {what}',
    exercise: 'New exercise in Pieces: {title}',
    noteAdd: 'Noted: {topic}',
    noteUpdate: 'Note updated: {topic}',
    milestone: 'Milestone awarded: {title}',
    bars: 'bar {from}', barsRange: 'bars {from}–{to}',
    leftHand: 'left hand', rightHand: 'right hand',
    kindFocus: 'focus', kindPace: 'pace on the path', kindTempo: 'practice tempo', kindLearnOnly: 'learn mode only', kindDrill: 'fixed trainer', kindPauseNew: 'pause for new material',
    notFound: 'This change does not exist.',
    notUndoable: 'This change cannot be undone.',
    movedOnPlan: 'The daily plan has changed since (for example a block was ticked off) – so I am leaving it as it is.',
    movedOnDirective: 'The directive no longer applies (expired, replaced or lifted) – there is nothing left to take back.',
    movedOnRevoke: 'The directive cannot come back: it has expired meanwhile or a new one of the same kind is in place.',
    tooManyDirectives: 'Too many of the teacher’s directives are active already – lift one first.',
    movedOnExercise: 'The exercise stays: you have played it already or it is in a plan. You can delete it yourself in Pieces.',
    movedOnNote: 'The note has changed since – so I am leaving it as it is.',
  },
});

export type ChangeMsgKey = keyof typeof changeMsg.de;

/** An undo that cannot be done; `key` names the friendly message (changeMsg). */
export class UndoRefused extends Error {
  constructor(public status: number, public code: string, public key: ChangeMsgKey) {
    super(translator(changeMsg, 'en')(key));
  }

  localized(lang: Lang): string {
    return translator(changeMsg, lang)(this.key);
  }
}

export const shortDate = (lang: Lang, day: string) => formatDate(lang, day, { day: 'numeric', month: 'long' });

export interface NewChange {
  tool: string;
  kind: ChangeKind;
  target: string;
  summary: string;
  before: unknown;
  after: unknown;
  undoable: boolean;
}

/** Record a change and put its card into the chat. Returns the id (null when the change cannot be undone). */
export async function recordChange(ctx: ToolContext, c: NewChange): Promise<string | null> {
  const [row] = await ctx.sql`
    INSERT INTO teacher_changes (user_id, tool, kind, target, summary, before, after, undoable, job_id)
    VALUES (${ctx.userId}, ${c.tool}, ${c.kind}, ${c.target}, ${c.summary}, ${c.before === null || c.before === undefined ? null : ctx.sql.json(c.before as never)},
      ${c.after === null || c.after === undefined ? null : ctx.sql.json(c.after as never)}, ${c.undoable}, ${ctx.jobId ?? null})
    RETURNING id`;
  const changeId = c.undoable ? String(row.id) : null;
  const widget: ChatWidget = { type: 'change', summary: c.summary, changeId };
  ctx.emitWidget?.(widget);
  return changeId;
}

function rowToChange(r: Record<string, unknown>): TeacherChange {
  return {
    id: String(r.id), tool: r.tool as string, kind: r.kind as ChangeKind, summary: r.summary as string, undoable: r.undoable as boolean, undone: !!r.undone_at,
    createdAt: new Date(r.created_at as string).toISOString(), undoneAt: r.undone_at ? new Date(r.undone_at as string).toISOString() : null,
  };
}

export async function getChange(sql: Sql, userId: string, id: string): Promise<TeacherChange | null> {
  if (!/^\d+$/.test(id)) return null;
  const [row] = await sql`SELECT * FROM teacher_changes WHERE user_id = ${userId} AND id = ${id}`;
  return row ? rowToChange(row) : null;
}

/** Key order of a jsonb value is not the order it was written in. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
const samePlan = (a: DailyPlan | null, b: DailyPlan | null) =>
  canon(a && { source: a.source, message: a.message, items: a.items }) === canon(b && { source: b.source, message: b.message, items: b.items });

/** What before/after hold per kind. */
export interface DirectiveChange { directiveId: string; replaced: string[] }
export interface RevokeChange { directiveId: string; kind: DirectiveKind; payload: DirectivePayload; source: string }
export interface NoteState { topic: string; content: string }

/**
 * Undo a change. Idempotent: a change that is already undone is returned as it is. Throws UndoRefused when it is
 * unknown, not undoable or when the state has moved on since.
 */
export async function undoChange(sql: Sql, userId: string, id: string, today: string, lang?: Lang): Promise<TeacherChange> {
  if (!/^\d+$/.test(id)) throw new UndoRefused(404, 'not_found', 'notFound');
  let refreshPlan = false;
  const change = await tx(sql, async (t) => {
    const [row] = await t`SELECT * FROM teacher_changes WHERE user_id = ${userId} AND id = ${id} FOR UPDATE`;
    if (!row) throw new UndoRefused(404, 'not_found', 'notFound');
    if (row.undone_at) return rowToChange(row);
    if (!row.undoable) throw new UndoRefused(409, 'not_undoable', 'notUndoable');
    const kind = row.kind as ChangeKind;
    const before = row.before as unknown;
    const after = row.after as unknown;
    switch (kind) {
      case 'plan': {
        const day = row.target as string;
        const current = await store.getPlan(t, userId, day);
        if (day < today || !samePlan(current, after as DailyPlan)) throw new UndoRefused(409, 'moved_on', 'movedOnPlan');
        if (before) await store.savePlan(t, userId, before as DailyPlan);
        else await t`DELETE FROM daily_plans WHERE user_id = ${userId} AND day = ${day} AND source = 'teacher'`;
        break;
      }
      case 'directive': {
        const d = after as DirectiveChange;
        const rows = await t`
          UPDATE teacher_directives SET status = 'revoked', ended_at = now()
          WHERE user_id = ${userId} AND id = ${d.directiveId} AND status = 'active' AND expires_on >= ${today} RETURNING id`;
        if (!rows.length) throw new UndoRefused(409, 'moved_on', 'movedOnDirective');
        if (d.replaced.length) {
          await t`
            UPDATE teacher_directives SET status = 'active', ended_at = NULL
            WHERE user_id = ${userId} AND id IN ${t(d.replaced)} AND status = 'replaced' AND expires_on >= ${today}`;
        }
        refreshPlan = true;
        break;
      }
      case 'revoke': {
        const r = before as RevokeChange;
        const [dir] = await t`SELECT id, kind, payload, source, status, expires_on FROM teacher_directives WHERE user_id = ${userId} AND id = ${r.directiveId}`;
        if (!dir || dir.status !== 'revoked' || (dir.expires_on as string) < today) throw new UndoRefused(409, 'moved_on', 'movedOnRevoke');
        const active = await t`SELECT kind, payload FROM teacher_directives WHERE user_id = ${userId} AND source = ${dir.source as string} AND status = 'active'`;
        if (active.some((a) => keyOf(a.kind as DirectiveKind, a.payload as DirectivePayload) === keyOf(dir.kind as DirectiveKind, dir.payload as DirectivePayload))) {
          throw new UndoRefused(409, 'moved_on', 'movedOnRevoke');
        }
        if (dir.source === 'teacher' && active.length >= MAX_TEACHER_DIRECTIVES) throw new UndoRefused(409, 'limit', 'tooManyDirectives');
        await t`UPDATE teacher_directives SET status = 'active', ended_at = NULL WHERE user_id = ${userId} AND id = ${r.directiveId}`;
        refreshPlan = true;
        break;
      }
      case 'exercise': {
        const scoreId = row.target as string;
        const [played] = await t`SELECT 1 FROM attempts WHERE user_id = ${userId} AND score_id = ${scoreId} LIMIT 1`;
        const [progress] = await t`SELECT 1 FROM piece_progress WHERE user_id = ${userId} AND score_id = ${scoreId} LIMIT 1`;
        const [planned] = await t`
          SELECT 1 FROM daily_plans WHERE user_id = ${userId} AND day >= ${today} AND items @> ${t.json([{ ref: { type: 'score', id: scoreId } }] as never)} LIMIT 1`;
        if (played || progress || planned) throw new UndoRefused(409, 'moved_on', 'movedOnExercise');
        // only the exercise the teacher wrote; already deleted by the learner: nothing left to do
        await t`DELETE FROM custom_scores WHERE user_id = ${userId} AND id = ${scoreId} AND origin = 'teacher'`;
        await t`UPDATE users SET settings = settings || '{"bossId": null}'::jsonb WHERE id = ${userId} AND settings->>'bossId' = ${scoreId}`;
        break;
      }
      case 'note_add': {
        const a = after as NoteState;
        const [note] = await t`SELECT topic, content FROM teacher_notes WHERE user_id = ${userId} AND id = ${row.target as string}`;
        if (note && (note.topic !== a.topic || note.content !== a.content)) throw new UndoRefused(409, 'moved_on', 'movedOnNote');
        if (note) await t`DELETE FROM teacher_notes WHERE user_id = ${userId} AND id = ${row.target as string}`;
        break;
      }
      case 'note_update': {
        const a = after as NoteState;
        const b = before as NoteState;
        const [note] = await t`SELECT topic, content FROM teacher_notes WHERE user_id = ${userId} AND id = ${row.target as string}`;
        if (!note || note.topic !== a.topic || note.content !== a.content) throw new UndoRefused(409, 'moved_on', 'movedOnNote');
        await t`UPDATE teacher_notes SET topic = ${b.topic}, content = ${b.content}, updated_at = now() WHERE user_id = ${userId} AND id = ${row.target as string}`;
        break;
      }
      case 'milestone':
        throw new UndoRefused(409, 'not_undoable', 'notUndoable');
    }
    const [done] = await t`UPDATE teacher_changes SET undone_at = now() WHERE id = ${id} RETURNING *`;
    return rowToChange(done);
  });
  if (refreshPlan) await refreshUntouchedPlan(sql, userId, today, lang);
  return change;
}

/** GET /teacher/changes/:id (state for the card) and POST /teacher/changes/:id/undo – only the owner sees their changes. */
export function registerChangeRoutes(api: FastifyInstance, deps: { sql: Sql; day: (req: FastifyRequest) => string }): void {
  const { sql } = deps;
  const idOf = (req: FastifyRequest) => (req.params as { id: string }).id;
  api.get('/teacher/changes/:id', async (req, reply) => {
    const change = await getChange(sql, req.user.id, idOf(req));
    if (!change) return reply.code(404).send({ error: 'not_found', message: translator(changeMsg, req.lang)('notFound') });
    return { change };
  });
  api.post('/teacher/changes/:id/undo', async (req, reply) => {
    try {
      return { change: await undoChange(sql, req.user.id, idOf(req), deps.day(req), req.lang) };
    } catch (err) {
      if (err instanceof UndoRefused) return reply.code(err.status).send({ error: err.code, message: err.localized(req.lang) });
      throw err;
    }
  });
}
