// Language handling of the server and of the shared text producers: which language a request gets, that every
// producer writes German by default (old call sites) and English on request.

import { describe, expect, it } from 'vitest';
import { HttpError, httpError } from '../../src/server/errors';
import { acceptedLang, cliLang, requestLang, serverMsg, serverText } from '../../src/server/messages';
import { evaluationPrompt, sessionReviewPrompt, teacherSystemPrompt, weekLetterPrompt, weeklyPrompt } from '../../src/server/teacher/prompt';
import { languageSummary } from '../../src/server/teacher/toolkit';
import { cliUsage } from '../../src/server/userCli';
import { deNumber, deSeconds, percentText, quote } from '../../src/shared/format';
import { drillTitle, gateText, nextLockedStage } from '../../src/shared/gating';
import { DEFAULT_LANG } from '../../src/shared/i18n/core';
import { playErrorClassLabel, skillGroupLabel, skillLabel } from '../../src/shared/learner';
import { getMilestone, mascotStage, MILESTONES, milestones } from '../../src/shared/milestones';
import { generatePlan, PLAN_KIND_LABEL, planKindLabel, type PlanInput } from '../../src/shared/plan';
import { measureWord } from '../../src/shared/repeats';
import { SIGHTREAD_STAGES, sightreadStageTitle } from '../../src/shared/sightread';
import { errorClassLabel, READING_STAGES, readingStageText } from '../../src/shared/srs';

const GERMAN = /[äöüßÄÖÜ„]/;

describe('language of a request', () => {
  it('prefers the setting, then Accept-Language, then the default', () => {
    expect(requestLang('de', 'en-US,en;q=0.9')).toBe('de');
    expect(requestLang('en', 'de-DE')).toBe('en');
    expect(requestLang(null, 'de-DE,de;q=0.9,en;q=0.5')).toBe('de');
    expect(requestLang(null, ['fr', 'de'])).toBe('de');
    expect(requestLang(null, undefined)).toBe(DEFAULT_LANG);
    expect(requestLang(undefined, '')).toBe(DEFAULT_LANG);
    expect(DEFAULT_LANG).toBe('en');
  });
  it('reads Accept-Language with q-values and skips languages it does not speak', () => {
    expect(acceptedLang('de')).toBe('de');
    expect(acceptedLang('de-AT')).toBe('de');
    expect(acceptedLang('en-GB,de;q=0.8')).toBe('en');
    expect(acceptedLang('de;q=0.5, en')).toBe('en');
    expect(acceptedLang('fr,en;q=0.8,de;q=0.9')).toBe('de');
    expect(acceptedLang('en;q=0,de;q=0.1')).toBe('de');
    expect(acceptedLang('fr-FR,es;q=0.8')).toBe(DEFAULT_LANG);
    expect(acceptedLang('*')).toBe(DEFAULT_LANG);
    expect(acceptedLang(';;,,')).toBe(DEFAULT_LANG);
  });
  it('the command line follows TASTENTIER_LANG, then the locale of the shell', () => {
    expect(cliLang({ LANG: 'de_DE.UTF-8' })).toBe('de');
    expect(cliLang({ LANG: 'C' })).toBe(DEFAULT_LANG);
    expect(cliLang({ TASTENTIER_LANG: 'de', LANG: 'en_US.UTF-8' })).toBe('de');
    expect(cliLang({ LC_ALL: 'en_US.UTF-8', LANG: 'de_DE.UTF-8' })).toBe('en');
    expect(cliLang({})).toBe(DEFAULT_LANG);
    expect(cliUsage('de')).toMatch(/Benutzerverwaltung/);
    expect(cliUsage('en')).toMatch(/user management/);
    expect(cliUsage('en')).not.toMatch(GERMAN);
  });
});

describe('server messages', () => {
  it('has every text in both languages, the English ones without German leftovers', () => {
    const keys = Object.keys(serverMsg.de) as (keyof typeof serverMsg.de)[];
    expect(Object.keys(serverMsg.en).sort()).toEqual([...keys].sort());
    const params = { min: 8, max: 200, minutes: 3, id: 'x', name: 'alex', admin: '', password: 'pw', options: '--x', cmd: 'y', message: 'm', reason: 'r' };
    for (const key of keys) {
      const [de, en] = [serverText('de', key, params), serverText('en', key, params)];
      expect(de.length, key).toBeGreaterThan(0);
      expect(en.length, key).toBeGreaterThan(0);
      expect(en, key).not.toMatch(GERMAN);
      expect(`${de}${en}`, key).not.toMatch(/\{\w+\}/);
    }
  });
  it('counts in the grammar of the language', () => {
    expect(serverText('en', 'tooManyFailures', { minutes: 1 })).toMatch(/in 1 minute\./);
    expect(serverText('en', 'tooManyFailures', { minutes: 3 })).toMatch(/in 3 minutes\./);
    expect(serverText('de', 'tooManyFailures', { minutes: 3 })).toMatch(/3 Minuten/);
    expect(serverText('de', 'tooManyFailures', { minutes: 1 })).toMatch(/in 1 Minute noch/);
  });
  it('an error keeps its code and is written in the language of the reader', () => {
    const err = httpError(400, 'weak_password', 'passwordTooShort', { min: 8 });
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 400, code: 'weak_password', message: 'The password needs at least 8 characters.' });
    expect(err.localized('de')).toBe('Das Passwort braucht mindestens 8 Zeichen.');
    expect(err.localized('en')).toBe(err.message);
    // an error without a key (free text) is passed through
    expect(new HttpError(400, 'x', 'free text').localized('de')).toBe('free text');
  });
});

describe('teacher prompts', () => {
  it('the system prompt is English and tells the teacher to write in the language of the learner', () => {
    for (const lang of ['de', 'en'] as const) {
      const p = teacherSystemPrompt(lang);
      expect(p).toMatch(/^You are the piano teacher/);
      expect(p).toMatch(/# Language/);
      expect(p).toMatch(new RegExp(`The learner uses the app in \\*\\*${lang === 'de' ? 'German' : 'English'}\\*\\*`));
      expect(p).toMatch(new RegExp(`Write everything the learner reads in ${lang === 'de' ? 'German' : 'English'}`));
      expect(p).toMatch(/warm, experienced, patient, honest, concrete – and short/);
    }
    // the German style rules: informal "du", German note names and music terms
    expect(teacherSystemPrompt('de')).toMatch(/informally with "du" \(never "Sie"\)/);
    expect(teacherSystemPrompt('de')).toMatch(/H instead of B/);
    expect(teacherSystemPrompt('en')).toMatch(/bar \(not measure\)/);
    expect(teacherSystemPrompt()).toBe(teacherSystemPrompt(DEFAULT_LANG));
  });

  it('asks for short, practical chat answers that name the places of the app in the learner language', () => {
    for (const lang of ['de', 'en'] as const) {
      const p = teacherSystemPrompt(lang);
      expect(p).toMatch(/# Chat answers/);
      expect(p).toMatch(/Start with the answer itself/);
      expect(p).toMatch(/at most 3–5 numbered steps/);
      expect(p).toMatch(/Usually 40–120 words/);
    }
    expect(teacherSystemPrompt('de')).toMatch(/Heute, Lernpfad, Trainer, Stücke, Lehrer/);
    expect(teacherSystemPrompt('en')).toMatch(/Today, Path, Trainers, Pieces, Teacher/);
    // the session review in the chat is short and in three parts; the stored feedback is still written
    for (const lang of ['de', 'en'] as const) {
      expect(evaluationPrompt(lang)).toMatch(/give_feedback/);
      expect(evaluationPrompt(lang)).toMatch(/what went well.*the one thing to work on.*what is up tomorrow/s);
      expect(evaluationPrompt(lang)).toMatch(/About 150 words at most/);
    }
  });
  it('job and chat prompts name the language to write in', () => {
    expect(sessionReviewPrompt({ a: 1 }, 'de')).toMatch(/Write everything the learner will read in German/);
    expect(sessionReviewPrompt({ a: 1 }, 'en')).toMatch(/Write everything the learner will read in English/);
    expect(weekLetterPrompt({ a: 1 }, 'de')).toMatch(/in German/);
    expect(sessionReviewPrompt({ a: 1 }, 'de')).toMatch(/<data>\n\{"a":1\}\n<\/data>/);
    for (const p of [evaluationPrompt('de'), weeklyPrompt('de')]) expect(p).toMatch(/German/);
    for (const p of [evaluationPrompt('en'), weeklyPrompt('en'), sessionReviewPrompt({}, 'en'), weekLetterPrompt({}, 'en')]) expect(p).not.toMatch(GERMAN);
  });
  it('the briefing states language and note naming', () => {
    expect(languageSummary('de', 'de')).toEqual({ language: expect.stringMatching(/^German \(de\).*"du"/), note_naming: expect.stringMatching(/^German/) });
    expect(languageSummary('en', 'en')).toEqual({ language: expect.stringMatching(/^English \(en\)/), note_naming: expect.stringMatching(/^English/) });
    // language and naming are independent settings
    expect(languageSummary('en', 'de').note_naming).toMatch(/^German/);
  });
});

describe('shared text producers', () => {
  it('write German by default, so that old call sites keep their texts', () => {
    expect(deNumber(2.5)).toBe('2,5');
    expect(deSeconds(2300)).toBe('2,3 s');
    expect(quote('x')).toBe('„x“');
    expect(measureWord(3)).toBe('Takt 3');
    expect(measureWord(3, 4)).toBe('Takt 3–4');
    expect(drillTitle('noten')).toBe('Notenlese-Trainer');
    expect(getMilestone('erster-ton')).toMatchObject({ title: 'Erster Ton' });
    expect(mascotStage(0).stage.name).toBe('Tastentierchen');
    expect(planKindLabel('piece')).toBe(PLAN_KIND_LABEL.piece);
    expect(readingStageText(0)).toEqual({ title: READING_STAGES[0].title, hint: READING_STAGES[0].hint });
    expect(generatePlan({ day: '2026-03-03', dailyMinutes: 20, pieces: {}, completedLessons: [], readingDue: 5 }).message).toMatch(/^Willkommen!/);
  });
  it('write English on request: numbers, bars, titles, labels', () => {
    expect(deNumber(2.5, 1, 'en')).toBe('2.5');
    expect(deSeconds(2300, 1, 'en')).toBe('2.3 s');
    expect(percentText(60, 'en')).toBe('60%');
    expect(percentText(60, 'de')).toBe('60 %');
    expect(quote('x', 'en')).toBe('“x”');
    expect(measureWord(3, 3, 'en')).toBe('bar 3');
    expect(measureWord(3, 4, 'en')).toBe('bars 3–4');
    expect(drillTitle('noten', 'en')).toBe('Note-reading trainer');
    expect(gateText(nextLockedStage('gehoer', new Set())!, 'en')).toMatch(/^unlocks with the lesson “.+”$/);
    expect(planKindLabel('piece', 'en')).toBe('Current piece');
    expect(readingStageText(0, 'en')).toEqual({ title: 'C position in the treble clef', hint: expect.stringMatching(/^C4 to G4/) });
    expect(sightreadStageTitle(SIGHTREAD_STAGES[0].id, 'en')).toBe('Right hand in C position, steps');
    expect(errorClassLabel('accidental', 'en')).not.toMatch(GERMAN);
    expect(playErrorClassLabel('early', 'en')).toBe('clearly too early');
    expect(skillLabel('timing-L', 'en')).toBe('Timing, left hand');
    expect(skillGroupLabel('rhythmus', 'en')).toBe('Rhythm and timing');
  });
  it('milestones and mascot exist in both languages, with the same ids', () => {
    const [de, en] = [milestones('de'), milestones('en')];
    expect(de).toEqual(MILESTONES);
    expect(en.map((m) => m.id)).toEqual(de.map((m) => m.id));
    expect(en.map((m) => !!m.teacherOnly)).toEqual(de.map((m) => !!m.teacherOnly));
    for (const m of en) expect(`${m.title} ${m.description}`, m.id).not.toMatch(GERMAN);
    expect(getMilestone('erster-ton', 'en')).toMatchObject({ id: 'erster-ton', title: 'First note', description: 'Played the first exercise.' });
    expect(mascotStage(0, 'en')).toMatchObject({ stage: { name: 'Little Tastentier' }, next: { name: 'Curious Tastentier' }, toNext: 2 });
  });
  it('the daily plan is written in the language of the learner', () => {
    const base: PlanInput = { day: '2026-03-03', dailyMinutes: 20, pieces: {}, completedLessons: [], readingDue: 5 };
    const [de, en] = [generatePlan({ ...base, lang: 'de' }), generatePlan({ ...base, lang: 'en' })];
    // the same plan, only the words differ
    expect(en.items.map((i) => [i.kind, i.ref, i.minutes])).toEqual(de.items.map((i) => [i.kind, i.ref, i.minutes]));
    expect(en.message).toMatch(/^Welcome! Today is only about settling in/);
    expect(en.items[0].instruction).toMatch(/^Read the lesson text first\. New today: “.+” – in learn mode until the notes are secure, then once with the metronome at 60%\.$/);
    expect(en.items[1].reason).toMatch(/^The first exercises are short/);
    expect(de.items[0].instruction).toMatch(/^Lies zuerst den Text der Lektion\. Heute neu: „.+“ – im Lernmodus, bis die Töne sitzen, dann einmal mit Metronom bei 60 %\.$/);
  });
});
