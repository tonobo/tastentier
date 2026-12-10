// Texts of the small shared components: stars and tempo ladder, trainer gate, skill overview, lesson figures,
// on-screen keyboard and mascot.
import { defineMessages, plural } from '../../shared/i18n/core';

export const bitsMsg = defineMessages({
  de: {
    stars: '{n} von 3 Sternen',
    ladder: 'Tempo-Leiter: Stufe {pct} %',
    cleanRuns: '{n} von {of} sauberen Durchläufen',
  },
  en: {
    stars: '{n} of 3 stars',
    ladder: 'Tempo ladder: step {pct} %',
    cleanRuns: '{n} of {of} clean runs',
  },
});

export const gateMsg = defineMessages({
  de: {
    toLesson: 'Zur Lektion',
    locked: 'Noch gesperrt',
    explanation: 'So übst du nichts, was dir noch niemand erklärt hat. Wenn du den Stoff schon kennst, kannst du trotzdem loslegen.',
    openAnyway: 'Trotzdem öffnen',
    moreStages: (p) => plural('de', Number(p.n), { one: '… und {n} weitere Stufe', other: '… und {n} weitere Stufen' }),
  },
  en: {
    toLesson: 'Go to the lesson',
    locked: 'Still locked',
    explanation: 'This way you do not practise anything nobody has explained to you yet. If you already know the material, you can start anyway.',
    openAnyway: 'Open anyway',
    moreStages: (p) => plural('en', Number(p.n), { one: '… and {n} more stage', other: '… and {n} more stages' }),
  },
});

export const skillMsg = defineMessages({
  de: {
    trendNone: 'noch kein Vergleich',
    trendStable: '▬ stabil',
    trendUp: '▲ +{pts} Punkte in 14 Tagen',
    trendDown: '▼ −{pts} Punkte in 14 Tagen',
    sparkline: '{label}: {first} % am {firstDay}, {last} % am {lastDay}',
    noData: 'noch keine Daten',
    percent: '{pct} Prozent',
    thinData: 'noch wenig Daten',
    pendingSkills: (p) => plural('de', Number(p.n), { one: 'Noch ohne Daten: {n} Fähigkeit – kommt mit den passenden Übungen', other: 'Noch ohne Daten: {n} Fähigkeiten – kommen mit den passenden Übungen' }, p),
    loadFailed: 'Das Lernprofil konnte nicht geladen werden.',
    paceSlower: 'Neues kommt gerade etwas langsamer',
    paceNormal: 'Neues kommt im normalen Tempo',
    paceFaster: 'Neues darf gerade schneller kommen',
    title: 'Dein Können',
    intro: 'Aus allem berechnet, was du in den letzten vier Wochen gespielt hast. 100 % heißt: sitzt sicher. Der Trend vergleicht die letzten 14 Tage mit den 14 davor; die kleine Linie zeigt den Verlauf.',
    empty: 'Noch keine Daten. Nach den ersten Übungen im Spielmodus und in den Trainern füllt sich diese Übersicht von selbst.',
    weakSpots: 'Woran es gerade hakt',
    weakSpot: '<b>{label}</b> in „{title}“{hand}: {errors} von {notes} Tönen daneben{days}{nature}.',
    handLeft: ', linke Hand',
    handRight: ', rechte Hand',
    onDays: ', an {n} Tagen',
    natureEarly: ' – meist zu früh',
    natureLate: ' – meist zu spät',
    natureWrong: ' – meist falsche Tasten',
    natureMissed: ' – meist ausgelassen',
    practiseSpot: 'Stelle üben',
    behaviourDays: (p) => plural('de', Number(p.n), { one: 'Übeverhalten: {n} Übetag in vier Wochen ({perWeek} pro Woche)', other: 'Übeverhalten: {n} Übetage in vier Wochen ({perWeek} pro Woche)' }, p),
    behaviourMinutes: ', meist {n} Minuten',
    behaviourHour: ', gewöhnlich gegen {hour} Uhr',
    behaviourPlan: '; vom Plan erledigst du {pct} %',
  },
  en: {
    trendNone: 'no comparison yet',
    trendStable: '▬ stable',
    trendUp: '▲ +{pts} points in 14 days',
    trendDown: '▼ −{pts} points in 14 days',
    sparkline: '{label}: {first} % on {firstDay}, {last} % on {lastDay}',
    noData: 'no data yet',
    percent: '{pct} percent',
    thinData: 'little data so far',
    pendingSkills: (p) => plural('en', Number(p.n), { one: 'No data yet: {n} skill – it comes with the matching exercises', other: 'No data yet: {n} skills – they come with the matching exercises' }, p),
    loadFailed: 'The learner profile could not be loaded.',
    paceSlower: 'New material is coming a little more slowly right now',
    paceNormal: 'New material is coming at the normal pace',
    paceFaster: 'New material may come faster right now',
    title: 'Your skills',
    intro: 'Calculated from everything you have played in the last four weeks. 100 % means: secure. The trend compares the last 14 days with the 14 before; the small line shows the course over time.',
    empty: 'No data yet. After your first exercises in play mode and in the trainers this overview fills up by itself.',
    weakSpots: 'Where it is sticking right now',
    weakSpot: '<b>{label}</b> in “{title}”{hand}: {errors} of {notes} notes off{days}{nature}.',
    handLeft: ', left hand',
    handRight: ', right hand',
    onDays: ', on {n} days',
    natureEarly: ' – mostly too early',
    natureLate: ' – mostly too late',
    natureWrong: ' – mostly wrong keys',
    natureMissed: ' – mostly left out',
    practiseSpot: 'Practise this spot',
    behaviourDays: (p) => plural('en', Number(p.n), { one: 'Practice habits: {n} practice day in four weeks ({perWeek} per week)', other: 'Practice habits: {n} practice days in four weeks ({perWeek} per week)' }, p),
    behaviourMinutes: ', mostly {n} minutes',
    behaviourHour: ', usually around {hour}:00',
    behaviourPlan: '; you complete {pct} % of the plan',
  },
});

export const figureMsg = defineMessages({
  de: {
    figureError: 'Diese Abbildung kann gerade nicht angezeigt werden.',
    unknownError: 'Unbekannter Fehler',
    keyboardMarked: 'Tastatur, markiert: {keys}',
    keyboard: 'Tastatur',
  },
  en: {
    figureError: 'This figure cannot be shown right now.',
    unknownError: 'Unknown error',
    keyboardMarked: 'Keyboard, marked: {keys}',
    keyboard: 'Keyboard',
  },
});

export const keyboardMsg = defineMessages({
  de: {
    hide: 'Bildschirmtastatur ausblenden',
    show: 'Bildschirmtastatur',
    keyboard: 'Tastatur',
  },
  en: {
    hide: 'Hide on-screen keyboard',
    show: 'On-screen keyboard',
    keyboard: 'Keyboard',
  },
});

export const mascotMsg = defineMessages({
  de: { label: 'Tastentier, Stufe {n}' },
  en: { label: 'Tastentier, stage {n}' },
});
