// Deterministic stand-in for the model (TEACHER_STUB=1): exercises the same tool loop as the real teacher –
// read the learner profile, write feedback, set a directive – without a token. Used by the end-to-end tests
// and for trying the adaptive flow locally. Like the real teacher it writes in the learner's language.

import { capitalize, quote } from '../../shared/format.js';
import { defineMessages, translator } from '../../shared/i18n/core.js';
import type { Sql } from '../db.js';
import * as store from '../store.js';
import { toolContext, type TeacherRunner } from './agent.js';
import { stubWidgets, learnerMessage } from './stub-widgets.js';
import { callTeacherTool } from './tools.js';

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
      const call = async (name: string, args: unknown) => {
        tools.push(name);
        input.onEvent?.({ type: 'tool', name });
        return callTeacherTool(name, args, ctx);
      };
      const briefing = (await call('get_learner_profile', {})) as Briefing;
      const spot = briefing.profile.problem_spots[0];
      const nature = spot ? t(NATURE_KEY[spot.nature as keyof typeof NATURE_KEY] ?? 'natureMixed') : '';
      const piece = spot ? quote(spot.piece, lang) : '';
      if (!input.jobId) {
        await stubWidgets(learnerMessage(input.prompt), call, lang, spot?.piece_id);
        const text = spot ? t('chatSpot', { spot: spot.spot, piece, errors: spot.errors, notes: spot.notes }) : t('chatNoSpot');
        input.onEvent?.({ type: 'delta', text });
        return { text, tools, turns: 2 };
      }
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
