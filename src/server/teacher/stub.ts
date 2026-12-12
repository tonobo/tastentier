// Deterministic stand-in for the model (TEACHER_STUB=1): exercises the same tool loop as the real teacher –
// read the learner profile, write feedback, set a directive – without a token. Used by the end-to-end tests
// and for trying the adaptive flow locally. Like the real teacher it writes in the learner's language.
//
// In the chat it drives the whole harness: summarised thinking, two tool cards, a keyboard widget (through
// ctx.emitWidget, like a show_* tool would), a practice button for the main problem spot, streamed text, and
// continuity – it keeps its "session" in the thread's SessionStore and quotes the previous message from there.
// It names the images of the message ("Ich sehe 1 Bild (noten.png)."), the page the learner wrote from ("Du bist
// gerade bei „Alle C finden“.") and the model it was asked to be.
// A message with "langsam" / "slowly" makes it slow (several seconds), so stop and queueing can be tested. A message
// with "Video" shows a WebSearch tool card and a video card (show_video), like the real teacher with web search.
// Images go into its session like the CLI writes them (base64 blocks): the store keeps placeholders instead.

import { randomUUID } from 'node:crypto';
import { capitalize, quote } from '../../shared/format.js';
import { defineMessages, translator, type Lang } from '../../shared/i18n/core.js';
import type { Sql } from '../db.js';
import * as store from '../store.js';
import { toolContext, toolDescriber, type TeacherRunInput, type TeacherRunResult, type TeacherRunner } from './agent.js';
import { BlockWriter } from './blocks.js';
import { asksForVideo, STUB_SEARCH, stubWidgets } from './stub-widgets.js';
import { callTeacherTool, type ToolContext } from './tools.js';

interface Briefing {
  profile: {
    skills: { skill: string; value_percent: number; trend_points: number | null; evidence: string }[];
    practice_behaviour: { practice_days_28_days: number };
    problem_spots: { piece: string; piece_id: string; spot: string; bars: [number, number]; hand: 'left' | 'right' | 'both'; errors: number; notes: number; nature: string }[];
  };
}

const msg = defineMessages({
  de: {
    chatSpot: 'Am meisten zu holen ist gerade bei {spot} in {piece}: {errors} von {notes} Tönen daneben.',
    chatNoSpot: 'Bisher sehe ich keine Stelle, die dir wiederholt Mühe macht.',
    weekTitle: 'Dein Wochenbrief',
    weekDays: 'Du hast in den letzten vier Wochen an {days} Tagen geübt.',
    weekBetter: '**Besser geworden:**',
    weekTrend: '- {skill}: +{points} Punkte auf {value} %. {evidence}',
    weekLittle: 'Messbar verändert hat sich noch wenig – das ist am Anfang normal.',
    weekStuck: '**Wo es hakt:** {spot} in {piece} – {errors} von {notes} Tönen daneben ({nature}). Diese Woche beginnt jede Session mit dieser Stelle.',
    weekOn: '**Diese Woche:** weiter im Lernpfad, ein Stück nach dem anderen.',
    weekQuestion: 'Wie fühlen sich Schultern und Handgelenke nach dem Üben an – locker oder angespannt?',
    done: 'Erledigt.',
    handLeft: ', linke Hand', handRight: ', rechte Hand',
    spotTitle: '{spot} in {piece} braucht eine Schleife',
    spotBody: 'Ich habe mir deine Session angesehen. Die wichtigste Baustelle ist {spot} in {piece}{hand}: {errors} von {notes} Tönen gingen daneben ({nature}). Beim nächsten Mal zuerst nur diese Stelle, langsam, bis sie dreimal in Folge sauber ist.',
    spotTip: '{spot}{hand}: zuerst allein in der Schleife, langsam und laut mitzählen.',
    spotQuestion: 'Wie fühlt sich die Hand an dieser Stelle an – locker oder fest?',
    focusReason: '{spot}: {errors} von {notes} Tönen daneben – diese Stelle zuerst allein.',
    cleanTitle: 'Saubere Session',
    cleanBody: 'Ich habe mir deine Session angesehen und keine Stelle gefunden, die wiederholt danebenging. Bleib bei diesem Tempo, bis drei Durchläufe in Folge sauber sind.',
    natureWrong: 'falsche Tasten', natureMissed: 'ausgelassene Töne', natureEarly: 'zu früh', natureLate: 'zu spät', natureMixed: 'gemischt',
    thinking1: 'Zuerst schaue ich mir das Lernprofil und die letzten Versuche an',
    thinking2: ', dann zeige ich die C-Lage auf der Tastatur.',
    continuity: 'Du hattest mich vorhin gefragt: {previous}',
    keyboardCaption: 'C-Lage, rechte Hand: Daumen auf c¹',
    practiceLabel: 'Jetzt üben: {spot}',
    imagesOne: 'Ich sehe 1 Bild ({names}).',
    pageTitle: 'Du bist gerade bei „{title}“.',
    imagesMany: 'Ich sehe {n} Bilder ({names}).',
    modelEcho: '(Modell: {model})',
  },
  en: {
    chatSpot: 'The most to gain right now is {spot} in {piece}: {errors} of {notes} notes went wrong.',
    chatNoSpot: 'So far I do not see a spot that keeps giving you trouble.',
    weekTitle: 'Your weekly letter',
    weekDays: 'You practised on {days} days in the last four weeks.',
    weekBetter: '**Improved:**',
    weekTrend: '- {skill}: +{points} points to {value}%. {evidence}',
    weekLittle: 'Little has changed measurably yet – that is normal at the start.',
    weekStuck: '**Where it sticks:** {spot} in {piece} – {errors} of {notes} notes went wrong ({nature}). This week every session starts with this spot.',
    weekOn: '**This week:** carry on along the learning path, one piece after the other.',
    weekQuestion: 'How do your shoulders and wrists feel after practising – relaxed or tense?',
    done: 'Done.',
    handLeft: ', left hand', handRight: ', right hand',
    spotTitle: '{spot} in {piece} needs a loop',
    spotBody: 'I have looked at your session. The main thing to work on is {spot} in {piece}{hand}: {errors} of {notes} notes went wrong ({nature}). Next time, start with just this spot, slowly, until it is clean three times in a row.',
    spotTip: '{spot}{hand}: first on its own in a loop, slowly and counting out loud.',
    spotQuestion: 'How does your hand feel at this spot – relaxed or tight?',
    focusReason: '{spot}: {errors} of {notes} notes went wrong – this spot first on its own.',
    cleanTitle: 'A clean session',
    cleanBody: 'I have looked at your session and found no spot that went wrong repeatedly. Stay at this tempo until three runs in a row are clean.',
    natureWrong: 'wrong keys', natureMissed: 'left-out notes', natureEarly: 'too early', natureLate: 'too late', natureMixed: 'mixed',
    thinking1: 'First I look at the learner profile and the latest attempts',
    thinking2: ', then I show the C position on the keyboard.',
    continuity: 'Earlier you asked me: {previous}',
    keyboardCaption: 'C position, right hand: thumb on middle C',
    practiceLabel: 'Practise now: {spot}',
    imagesOne: 'I see 1 image ({names}).',
    pageTitle: 'You are at “{title}” right now.',
    imagesMany: 'I see {n} images ({names}).',
    modelEcho: '(Model: {model})',
  },
});

/** The tool reports the nature of a spot in English; the learner reads it in their language. */
const NATURE_KEY = { 'wrong keys': 'natureWrong', 'left-out notes': 'natureMissed', 'too early': 'natureEarly', 'too late': 'natureLate', mixed: 'natureMixed' } as const;

export function createStubRunner(sql: Sql): TeacherRunner {
  return {
    mode: 'lokal',
    model: 'stub',
    async run(input) {
      const lang = await store.userLang(sql, input.userId, input.lang);
      const t = translator(msg, lang);
      const ctx = toolContext(sql, { ...input, lang });
      const tools: string[] = [];
      if (!input.jobId) return chat(input, lang, ctx);
      const call = async (name: string, args: unknown) => {
        tools.push(name);
        input.onEvent?.({ type: 'tool', name });
        return callTeacherTool(name, args, ctx);
      };
      const briefing = (await call('get_learner_profile', {})) as Briefing;
      const spot = briefing.profile.problem_spots[0];
      const nature = spot ? t(NATURE_KEY[spot.nature as keyof typeof NATURE_KEY] ?? 'natureMixed') : '';
      const piece = spot ? quote(spot.piece, lang) : '';
      if (input.feedbackKind === 'week') {
        const moved = briefing.profile.skills.filter((k) => k.trend_points !== null && Math.abs(k.trend_points) >= 3).sort((a, b) => b.trend_points! - a.trend_points!);
        const up = moved.filter((k) => k.trend_points! > 0).slice(0, 2);
        await call('give_feedback', {
          title: t('weekTitle'),
          body: [
            t('weekDays', { days: briefing.profile.practice_behaviour.practice_days_28_days }),
            up.length ? `${t('weekBetter')}\n${up.map((k) => t('weekTrend', { skill: k.skill, points: k.trend_points!, value: k.value_percent, evidence: k.evidence })).join('\n')}` : t('weekLittle'),
            spot ? t('weekStuck', { spot: capitalize(spot.spot), piece, errors: spot.errors, notes: spot.notes, nature }) : t('weekOn'),
          ].join('\n\n'),
          question: t('weekQuestion'),
        });
        return { text: t('done'), tools, turns: 3 };
      }
      if (spot) {
        const hand = spot.hand === 'both' ? '' : t(spot.hand === 'left' ? 'handLeft' : 'handRight');
        const where = { ...(spot.hand !== 'both' ? { hand: spot.hand } : {}) };
        await call('give_feedback', {
          title: t('spotTitle', { spot: capitalize(spot.spot), piece }),
          body: t('spotBody', { spot: spot.spot, piece, hand, errors: spot.errors, notes: spot.notes, nature }),
          tips: [{ text: t('spotTip', { spot: capitalize(spot.spot), hand }), score_id: spot.piece_id, from_measure: spot.bars[0], to_measure: spot.bars[1], ...where }],
          question: t('spotQuestion'),
        });
        await call('set_focus', {
          score_id: spot.piece_id, from_measure: spot.bars[0], to_measure: spot.bars[1], ...where,
          reason: t('focusReason', { spot: capitalize(spot.spot), errors: spot.errors, notes: spot.notes }),
        });
      } else {
        await call('give_feedback', { title: t('cleanTitle'), body: t('cleanBody') });
      }
      return { text: t('done'), tools, turns: 3 };
    },
  };
}

const SESSION_KEY = (sessionId: string) => ({ projectKey: 'tastentier-stub', sessionId });

/** The stub's chat answer, written block by block like the real teacher's stream. */
async function chat(input: TeacherRunInput, lang: Lang, ctx: ToolContext): Promise<TeacherRunResult> {
  const t = translator(msg, lang);
  const out = input.blocks ?? new BlockWriter();
  if (input.blocks) ctx.emitWidget = (w) => out.widget(w);
  const describe = toolDescriber(lang);
  const request = input.request ?? input.prompt;
  const slow = /langsam|slowly/i.test(request);
  const wait = (ms: number) =>
    new Promise<void>((resolve, reject) => {
      if (input.signal?.aborted) return reject(new Error('aborted'));
      const timer = setTimeout(resolve, ms);
      input.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new Error('aborted'));
      }, { once: true });
    });
  const tools: string[] = [];
  const card = async (name: string, args: Record<string, unknown>) => {
    tools.push(name);
    const i = out.tool(`stub-${randomUUID()}`, name, describe.label(name), args);
    await wait(slow ? 400 : 5);
    try {
      const result = await callTeacherTool(name, args, ctx);
      out.endTool(i, 'ok', describe.summary(name, JSON.parse(JSON.stringify(result))));
      return result;
    } catch (err) {
      out.endTool(i, 'error', describe.failed(name));
      throw err;
    }
  };

  // the "session": what the learner asked before in this thread, from the SessionStore
  const session = input.session;
  let previous: string | null = null;
  if (session?.resume) {
    const entries = (await session.store.load(SESSION_KEY(session.sessionId))) ?? [];
    const lastUser = entries.filter((e) => e.type === 'user').at(-1) as { message?: { content?: unknown } } | undefined;
    const content = lastUser?.message?.content;
    previous = typeof content === 'string' ? content
      : Array.isArray(content) ? (content as { type?: string; text?: string }[]).filter((c) => c.type === 'text' && !/^\[image: /.test(c.text ?? '')).map((c) => c.text).join(' ') || null
      : null;
  }
  const sent = input.images?.length
    ? [...input.images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data.toString('base64') } })), { type: 'text', text: request }]
    : request;
  if (session) await session.store.append(SESSION_KEY(session.sessionId), [{ type: 'user', uuid: randomUUID(), timestamp: new Date().toISOString(), message: { role: 'user', content: sent } }]);

  const thinking = out.start({ type: 'thinking', text: t('thinking1') });
  await wait(slow ? 300 : 5);
  out.appendThinking(thinking, t('thinking2'));

  const briefing = (await card('get_learner_profile', {})) as Briefing;
  await card('get_recent_attempts', { days: 7 });
  const spot = briefing.profile.problem_spots[0];
  // "C-Lage" / "Takt 7–8 links": the widget tools themselves, through tool cards like the real teacher
  const shownBefore = tools.length;
  if (asksForVideo(request)) {
    const query = STUB_SEARCH.query[lang];
    tools.push('WebSearch');
    const i = out.tool(`stub-${randomUUID()}`, 'WebSearch', describe.label('WebSearch', { query }), { query });
    await wait(slow ? 400 : 5);
    out.endTool(i, 'ok', describe.summary('WebSearch', STUB_SEARCH.result, { query }));
  }
  await stubWidgets(request, (name, args) => card(name, args as Record<string, unknown>), lang, spot?.piece_id);
  // the built-in diagram stands in for show_keyboard only when the widget tools did not answer the question themselves
  if (tools.length === shownBefore) out.widget({ type: 'keyboard', notes: [60, 62, 64, 65, 67], fingers: [1, 2, 3, 4, 5], hand: 'right', caption: t('keyboardCaption') });
  if (spot) {
    out.widget({
      type: 'practice', target: { kind: 'piece', scoreId: spot.piece_id }, ...(spot.hand !== 'both' ? { hand: spot.hand } : {}),
      fromBar: spot.bars[0], toBar: spot.bars[1], tempoPercent: 60, mode: 'play', label: t('practiceLabel', { spot: capitalize(spot.spot) }),
    });
  }

  const images = input.images ?? [];
  const sentences = [
    // the page the learner wrote from (the floating chat sends it): the stub names it, so tests can see it arrived
    ...(typeof input.pageContext?.data.title === 'string' ? [t('pageTitle', { title: input.pageContext.data.title })] : []),
    ...(images.length ? [t(images.length === 1 ? 'imagesOne' : 'imagesMany', { n: images.length, names: images.map((i) => i.name).join(', ') })] : []),
    ...(previous ? [t('continuity', { previous: quote(previous, lang) })] : []),
    spot ? t('chatSpot', { spot: spot.spot, piece: quote(spot.piece, lang), errors: spot.errors, notes: spot.notes }) : t('chatNoSpot'),
    // which model answered (the model selector of the thread): the stub says it, so tests can see it
    t('modelEcho', { model: input.model ?? 'stub' }),
  ];
  const text = sentences.join(' ');
  const words = text.split(/(?<= )/);
  let index = -1;
  for (const w of words) {
    await wait(slow ? 350 : 3);
    if (index < 0) index = out.text(w);
    else out.appendText(index, w);
  }
  if (session) await session.store.append(SESSION_KEY(session.sessionId), [{ type: 'assistant', uuid: randomUUID(), timestamp: new Date().toISOString(), message: { role: 'assistant', content: out.plainText() } }]);
  return { text: out.plainText(), tools, turns: 2, ...(session ? { sessionId: session.sessionId } : {}) };
}
