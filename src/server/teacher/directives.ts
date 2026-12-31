// Directives: bounded, expiring, revocable steering of the daily plan and the exercise generators.
// Rows with source 'teacher' are written by the teacher tools; rows with source 'rules' mirror what the learner
// model derived for the day, so that the learner sees (and can lift) every directive in one place.

import type { DrillKind } from '../../shared/curriculum/types.js';
import { addDays } from '../../shared/dates.js';
import type { Lang } from '../../shared/i18n/core.js';
import { directiveKey, type PlanDirective } from '../../shared/plan.js';
import type { RhythmCell } from '../../shared/rhythm.js';
import type { HandSel } from '../../shared/score.js';
import type { GeneratorBias } from '../../shared/learner/types.js';
import type { Sql } from '../db.js';
import { serverText } from '../messages.js';

export type DirectiveKind = 'focus' | 'pace' | 'tempo' | 'learnOnly' | 'drill' | 'pauseNew';
export type DirectiveSource = 'teacher' | 'rules';
export type DirectiveStatus = 'active' | 'expired' | 'revoked' | 'replaced';

export interface DirectivePayload {
  /** focus, tempo, learnOnly */
  scoreId?: string;
  /** focus: played measures to loop (0-based, inclusive) and how the music numbers them */
  measures?: [number, number];
  measureLabel?: string;
  hands?: HandSel;
  /** pace */
  pace?: 'slower' | 'normal' | 'faster';
  /** tempo */
  tempoPct?: number;
  /** drill, with optional generator bias */
  drill?: DrillKind;
  focusNotes?: number[];
  focusRhythms?: RhythmCell[];
  /** interval groups ("int:4", "akk:G7") to feature */
  weakGroups?: string[];
}

export interface Directive {
  id: string;
  kind: DirectiveKind;
  payload: DirectivePayload;
  reason: string;
  source: DirectiveSource;
  status: DirectiveStatus;
  createdOn: string;
  expiresOn: string;
  createdAt: string;
  /** score title for display */
  title?: string;
}

/** The teacher may hold this many directives at a time, each for at most this many days. */
export const MAX_TEACHER_DIRECTIVES = 6;
export const MAX_DIRECTIVE_DAYS = 14;
export const DEFAULT_DIRECTIVE_DAYS: Record<DirectiveKind, number> = { focus: 3, pace: 7, tempo: 7, learnOnly: 7, drill: 3, pauseNew: 3 };

export class DirectiveLimitError extends Error {}

function rowToDirective(r: Record<string, unknown>): Directive {
  return {
    id: String(r.id), kind: r.kind as DirectiveKind, payload: r.payload as DirectivePayload, reason: r.reason as string, source: r.source as DirectiveSource,
    status: r.status as DirectiveStatus, createdOn: r.created_on as string, expiresOn: r.expires_on as string, createdAt: new Date(r.created_at as string).toISOString(),
  };
}

/** The directive as the plan generator takes it; a teacher's reason gets its prefix in `lang` (the reason itself stays as written). */
export function toPlanDirective(d: Pick<Directive, 'kind' | 'payload' | 'reason' | 'source'>, lang: Lang = 'de'): PlanDirective | null {
  const reason = d.source === 'teacher' ? serverText(lang, 'fromTeacher', { reason: d.reason }) : d.reason;
  const p = d.payload;
  switch (d.kind) {
    case 'focus': return p.scoreId ? { type: 'focus', scoreId: p.scoreId, ...(p.measures ? { measures: p.measures } : {}), ...(p.hands ? { hands: p.hands } : {}), reason } : null;
    case 'pace': return p.pace ? { type: 'pace', pace: p.pace, reason } : null;
    case 'tempo': return p.scoreId && p.tempoPct ? { type: 'tempo', scoreId: p.scoreId, tempoPct: p.tempoPct, reason } : null;
    case 'learnOnly': return p.scoreId ? { type: 'learnOnly', scoreId: p.scoreId, reason } : null;
    case 'drill': return p.drill ? { type: 'drill', drill: p.drill, reason } : null;
    case 'pauseNew': return { type: 'pauseNew', reason };
  }
}

function fromPlanDirective(d: PlanDirective): { kind: DirectiveKind; payload: DirectivePayload; reason: string } {
  switch (d.type) {
    case 'focus': return { kind: 'focus', payload: { scoreId: d.scoreId, ...(d.measures ? { measures: d.measures } : {}), ...(d.hands ? { hands: d.hands } : {}) }, reason: d.reason };
    case 'pace': return { kind: 'pace', payload: { pace: d.pace }, reason: d.reason };
    case 'tempo': return { kind: 'tempo', payload: { scoreId: d.scoreId, tempoPct: d.tempoPct }, reason: d.reason };
    case 'learnOnly': return { kind: 'learnOnly', payload: { scoreId: d.scoreId }, reason: d.reason };
    case 'drill': return { kind: 'drill', payload: { drill: d.drill }, reason: d.reason };
    case 'pauseNew': return { kind: 'pauseNew', payload: {}, reason: d.reason };
  }
}

/** One directive per key: the kind, for tempo and learnOnly also the piece. */
export function keyOf(kind: DirectiveKind, payload: DirectivePayload): string {
  return kind === 'tempo' || kind === 'learnOnly' ? `${kind}:${payload.scoreId}` : kind;
}

/** What a rule directive is about – a revoked one does not come back for the same target. */
function targetOf(kind: DirectiveKind, payload: DirectivePayload): string {
  return `${kind}:${payload.scoreId ?? payload.drill ?? payload.pace ?? ''}`;
}

/** Key order of a jsonb value is not the order it was written in. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

async function expireOld(sql: Sql, userId: string, day: string): Promise<void> {
  await sql`UPDATE teacher_directives SET status = 'expired', ended_at = now() WHERE user_id = ${userId} AND status = 'active' AND expires_on < ${day}`;
}

/** Active directives on `day`, newest first; with `ended` also those that ended in the last days. */
export async function listDirectives(sql: Sql, userId: string, day: string, opts: { source?: DirectiveSource; ended?: boolean } = {}): Promise<Directive[]> {
  await expireOld(sql, userId, day);
  const rows = await sql`
    SELECT * FROM teacher_directives
    WHERE user_id = ${userId} ${opts.source ? sql`AND source = ${opts.source}` : sql``}
      AND (status = 'active' ${opts.ended ? sql`OR (status IN ('expired', 'revoked') AND created_on >= ${addDays(day, -21)})` : sql``})
    ORDER BY (status = 'active') DESC, created_at DESC, id DESC LIMIT 60`;
  return rows.map(rowToDirective);
}

export interface NewDirective {
  kind: DirectiveKind;
  payload: DirectivePayload;
  reason: string;
  source: DirectiveSource;
  /** validity in days including `day` (default per kind, at most MAX_DIRECTIVE_DAYS) */
  days?: number;
}

/** Store a directive; an active one of the same source with the same key is replaced. */
export async function createDirective(sql: Sql, userId: string, day: string, d: NewDirective): Promise<Directive> {
  await expireOld(sql, userId, day);
  const days = Math.max(1, Math.min(MAX_DIRECTIVE_DAYS, Math.round(d.days ?? DEFAULT_DIRECTIVE_DAYS[d.kind])));
  const key = keyOf(d.kind, d.payload);
  const active = await sql`SELECT id, kind, payload FROM teacher_directives WHERE user_id = ${userId} AND source = ${d.source} AND status = 'active'`;
  const same = active.filter((r) => keyOf(r.kind as DirectiveKind, r.payload as DirectivePayload) === key);
  if (d.source === 'teacher' && active.length - same.length >= MAX_TEACHER_DIRECTIVES) {
    throw new DirectiveLimitError(`${MAX_TEACHER_DIRECTIVES} directives are already active. Revoke one with revoke_directive first.`);
  }
  if (same.length) await sql`UPDATE teacher_directives SET status = 'replaced', ended_at = now() WHERE user_id = ${userId} AND id IN ${sql(same.map((r) => r.id as string))}`;
  const [row] = await sql`
    INSERT INTO teacher_directives (user_id, created_on, expires_on, kind, payload, reason, source)
    VALUES (${userId}, ${day}, ${addDays(day, days - 1)}, ${d.kind}, ${sql.json(d.payload as never)}, ${d.reason}, ${d.source})
    RETURNING *`;
  return rowToDirective(row);
}

/** Lift a directive (learner on the teacher page, or the teacher itself). Returns false when there is no such active directive. */
export async function revokeDirective(sql: Sql, userId: string, id: string): Promise<boolean> {
  if (!/^\d+$/.test(id)) return false;
  const rows = await sql`UPDATE teacher_directives SET status = 'revoked', ended_at = now() WHERE user_id = ${userId} AND id = ${id} AND status = 'active' RETURNING id`;
  return rows.length > 0;
}

/**
 * Mirror the rule directives of `day` into the table and return those that take effect: a rule directive the
 * learner lifted in the last three days stays away.
 */
export async function syncRuleDirectives(sql: Sql, userId: string, day: string, wanted: PlanDirective[]): Promise<PlanDirective[]> {
  await expireOld(sql, userId, day);
  const rows = await sql`
    SELECT id, kind, payload, reason, status FROM teacher_directives
    WHERE user_id = ${userId} AND source = 'rules' AND (status = 'active' OR (status = 'revoked' AND ended_at > now() - interval '3 days'))`;
  const revoked = new Set(rows.filter((r) => r.status === 'revoked').map((r) => targetOf(r.kind as DirectiveKind, r.payload as DirectivePayload)));
  const active = rows.filter((r) => r.status === 'active');
  const keep = new Set<string>();
  const out: PlanDirective[] = [];
  const seen = new Set<string>();
  for (const d of wanted) {
    if (seen.has(directiveKey(d))) continue;
    seen.add(directiveKey(d));
    const n = fromPlanDirective(d);
    if (revoked.has(targetOf(n.kind, n.payload))) continue;
    out.push(d);
    const same = active.find((r) => r.kind === n.kind && canon(r.payload) === canon(n.payload) && r.reason === n.reason);
    if (same) {
      keep.add(String(same.id));
      await sql`UPDATE teacher_directives SET expires_on = GREATEST(expires_on, ${day}::date) WHERE id = ${same.id as string}`;
    } else {
      await sql`
        INSERT INTO teacher_directives (user_id, created_on, expires_on, kind, payload, reason, source)
        VALUES (${userId}, ${day}, ${day}, ${n.kind}, ${sql.json(n.payload as never)}, ${n.reason}, 'rules')`;
    }
  }
  const gone = active.filter((r) => !keep.has(String(r.id))).map((r) => r.id as string);
  if (gone.length) await sql`UPDATE teacher_directives SET status = 'expired', ended_at = now() WHERE user_id = ${userId} AND id IN ${sql(gone)}`;
  return out;
}

/** Generator bias the teacher prescribed with drill directives. */
export function teacherBias(directives: Directive[], lang: Lang = 'de'): Partial<{ [K in keyof GeneratorBias]: Partial<GeneratorBias[K]> }> {
  const out: ReturnType<typeof teacherBias> = {};
  for (const d of directives) {
    if (d.kind !== 'drill' || d.source !== 'teacher' || d.status !== 'active') continue;
    const p = d.payload;
    const reason = serverText(lang, 'fromTeacher', { reason: d.reason });
    if (p.drill === 'blattspiel' && (p.focusNotes?.length || p.focusRhythms?.length)) out.sightread = { focusNotes: p.focusNotes ?? [], focusRhythms: p.focusRhythms ?? [], reason };
    if (p.drill === 'gehoer' && p.focusNotes?.length) out.ear = { focusNotes: p.focusNotes, reason };
    if (p.drill === 'intervalle' && p.weakGroups?.length) out.intervals = { weak: Object.fromEntries(p.weakGroups.map((g) => [g, 3])), reason };
    if (p.drill === 'noten' && p.focusNotes?.length) {
      out.reading = { focusCards: p.focusNotes.flatMap((n) => [`r:t:${n}`, `r:b:${n}`]), reason };
    }
  }
  return out;
}
