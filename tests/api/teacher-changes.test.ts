// The teacher's widget tools and its change log with undo (migration 011), against PostgreSQL.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasDb, newUser, playPayload, setupApp, today, type TestEnv } from '../helpers';
import { UNITS } from '../../src/shared/curriculum';
import { addDays } from '../../src/shared/dates';
import type { ChatWidget } from '../../src/shared/teacherChat';
import * as store from '../../src/server/store';
import { callTeacherTool, TEACHER_TOOLS, type ToolContext } from '../../src/server/teacher/tools';

type User = ReturnType<typeof newUser>;

describe.skipIf(!hasDb)('teacher widgets and change log', () => {
  let env: TestEnv;
  const u = newUser('aenderungen');
  const other = newUser('fremd');
  let widgets: ChatWidget[];
  let ctx: ToolContext;

  const call = (user: User, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
    env.app.inject({ method, url: `/api${url}`, headers: user.headers, ...(payload !== undefined ? { payload: payload as never } : {}) });
  const undo = (id: string | null, user: User = u) => call(user, 'POST', `/teacher/changes/${id}/undo`);
  const lastChange = () => {
    const w = widgets.filter((x) => x.type === 'change').at(-1);
    if (!w || w.type !== 'change') throw new Error('no change card');
    return w;
  };
  const directive = async (id: number) => (await env.sql`SELECT status FROM teacher_directives WHERE id = ${id}`)[0]?.status;

  beforeAll(async () => {
    env = await setupApp();
    for (const user of [u, other]) {
      await store.ensureUser(env.sql, user.sub, 'x');
      await call(user, 'PUT', '/settings', { language: 'de' });
    }
    for (const id of UNITS.filter((x) => x.n <= 3).flatMap((x) => x.lessons.map((l) => l.id))) {
      await env.sql`INSERT INTO lesson_progress (user_id, lesson_id, completed_at, opened_at) VALUES (${u.sub}, ${id}, now(), now())`;
    }
    widgets = [];
    ctx = { sql: env.sql, userId: u.sub, today: today(), emitWidget: (w) => widgets.push(w) };
  });
  afterAll(async () => {
    await env?.close();
  });

  describe('widget tools', () => {
    it('are read-only and carry a label in both languages and a summary', () => {
      for (const name of ['show_keyboard', 'show_score_excerpt', 'suggest_practice']) {
        const t = TEACHER_TOOLS.find((x) => x.name === name)!;
        expect(t.readOnly).toBe(true);
        expect(t.label).toEqual({ de: expect.any(String), en: expect.any(String) });
        expect(t.summarize!({ shown: true, keys: ['c¹'], label: 'x', piece: 'p', bars_learner: 'Takt 1' }, 'de').length).toBeGreaterThan(3);
      }
    });

    it('show_keyboard draws the keys with finger numbers', async () => {
      widgets.length = 0;
      const r = (await callTeacherTool('show_keyboard', { notes: ["c'", 'D4', 64, 'f¹', 'G4'], fingers: [1, 2, 3, 4, 5], hand: 'right', caption: 'C-Lage' }, ctx)) as any;
      expect(r).toMatchObject({ shown: true, keys: ['c¹', 'd¹', 'e¹', 'f¹', 'g¹'] });
      expect(widgets).toEqual([{ type: 'keyboard', notes: [60, 62, 64, 65, 67], fingers: [1, 2, 3, 4, 5], hand: 'right', range: [60, 71], caption: 'C-Lage' }]);
      // fewer finger numbers than notes: the rest without a number
      await callTeacherTool('show_keyboard', { notes: [60, 64, 67], fingers: [1, 3] }, ctx);
      expect(widgets[1]).toMatchObject({ notes: [60, 64, 67], fingers: [1, 3, null] });
      await expect(callTeacherTool('show_keyboard', { notes: ['C4', 'X9'] }, ctx)).rejects.toThrow(/Not a note on the 88 keys: "X9"/);
      await expect(callTeacherTool('show_keyboard', { notes: [60], fingers: [1, 2] }, ctx)).rejects.toThrow(/2 finger numbers for 1 notes/);
      await expect(callTeacherTool('show_keyboard', { notes: [] }, ctx)).rejects.toThrow(/Invalid arguments/);
    });

    it('without a chat (background job) nothing is shown and the model is told so', async () => {
      const job: ToolContext = { sql: env.sql, userId: u.sub, today: today(), jobId: '1' };
      const r = (await callTeacherTool('show_keyboard', { notes: [60] }, job)) as any;
      expect(r).toMatchObject({ shown: false, hint: expect.stringMatching(/only appear in the chat/) });
    });

    it('show_score_excerpt validates the piece and the printed bars', async () => {
      widgets.length = 0;
      const r = (await callTeacherTool('show_score_excerpt', { score_id: 'u4-haenschen', from_bar: 7, to_bar: 8, hand: 'left' }, ctx)) as any;
      expect(r).toMatchObject({ shown: true, piece: 'Hänschen klein (1. Teil)', bars: 'bars 7–8', bars_learner: 'Takt 7–8' });
      expect(r.beats_hint).toMatch(/counted from 1/);
      const black = (await callTeacherTool('show_score_excerpt', { score_id: 'u1-schwarze-tasten', from_bar: 2, to_bar: 2 }, ctx)) as any;
      expect(black.notes).toEqual([
        { bar: 2, hand: 'left', note: 'dis', beat: 1, length_in_beats: 2 },
        { bar: 2, hand: 'left', note: 'cis', beat: 3, length_in_beats: 2 },
      ]);
      widgets.pop();
      expect(widgets).toEqual([{ type: 'score_excerpt', scoreId: 'u4-haenschen', fromBar: 7, toBar: 8, hand: 'left' }]);
      await expect(callTeacherTool('show_score_excerpt', { score_id: 'erfunden', from_bar: 1 }, ctx)).rejects.toThrow(/Unknown piece "erfunden"/);
      await expect(callTeacherTool('show_score_excerpt', { score_id: 'u4-haenschen', from_bar: 7, to_bar: 12 }, ctx)).rejects.toThrow(/has the bars 1 to 8/);
      await expect(callTeacherTool('show_score_excerpt', { score_id: 'u4-haenschen', from_bar: 5, to_bar: 4 }, ctx)).rejects.toThrow(/Invalid bars 5–4/);
      const long = (await callTeacherTool('assign_exercise', { title: 'Lange Tonleiter', source: 'R: ' + Array.from({ length: 10 }, () => "c'1").join(' | ') + ' |' }, ctx)) as any;
      await expect(callTeacherTool('show_score_excerpt', { score_id: long.id, from_bar: 1, to_bar: 9 }, ctx)).rejects.toThrow(/At most 8 bars/);
      await expect(callTeacherTool('show_score_excerpt', { score_id: long.id, from_bar: 1, hand: 'left' }, ctx)).rejects.toThrow(/no notes for the left hand/);
      expect(await callTeacherTool('show_score_excerpt', { score_id: long.id, from_bar: 10 }, ctx)).toMatchObject({ shown: true });
    });

    it('suggest_practice puts a button with presets, or opens a lesson or a trainer', async () => {
      widgets.length = 0;
      const r = (await callTeacherTool('suggest_practice', { target: 'piece', id: 'u4-haenschen', from_bar: 7, to_bar: 8, hand: 'left', tempo_percent: 60, mode: 'play' }, ctx)) as any;
      expect(r).toMatchObject({ shown: true, label: 'Takt 7–8 links üben' });
      expect(widgets[0]).toEqual({ type: 'practice', target: { kind: 'piece', scoreId: 'u4-haenschen' }, hand: 'left', fromBar: 7, toBar: 8, tempoPercent: 60, mode: 'play', label: 'Takt 7–8 links üben' });
      await callTeacherTool('suggest_practice', { target: 'piece', id: 'u4-haenschen', label: 'Einmal ganz' }, ctx);
      expect(widgets[1]).toEqual({ type: 'practice', target: { kind: 'piece', scoreId: 'u4-haenschen' }, label: 'Einmal ganz' });
      await callTeacherTool('suggest_practice', { target: 'lesson', id: 'u3-c-lage-links' }, ctx);
      expect(widgets[2]).toMatchObject({ type: 'practice', target: { kind: 'lesson', lessonId: 'u3-c-lage-links' }, label: expect.stringMatching(/C-Lage/) });
      await callTeacherTool('suggest_practice', { target: 'trainer', id: 'noten' }, ctx);
      await callTeacherTool('suggest_practice', { target: 'trainer', id: 'reading' }, ctx);
      expect(widgets[3]).toMatchObject({ type: 'practice', target: { kind: 'trainer', trainer: 'reading' }, label: expect.any(String) });
      expect(widgets[4]).toEqual(widgets[3]);
      // a learner without lessons has no trainer yet
      const fresh: ToolContext = { sql: env.sql, userId: other.sub, today: today(), emitWidget: () => {} };
      await expect(callTeacherTool('suggest_practice', { target: 'trainer', id: 'gehoer' }, fresh)).rejects.toThrow(/still locked/);
      await expect(callTeacherTool('suggest_practice', { target: 'trainer', id: 'klavier' }, ctx)).rejects.toThrow(/Unknown trainer/);
      await expect(callTeacherTool('suggest_practice', { target: 'lesson', id: 'u3-c-lage-links', hand: 'left' }, ctx)).rejects.toThrow(/only apply to a piece/);
      await expect(callTeacherTool('suggest_practice', { target: 'lesson', id: 'erfunden' }, ctx)).rejects.toThrow(/Unknown lesson/);
      await expect(callTeacherTool('suggest_practice', { target: 'piece', id: 'u4-haenschen', from_bar: 2, to_bar: 20 }, ctx)).rejects.toThrow(/has the bars 1 to 8/);
      await expect(callTeacherTool('suggest_practice', { target: 'piece', id: 'u4-haenschen', tempo_percent: 20 }, ctx)).rejects.toThrow(/Invalid arguments/);
      expect(widgets).toHaveLength(5);
    });
  });

  describe('change log and undo', () => {
    it('set_focus: a change card; undo lifts the directive; undo is idempotent and owner-only', async () => {
      widgets.length = 0;
      const r = (await callTeacherTool('set_focus', { score_id: 'u4-haenschen', from_measure: 7, to_measure: 8, hand: 'left', reason: 'Takt 7–8 links: 5 von 12 Tönen daneben.' }, ctx)) as any;
      const card = lastChange();
      expect(card.summary).toMatch(/^Fokus bis .+: „Hänschen klein \(1\. Teil\)“, Takt 7–8, linke Hand$/);
      expect(card.changeId).toMatch(/^\d+$/);
      expect((await call(u, 'GET', `/teacher/changes/${card.changeId}`)).json().change).toMatchObject({ id: card.changeId, tool: 'set_focus', kind: 'directive', undoable: true, undone: false });
      expect((await call(other, 'GET', `/teacher/changes/${card.changeId}`)).statusCode).toBe(404);
      expect((await undo(card.changeId, other)).statusCode).toBe(404);
      expect(await directive(r.id)).toBe('active');

      const res = await undo(card.changeId);
      expect(res.statusCode).toBe(200);
      expect(res.json().change).toMatchObject({ undone: true, undoneAt: expect.any(String) });
      expect(await directive(r.id)).toBe('revoked');
      const again = await undo(card.changeId);
      expect(again.statusCode).toBe(200);
      expect(again.json().change.undoneAt).toBe(res.json().change.undoneAt);
      expect((await call(u, 'GET', '/directives')).json().directives.filter((d: any) => d.source === 'teacher')).toEqual([]);
      expect((await undo('999999999')).statusCode).toBe(404);
      expect((await undo('abc')).statusCode).toBe(404);
    });

    it('set_learn_mode: one per piece, with a change card and undo', async () => {
      const a = (await callTeacherTool('set_learn_mode', { score_id: 'u4-haenschen', reason: 'Erst die Töne ohne Metronom sichern.' }, ctx)) as any;
      expect(lastChange().summary).toMatch(/^Nur Lernmodus für „Hänschen klein \(1\. Teil\)“ bis /);
      const card = lastChange();
      const b = (await callTeacherTool('set_learn_mode', { score_id: 'u2-lamm', reason: 'Auch hier zuerst ohne Metronom.' }, ctx)) as any;
      expect(await directive(a.id)).toBe('active');
      expect((await undo(card.changeId)).statusCode).toBe(200);
      expect(await directive(a.id)).toBe('revoked');
      expect(await directive(b.id)).toBe('active');
      await callTeacherTool('revoke_directive', { id: b.id }, ctx);
      expect(lastChange().summary).toMatch(/^Vorgabe aufgehoben: nur Lernmodus \(/);
    });

    it('undoing a directive brings back the one it replaced', async () => {
      const a = (await callTeacherTool('set_tempo_target', { score_id: 'u4-haenschen', tempo_pct: 70, reason: 'Zwei Tage kaum saubere Läufe bei 80 %.' }, ctx)) as any;
      const b = (await callTeacherTool('set_tempo_target', { score_id: 'u4-haenschen', tempo_pct: 60, reason: 'Noch eine Stufe zurück, 60 % sind sicher.' }, ctx)) as any;
      expect(lastChange().summary).toMatch(/^Übetempo für „Hänschen klein \(1\. Teil\)“ bis .+: 60 %$/);
      expect(await directive(a.id)).toBe('replaced');
      expect((await undo(lastChange().changeId)).statusCode).toBe(200);
      expect(await directive(b.id)).toBe('revoked');
      expect(await directive(a.id)).toBe('active');
      await env.sql`UPDATE teacher_directives SET status = 'revoked' WHERE id = ${a.id}`;
    });

    it('refuses with a friendly message once the directive was lifted by the learner', async () => {
      const r = (await callTeacherTool('set_pace', { pace: 'slower', reason: 'Drei Stücke sind noch unsicher.' }, ctx)) as any;
      const id = lastChange().changeId;
      expect((await call(u, 'DELETE', `/directives/${r.id}`)).statusCode).toBe(204);
      const res = await undo(id);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: 'moved_on', message: expect.stringMatching(/gilt schon nicht mehr/) });
      await call(u, 'PUT', '/settings', { language: 'en' });
      expect((await undo(id)).json().message).toMatch(/no longer applies/);
      await call(u, 'PUT', '/settings', { language: 'de' });
      expect((await call(u, 'GET', `/teacher/changes/${id}`)).json().change.undone).toBe(false);
    });

    it('revoke_directive: undo makes the directive active again – not when a newer one of the same kind is in place', async () => {
      const d = (await callTeacherTool('pause_new', { reason: 'Nach der langen Pause erst festigen.' }, ctx)) as any;
      await callTeacherTool('revoke_directive', { id: d.id }, ctx);
      expect(lastChange().summary).toBe('Vorgabe aufgehoben: Pause für neuen Stoff');
      const revokeId = lastChange().changeId;
      expect((await undo(revokeId)).statusCode).toBe(200);
      expect(await directive(d.id)).toBe('active');

      await callTeacherTool('revoke_directive', { id: d.id }, ctx);
      const second = lastChange().changeId;
      await callTeacherTool('pause_new', { reason: 'Doch noch ein paar Tage festigen.' }, ctx);
      const res = await undo(second);
      expect(res.statusCode).toBe(409);
      expect(res.json().message).toMatch(/kann nicht zurückkommen/);
      expect(await directive(d.id)).toBe('revoked');
    });

    it('set_daily_plan: undo restores the plan before; refused once a block was ticked off', async () => {
      const auto = (await call(u, 'GET', '/plan')).json();
      expect(auto.source).toBe('auto');
      const items = [{ kind: 'piece', ref_type: 'score', ref_id: 'u4-haenschen', minutes: 10, instruction: 'Takt 7–8 links in der Schleife.' }];
      await callTeacherTool('set_daily_plan', { day: 'today', message: 'Heute nur die eine Stelle.', items }, ctx);
      expect(lastChange().summary).toBe('Tagesplan für heute gesetzt: Hänschen klein (1. Teil)');
      expect((await call(u, 'GET', '/plan')).json().source).toBe('teacher');
      expect((await undo(lastChange().changeId)).statusCode).toBe(200);
      const back = (await call(u, 'GET', '/plan')).json();
      expect({ source: back.source, message: back.message, items: back.items }).toEqual({ source: auto.source, message: auto.message, items: auto.items });

      await callTeacherTool('set_daily_plan', { day: 'today', message: 'Heute nur die eine Stelle.', items }, ctx);
      const id = lastChange().changeId;
      const plan = (await call(u, 'GET', '/plan')).json();
      expect((await call(u, 'PUT', `/plan/items/${plan.items[0].id}`, { done: true })).statusCode).toBe(200);
      const res = await undo(id);
      expect(res.statusCode).toBe(409);
      expect(res.json().message).toMatch(/Tagesplan hat sich seitdem geändert/);
      expect((await call(u, 'GET', '/plan')).json().items[0].done).toBe(true);
    });

    it('set_daily_plan for a day without a plan: undo removes the teacher’s plan again', async () => {
      const tomorrow = addDays(today(), 1);
      await callTeacherTool('set_daily_plan', { day: 'tomorrow', message: 'Morgen locker.', items: [{ kind: 'piece', ref_type: 'score', ref_id: 'u4-haenschen', minutes: 10, instruction: 'Einmal ganz, langsam.' }] }, ctx);
      expect(lastChange().summary).toBe('Tagesplan für morgen gesetzt: Hänschen klein (1. Teil)');
      expect(await store.getPlan(env.sql, u.sub, tomorrow)).not.toBeNull();
      expect((await undo(lastChange().changeId)).statusCode).toBe(200);
      expect(await store.getPlan(env.sql, u.sub, tomorrow)).toBeNull();
    });

    it('assign_exercise: undo removes the exercise – not once it was played', async () => {
      const a = (await callTeacherTool('assign_exercise', { title: 'Fünf Töne aufwärts', source: "R: c'4-1 d' e' f' | g'1 |" }, ctx)) as any;
      expect(lastChange().summary).toBe('Neue Übung unter Stücke: „Fünf Töne aufwärts“');
      expect((await undo(lastChange().changeId)).statusCode).toBe(200);
      expect(await store.resolveScore(env.sql, u.sub, a.id)).toBeNull();

      const b = (await callTeacherTool('assign_exercise', { title: 'Fünf Töne abwärts', source: "R: g'4-5 f' e' d' | c'1 |" }, ctx)) as any;
      const id = lastChange().changeId;
      const score = (await store.resolveScore(env.sql, u.sub, b.id))!;
      expect((await call(u, 'POST', '/attempts', playPayload(score))).statusCode).toBe(200);
      const res = await undo(id);
      expect(res.statusCode).toBe(409);
      expect(res.json().message).toMatch(/Die Übung bleibt/);
      expect(await store.resolveScore(env.sql, u.sub, b.id)).not.toBeNull();
    });

    it('notes: undo of an update restores the text; undo of an add removes it unless it changed since', async () => {
      const n = (await callTeacherTool('add_teacher_note', { topic: 'Timing links', content: 'Linke Hand eilt in Takt 3.' }, ctx)) as any;
      const added = lastChange().changeId;
      expect(lastChange().summary).toBe('Gemerkt: Timing links');
      await callTeacherTool('update_teacher_note', { id: n.id, content: 'Linke Hand eilt in Takt 3 und 7.', topic: 'Timing linke Hand' }, ctx);
      expect(lastChange().summary).toBe('Notiz aktualisiert: Timing linke Hand');
      // the add cannot be undone while the update stands
      expect((await undo(added)).statusCode).toBe(409);
      expect((await undo(lastChange().changeId)).statusCode).toBe(200);
      const [note] = await env.sql`SELECT topic, content FROM teacher_notes WHERE id = ${n.id}`;
      expect(note).toEqual({ topic: 'Timing links', content: 'Linke Hand eilt in Takt 3.' });
      expect((await undo(added)).statusCode).toBe(200);
      expect(await env.sql`SELECT 1 FROM teacher_notes WHERE id = ${n.id}`).toHaveLength(0);
    });

    it('award_milestone is recorded but cannot be undone; an already reached milestone records nothing', async () => {
      widgets.length = 0;
      await callTeacherTool('award_milestone', { id: 'lockere-hand', reason: 'Spielt nach eigener Auskunft locker.' }, ctx);
      expect(widgets).toEqual([{ type: 'change', summary: expect.stringMatching(/^Meilenstein verliehen: /), changeId: null }]);
      const [row] = await env.sql`SELECT id FROM teacher_changes WHERE user_id = ${u.sub} AND tool = 'award_milestone'`;
      const res = await undo(String(row.id));
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: 'not_undoable', message: 'Diese Änderung lässt sich nicht rückgängig machen.' });
      await callTeacherTool('award_milestone', { id: 'lockere-hand' }, ctx);
      expect(widgets).toHaveLength(1);
    });

    it('background jobs record their changes too (no card), in the learner’s language', async () => {
      await call(u, 'PUT', '/settings', { language: 'en' });
      const job: ToolContext = { sql: env.sql, userId: u.sub, today: today(), jobId: '42' };
      await callTeacherTool('prescribe_drill', { drill: 'noten', reason: 'Reading the bass clef needs more volume.' }, job);
      const [row] = await env.sql`SELECT summary, job_id, undoable FROM teacher_changes WHERE user_id = ${u.sub} ORDER BY id DESC LIMIT 1`;
      expect(row).toEqual({ summary: expect.stringMatching(/^Trainer fixed in the plan until .+: /), job_id: '42', undoable: true });
      await call(u, 'PUT', '/settings', { language: 'de' });
    });
  });
});
