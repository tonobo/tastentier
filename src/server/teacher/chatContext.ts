// What a chat run tells the teacher besides the learner's message.
//
// - A thread without an SDK session (its first run, the backfilled old conversation, or a runner without
//   sessions): the full context – date, language, the last feedback, the learner briefing on the first run of a
//   fresh thread and the conversation of the thread so far as text.
// - A thread whose session is resumed: the teacher remembers the conversation itself, so it only gets a short
//   update of what happened since its last answer (attempts, trainer sessions, new feedback).
//
// Volatile data goes into the user turn so the system prompt stays cacheable.

import { CURRICULUM_SCORES } from '../../shared/curriculum/index.js';
import { formatDate, type Lang } from '../../shared/i18n/core.js';
import { scoreTitle } from '../../shared/localTitles.js';
import type { Sql } from '../db.js';
import * as store from '../store.js';
import { teacherBriefing } from './adaptive-tools.js';

const HISTORY_MESSAGES = 12;

interface HistoryRow {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

async function history(sql: Sql, userId: string, opts: { threadId?: string; beforeId?: string; omitMessageId?: string }): Promise<HistoryRow[]> {
  const rows = await sql`
    SELECT id, role, content FROM chat_messages
    WHERE user_id = ${userId}
      ${opts.threadId ? sql`AND thread_id = ${opts.threadId}` : sql``}
      ${opts.beforeId ? sql`AND coalesce(reply_to, id) < ${opts.beforeId}` : sql``}
    ORDER BY coalesce(reply_to, id) DESC, id DESC LIMIT ${HISTORY_MESSAGES + 1}`;
  return rows
    .map((r) => ({ id: String(r.id), role: r.role as 'user' | 'assistant', content: r.content as string }))
    .filter((m) => m.id !== opts.omitMessageId)
    .slice(0, HISTORY_MESSAGES)
    .reverse();
}

export interface PromptOptions {
  /** only the messages of this thread (default: all messages of the learner – the old single conversation) */
  threadId?: string;
  /** only messages before this one (the message being answered and anything queued after it are not history) */
  beforeId?: string;
  /** add the learner briefing (profile, directives, recent feedback) – the first run of a new thread */
  briefing?: boolean;
}

/**
 * The full context of a run without a resumed session. `omitMessageId`: the stored question this very request
 * repeats (a retry) – it follows as the request itself.
 */
export async function buildTeacherPrompt(sql: Sql, userId: string, day: string, request: string, lang?: Lang, omitMessageId?: string, opts: PromptOptions = {}): Promise<string> {
  const l = await store.userLang(sql, userId, lang);
  const past = await history(sql, userId, { threadId: opts.threadId, beforeId: opts.beforeId, omitMessageId });
  // what the learner last read from the teacher outside the chat – an answer to its question must make sense
  const [fb] = await sql`SELECT day, kind, title, question FROM teacher_feedback WHERE user_id = ${userId} AND source = 'teacher' ORDER BY created_at DESC LIMIT 1`;
  const weekday = formatDate('en', day, { weekday: 'long' });
  const lines = past.map((m) => `${m.role === 'user' ? 'Learner' : 'Teacher'}: ${m.content.length > 1500 ? m.content.slice(0, 1500) + ' …' : m.content}`);
  let briefing: unknown = null;
  if (opts.briefing) briefing = await teacherBriefing(sql, userId, day, { lang: l }).catch(() => null);
  return [
    '<context>',
    `Today is ${weekday}, ${day}.`,
    `The learner uses the app in ${l === 'de' ? 'German' : 'English'}: write to them in ${l === 'de' ? 'German' : 'English'} (see "Language" in your instructions).`,
    ...(fb ? [`Your last feedback on the start page (${fb.day}): "${fb.title}"${fb.question ? ` – with the question to the learner: "${fb.question}"` : ''}.`] : []),
    ...(briefing ? [`The learner right now (the same data as get_learner_profile; call tools only for details):\n${JSON.stringify(briefing)}`] : []),
    lines.length ? `Conversation so far (oldest message first):\n${lines.join('\n')}` : 'There is no conversation yet – this is the first contact.',
    '</context>',
    '',
    request,
  ].join('\n');
}

/** The short update for a resumed session: what happened since the teacher's last answer in this thread. */
export async function buildUpdatePrompt(sql: Sql, userId: string, day: string, request: string, since: Date | null): Promise<string> {
  const weekday = formatDate('en', day, { weekday: 'long' });
  const lines = [`Today is ${weekday}, ${day}.`];
  if (since) {
    const attempts = await sql`
      SELECT score_id, count(*)::int AS n, count(*) FILTER (WHERE clean)::int AS clean, max(tempo_pct)::int AS tempo
      FROM attempts WHERE user_id = ${userId} AND created_at > ${since} GROUP BY score_id ORDER BY max(created_at) DESC LIMIT 8`;
    const [drills] = await sql`SELECT count(*)::int AS n FROM drill_sessions WHERE user_id = ${userId} AND created_at > ${since}`;
    const [fb] = await sql`SELECT day, title, question FROM teacher_feedback WHERE user_id = ${userId} AND created_at > ${since} ORDER BY created_at DESC LIMIT 1`;
    const titles = new Map<string, string>();
    if (attempts.length) {
      const lang = await store.userLang(sql, userId);
      for (const c of await store.listCustomScores(sql, userId)) titles.set(c.id, c.title);
      for (const a of attempts) if (!titles.has(a.score_id as string) && CURRICULUM_SCORES.has(a.score_id as string)) titles.set(a.score_id as string, scoreTitle(a.score_id as string, lang));
    }
    const sinceText = since.toISOString().slice(0, 16).replace('T', ' ');
    if (!attempts.length && !(drills?.n > 0) && !fb) lines.push(`Since your last answer (${sinceText} UTC) nothing new was practised.`);
    else {
      lines.push(`Since your last answer (${sinceText} UTC):`);
      for (const a of attempts) lines.push(`- "${titles.get(a.score_id as string) ?? a.score_id}": ${a.n} attempt(s), ${a.clean} clean, up to ${a.tempo}% tempo`);
      if (drills?.n > 0) lines.push(`- ${drills.n} trainer session(s)`);
      if (fb) lines.push(`- new feedback on the start page (${fb.day}): "${fb.title}"${fb.question ? ` – question: "${fb.question}"` : ''}`);
      lines.push('Load details with the tools when the learner asks about them.');
    }
  }
  return ['<update>', ...lines, '</update>', '', request].join('\n');
}
