// Texts of the learner model: skill names and evidence (profile.ts), reasons and tips (rules.ts) and the
// rule-based feedback (feedback.ts). German is the reference and stays word for word.

import type { DrillKind } from '../curriculum/types.js';
import { defineMessages, plural, type Lang } from '../i18n/core.js';
import type { ProblemSpot, SkillGroup, SkillId } from './types.js';

const n = (v: string | number) => Number(v);

// ------------------------------------------------------------------ names

const SKILL_LABELS: Record<Lang, Record<SkillId, string>> = {
  de: {
    'read-treble': 'Noten lesen im Violinschlüssel', 'read-bass': 'Noten lesen im Bassschlüssel', accidentals: 'Vorzeichen', ledger: 'Hilfslinien', sightread: 'Blattspiel',
    rhythm: 'Rhythmus klopfen', 'timing-R': 'Timing rechte Hand', 'timing-L': 'Timing linke Hand', coordination: 'Beide Hände zusammen', evenness: 'Gleichmäßiger Anschlag',
    tempo: 'Tempo', retention: 'Behalten über Tage', ear: 'Hören und Nachspielen', intervals: 'Intervalle und Akkorde',
  },
  en: {
    'read-treble': 'Reading notes in the treble clef', 'read-bass': 'Reading notes in the bass clef', accidentals: 'Accidentals', ledger: 'Ledger lines', sightread: 'Sight-reading',
    rhythm: 'Tapping rhythms', 'timing-R': 'Timing, right hand', 'timing-L': 'Timing, left hand', coordination: 'Both hands together', evenness: 'Even touch',
    tempo: 'Tempo', retention: 'Retention over days', ear: 'Listening and playing back', intervals: 'Intervals and chords',
  },
};

/** Name of a skill in `lang` – also for stored profiles whose `label` was written in another language. */
export function skillLabel(id: SkillId, lang: Lang = 'de'): string {
  return SKILL_LABELS[lang][id];
}

const SKILL_GROUP_LABELS: Record<Lang, Record<SkillGroup, string>> = {
  de: { lesen: 'Lesen', rhythmus: 'Rhythmus und Timing', spiel: 'Spiel', gehoer: 'Hören' },
  en: { lesen: 'Reading', rhythmus: 'Rhythm and timing', spiel: 'Playing', gehoer: 'Listening' },
};

export function skillGroupLabel(group: SkillGroup, lang: Lang = 'de'): string {
  return SKILL_GROUP_LABELS[lang][group];
}

const ERROR_CLASS_TEXT: Record<Lang, Record<string, string>> = {
  de: {
    neighbour: 'Nachbartaste', octave: 'falsche Oktave', accidental: 'Vorzeichen übersehen', other: 'anderer falscher Ton', missed: 'Ton ausgelassen',
    early: 'deutlich zu früh', late: 'deutlich zu spät', extra: 'zusätzliche Taste',
    'pedal-missing': 'Pedal fehlt', 'pedal-early': 'Pedal zu früh gewechselt oder losgelassen', 'pedal-blurred': 'Pedal ohne Pedalzeichen (verschwimmt)',
    'fermata-short': 'Fermate zu kurz',
  },
  en: {
    neighbour: 'neighbouring key', octave: 'wrong octave', accidental: 'accidental missed', other: 'other wrong note', missed: 'note left out',
    early: 'clearly too early', late: 'clearly too late', extra: 'extra key',
    'pedal-missing': 'pedal missing', 'pedal-early': 'pedal changed or lifted too early', 'pedal-blurred': 'pedal without a pedal mark (blurs)',
    'fermata-short': 'fermata too short',
  },
};

/** Name of an error class of a played piece ('neighbour', 'octave' …) in `lang`; unknown classes come back unchanged. */
export function playErrorClassLabel(cls: string, lang: Lang = 'de'): string {
  return ERROR_CLASS_TEXT[lang][cls] ?? cls;
}

export function playErrorClassLabels(lang: Lang = 'de'): Record<string, string> {
  return ERROR_CLASS_TEXT[lang];
}

export const DRILL_UNIT: Record<Lang, Record<DrillKind, { one: string; other: string }>> = {
  de: {
    noten: { one: '{n} Karte', other: '{n} Karten' }, rhythmus: { one: '{n} Ton', other: '{n} Töne' }, intervalle: { one: '{n} Frage', other: '{n} Fragen' },
    blattspiel: { one: '{n} Ton', other: '{n} Töne' }, gehoer: { one: '{n} Aufgabe', other: '{n} Aufgaben' },
  },
  en: {
    noten: { one: '{n} card', other: '{n} cards' }, rhythmus: { one: '{n} note', other: '{n} notes' }, intervalle: { one: '{n} question', other: '{n} questions' },
    blattspiel: { one: '{n} note', other: '{n} notes' }, gehoer: { one: '{n} task', other: '{n} tasks' },
  },
};

/** What goes wrong at a problem spot, as used in reasons and tips. */
export const NATURE_TEXT: Record<Lang, Record<ProblemSpot['nature'], string>> = {
  de: { wrong: 'meist falsche Tasten', missed: 'meist ausgelassene Töne', early: 'die Töne kommen zu früh', late: 'die Töne kommen zu spät', mixed: 'falsche Tasten und Timing gemischt' },
  en: { wrong: 'mostly wrong keys', missed: 'mostly left-out notes', early: 'the notes come too early', late: 'the notes come too late', mixed: 'wrong keys and timing mixed' },
};

/** The same in the wording of the session review. */
export const NATURE_WORD: Record<Lang, Record<ProblemSpot['nature'], string>> = {
  de: { wrong: 'meist falsche Tasten', missed: 'meist fehlende Töne', early: 'meist zu früh', late: 'meist zu spät', mixed: 'Töne und Timing gemischt' },
  en: { wrong: 'mostly wrong keys', missed: 'mostly missing notes', early: 'mostly too early', late: 'mostly too late', mixed: 'notes and timing mixed' },
};

export const QUESTIONS: Record<Lang, string[]> = {
  de: [
    'Wie fühlen sich Schultern, Handgelenke und Unterarme nach dem Üben an – locker oder angespannt?',
    'Sitzt du so, dass die Unterarme etwa waagerecht zur Tastatur liegen? Wie hoch ist dein Stuhl?',
    'Welches Stück macht dir gerade am meisten Spaß – und welches würdest du am liebsten weglassen?',
    'Zählst du beim Spielen laut oder innerlich mit? Wie leicht fällt dir das?',
    'Gibt es ein Lied, das du unbedingt spielen können möchtest? Trag es in den Einstellungen unter „Deine Ziele“ ein.',
  ],
  en: [
    'How do your shoulders, wrists and forearms feel after practising – relaxed or tense?',
    'Do you sit so that your forearms are roughly level with the keyboard? How high is your chair?',
    'Which piece do you enjoy most right now – and which one would you rather leave out?',
    'Do you count out loud or in your head while playing? How easy is that for you?',
    'Is there a song you really want to be able to play? Add it in the settings under “Your goals”.',
  ],
};

// ------------------------------------------------------------------ profile (evidence sentences)

export const profileMsg = defineMessages({
  de: {
    noData: 'Noch keine Daten.',
    readingEstimated: 'Aus den Stücken geschätzt – im Notenlese-Trainer gibt es dazu noch keine Karten.',
    readingCards: '{pct} der {n} Karten richtig{rt}.',
    readingRt: ', im Mittel {s} s pro Note',
    accidentals: '{pct} der {n} schwarzen Tasten in Stücken auf Anhieb richtig{missed}.',
    accidentalsMissed: '; {pct} der falschen Töne sind übersehene Vorzeichen',
    accidentalsEmpty: 'Noch keine Stücke mit Vorzeichen gespielt.',
    ledger: '{pct} der {n} Töne auf Hilfslinien auf Anhieb richtig.',
    ledgerEmpty: 'Noch keine Töne auf Hilfslinien gespielt.',
    sightread: 'Im Mittel {pct} der Töne getroffen ({n} Zeilen).',
    sightreadEmpty: 'Noch keine Blattspiel-Zeile gespielt.',
    rhythm: '{pct} der {n} Muster sauber{bias}.',
    rhythmLate: ', im Mittel {ms} ms zu spät', rhythmEarly: ', im Mittel {ms} ms zu früh',
    rhythmEmpty: 'Noch kein Muster im Rhythmus-Trainer geklopft.',
    timing: 'Streuung {spread} ms über {n} Durchläufe{tend}.',
    timingRushes: ', eilt im Mittel um {ms} ms', timingDrags: ', schleppt im Mittel um {ms} ms',
    timingEmptyR: 'Noch keine Durchläufe mit Metronom.', timingEmptyL: 'Noch keine Durchläufe mit der linken Hand.',
    coordination: 'Mit beiden Händen {both} der {n} Durchläufe sauber{single}.',
    coordinationSingle: ', einzeln {pct}',
    coordinationEmpty: 'Noch kein Stück mit beiden Händen im Spielmodus.',
    evenness: 'Die Lautstärke schwankt im Mittel um {std} (MIDI-Anschlagstärke) über {n} Durchläufe.',
    evennessEmpty: 'Noch keine Durchläufe im Spielmodus.',
    tempo: (p) => `Sauber erreicht: im Mittel ${p.pct} des Zieltempos (${plural('de', n(p.n), { one: '{n} Stück', other: '{n} Stücke' })}).`,
    tempoEmpty: 'Noch kein ganzer Durchlauf mit Metronom.',
    retention: '{clean} von {n} ersten Durchläufen nach mindestens zwei Tagen Abstand waren sauber.',
    retentionEmpty: 'Noch kein Stück nach ein paar Tagen Abstand wieder gespielt.',
    ear: '{pct} der {n} Höraufgaben auf Anhieb richtig.',
    earEmpty: 'Noch keine Höraufgabe gelöst.',
    intervals: '{pct} der {n} Fragen richtig.',
    intervalsEmpty: 'Noch keine Intervall-Frage beantwortet.',
    paceNormal: 'Das Tempo im Lernpfad passt zu dem, wie die Stücke gerade laufen.',
    paceSlowerPiece: '{title} war an {days} Tagen kaum sauber – erst festigen, Neues wartet etwas früher.',
    paceSlowerRate: 'Nur {pct} der letzten {runs} Durchläufe waren sauber – erst festigen, Neues wartet etwas früher.',
    paceFaster: '{pct} der letzten {runs} Durchläufe waren sauber – es darf im Lernpfad zügiger weitergehen.',
  },
  en: {
    noData: 'No data yet.',
    readingEstimated: 'Estimated from the pieces – there are no cards for this in the note-reading trainer yet.',
    readingCards: '{pct} of the {n} cards correct{rt}.',
    readingRt: ', {s} s per note on average',
    accidentals: '{pct} of the {n} black keys in pieces right first time{missed}.',
    accidentalsMissed: '; {pct} of the wrong notes are missed accidentals',
    accidentalsEmpty: 'No pieces with accidentals played yet.',
    ledger: '{pct} of the {n} notes on ledger lines right first time.',
    ledgerEmpty: 'No notes on ledger lines played yet.',
    sightread: '{pct} of the notes hit on average ({n} lines).',
    sightreadEmpty: 'No sight-reading line played yet.',
    rhythm: '{pct} of the {n} patterns clean{bias}.',
    rhythmLate: ', {ms} ms late on average', rhythmEarly: ', {ms} ms early on average',
    rhythmEmpty: 'No pattern tapped in the rhythm trainer yet.',
    timing: 'Spread {spread} ms over {n} runs{tend}.',
    timingRushes: ', rushes by {ms} ms on average', timingDrags: ', drags by {ms} ms on average',
    timingEmptyR: 'No runs with the metronome yet.', timingEmptyL: 'No runs with the left hand yet.',
    coordination: 'With both hands {both} of the {n} runs clean{single}.',
    coordinationSingle: ', hands separately {pct}',
    coordinationEmpty: 'No piece with both hands in play mode yet.',
    evenness: 'The volume varies by {std} on average (MIDI velocity) over {n} runs.',
    evennessEmpty: 'No runs in play mode yet.',
    tempo: (p) => `Reached cleanly: ${p.pct} of the target tempo on average (${plural('en', n(p.n), { one: '{n} piece', other: '{n} pieces' })}).`,
    tempoEmpty: 'No full run with the metronome yet.',
    retention: '{clean} of {n} first runs after a break of at least two days were clean.',
    retentionEmpty: 'No piece played again after a few days’ break yet.',
    ear: '{pct} of the {n} ear tasks right first time.',
    earEmpty: 'No ear task solved yet.',
    intervals: '{pct} of the {n} questions correct.',
    intervalsEmpty: 'No interval question answered yet.',
    paceNormal: 'The pace on the learning path fits how the pieces are going right now.',
    paceSlowerPiece: '{title} was hardly clean on {days} days – make it secure first, new material waits a little earlier.',
    paceSlowerRate: 'Only {pct} of the last {runs} runs were clean – make things secure first, new material waits a little earlier.',
    paceFaster: '{pct} of the last {runs} runs were clean – the learning path may move on more briskly.',
  },
});

// ------------------------------------------------------------------ rules (reasons under "Warum?", tips)

export const rulesMsg = defineMessages({
  de: {
    aloneL: ' mit der linken Hand allein', aloneR: ' mit der rechten Hand allein', aloneBoth: ', langsam und mit beiden Händen',
    focusDays: '{label} in {title} kippt seit {days} Tagen ({nature}) – heute als Schleife{hand}.',
    focusTwoDays: '{label} in {title} ging an zwei Tagen daneben ({errors} von {notes} Tönen, {nature}) – heute als Schleife{hand}.',
    focusRecent: '{label} in {title}: zuletzt {errors} von {notes} Tönen daneben ({nature}) – heute zuerst diese Stelle als Schleife{hand}.',
    whoL: 'Linke Hand, ', whoR: 'Rechte Hand, ',
    adviceEarly: 'Laut mitzählen und auf den Klick warten.', adviceLate: 'Den Griff vorher vorbereiten: Finger schon über der Taste.',
    adviceMissed: 'Langsamer, bis kein Ton mehr fehlt.', adviceWrong: 'Erst lesen, dann greifen – im Lernmodus ohne Zeitdruck.',
    spotTip: (p) => `${p.who}${p.label} zuerst allein in der Schleife: dort ${n(p.errors) === 1 ? 'ging' : 'gingen'} zuletzt ${p.errors} von ${p.notes} Tönen daneben (${p.nature}). ${p.advice}`,
    drillTreble: 'Im Violinschlüssel sitzen erst {pct} – heute eine Runde Notenlesen.',
    drillBass: 'Im Bassschlüssel sitzen erst {pct} – heute eine Runde Notenlesen.',
    drillRhythm: 'Im Rhythmus-Trainer waren zuletzt nur {pct} der Muster sauber – heute ein paar Muster klopfen.',
    drillSightread: 'Beim Blattspiel triffst du im Mittel {pct} der Töne – heute zwei neue Zeilen.',
    drillEar: 'Beim Hören und Nachspielen waren zuletzt {pct} richtig – heute eine kurze Runde.',
    drillIntervals: 'Bei Intervallen und Akkorden waren zuletzt {pct} richtig – heute eine kurze Runde.',
    tempoBack: '{title} war bei {tempo} % an {days} Tagen kaum sauber ({clean} von {runs} Durchläufen) – heute eine Stufe zurück auf {back} %.',
    tempoBackTip: 'Bei {tempo} % waren zuletzt nur {clean} von {runs} Durchläufen sauber. Geh auf {back} % zurück, bis drei Durchläufe in Folge gelingen.',
    pauseAfterBreak: 'Nach {days} Tagen Pause heute nichts Neues: erst wieder reinkommen, dann geht es im Lernpfad weiter.',
    bothRush: 'Beide Hände eilen im Mittel um {ms} ms – heute den Puls im Rhythmus-Trainer festigen.',
    bothDrag: 'Beide Hände schleppen im Mittel um {ms} ms – heute den Puls im Rhythmus-Trainer festigen.',
    biasNotes: 'mehr {names} (gingen zuletzt öfter daneben)',
    biasFamily: 'mehr {title} (im Rhythmus-Trainer {clean} von {runs} sauber)',
    biasSightread: 'Heute mit Schwerpunkt: {what}.',
    and: ' und ',
    biasEar: 'Heute kommen {names} öfter vor – die gingen zuletzt daneben.',
    biasIntervals: 'Was zuletzt öfter falsch war, kommt heute häufiger.',
    biasReading: 'Heute öfter dabei: {cards}.',
    clefTreble: 'Violinschlüssel', clefBass: 'Bassschlüssel',
  },
  en: {
    aloneL: ' with the left hand alone', aloneR: ' with the right hand alone', aloneBoth: ', slowly and with both hands',
    focusDays: '{label} in {title} has been going wrong for {days} days ({nature}) – today as a loop{hand}.',
    focusTwoDays: '{label} in {title} went wrong on two days ({errors} of {notes} notes, {nature}) – today as a loop{hand}.',
    focusRecent: '{label} in {title}: {errors} of {notes} notes went wrong recently ({nature}) – today this spot first, as a loop{hand}.',
    whoL: 'Left hand, ', whoR: 'Right hand, ',
    adviceEarly: 'Count out loud and wait for the click.', adviceLate: 'Prepare the move in advance: fingers already over the keys.',
    adviceMissed: 'Slower, until no note is missing any more.', adviceWrong: 'Read first, then play – in learn mode without time pressure.',
    spotTip: (p) => `${p.who}${p.label} first on its own in a loop: ${p.errors} of ${p.notes} notes went wrong there recently (${p.nature}). ${p.advice}`,
    drillTreble: 'In the treble clef only {pct} is secure so far – a round of note reading today.',
    drillBass: 'In the bass clef only {pct} is secure so far – a round of note reading today.',
    drillRhythm: 'In the rhythm trainer only {pct} of the patterns were clean recently – tap a few patterns today.',
    drillSightread: 'In sight-reading you hit {pct} of the notes on average – two new lines today.',
    drillEar: 'In listening and playing back {pct} were right recently – a short round today.',
    drillIntervals: 'For intervals and chords {pct} were right recently – a short round today.',
    tempoBack: '{title} was hardly clean at {tempo}% on {days} days ({clean} of {runs} runs) – today one step back to {back}%.',
    tempoBackTip: 'At {tempo}% only {clean} of {runs} runs were clean recently. Go back to {back}% until three runs in a row succeed.',
    pauseAfterBreak: 'After a break of {days} days, nothing new today: get back into it first, then the learning path continues.',
    bothRush: 'Both hands rush by {ms} ms on average – steady the pulse in the rhythm trainer today.',
    bothDrag: 'Both hands drag by {ms} ms on average – steady the pulse in the rhythm trainer today.',
    biasNotes: 'more {names} (went wrong more often recently)',
    biasFamily: 'more {title} ({clean} of {runs} clean in the rhythm trainer)',
    biasSightread: 'Today’s focus: {what}.',
    and: ' and ',
    biasEar: 'Today {names} come up more often – they went wrong recently.',
    biasIntervals: 'What went wrong more often recently comes up more today.',
    biasReading: 'More often today: {cards}.',
    clefTreble: 'treble clef', clefBass: 'bass clef',
  },
});

// ------------------------------------------------------------------ rule-based feedback

export const feedbackMsg = defineMessages({
  de: {
    learnRuns: (p) => `${plural('de', n(p.n), { one: '{n} Durchgang', other: '{n} Durchgänge' })} im Lernmodus`,
    fullRuns: (p) => `${plural('de', n(p.n), { one: '{n} ganzer Durchlauf', other: '{n} ganze Durchläufe' })} mit Metronom${p.tempo}, davon ${p.clean} sauber`,
    atTempo: ' bei {tempo} %',
    loops: (p) => `${plural('de', n(p.n), { one: '{n} Schleife', other: '{n} Schleifen' })} mit Metronom`,
    pieceLine: '{title} ({parts})',
    playedBriefly: 'kurz angespielt',
    pedalPart: 'Pedal an {ok} von {total} Zeichen richtig',
    fermataPart: (p) => `${plural('de', n(p.n), { one: '{n} Fermate', other: '{n} Fermaten' })} zu kurz`,
    cleanOnce: '{title} lief einmal sauber durch{upTo}.', cleanTimes: '{title} lief {n}-mal sauber durch{upTo}.',
    upTo: ' (bis {tempo} %)',
    skillUp: '{label}: von {from} auf {to}.',
    drillGood: '{title}: {correct} von {total} richtig.',
    drillLine: '{title} ({correct} von {total})',
    planDone: 'Der Plan ist komplett abgehakt ({n} von {n} Blöcken).',
    learned: 'Bei {title} sitzen die Töne jetzt im Lernmodus – das ist die Grundlage für das Metronom morgen.',
    minutesFocused: '{n} Minuten konzentriert am Klavier – genau diese Regelmäßigkeit trägt.',
    practised: (p) => `Heute ${plural('de', n(p.n), { one: '{n} Minute', other: '{n} Minuten' })} geübt: ${p.what}.`,
    noScored: 'ohne gewertete Übung',
    good: '**Gut:** {text}',
    spot: '**Die wichtigste Baustelle:** {label} in {title}{hand} – {errors} von {notes} Tönen daneben, {nature}. Beim nächsten Mal zuerst nur diese Stelle in der Schleife{alone}, langsam, bis sie dreimal in Folge sauber ist.',
    handL: ', linke Hand', handR: ', rechte Hand',
    aloneL: ', linke Hand allein', aloneR: ', rechte Hand allein',
    drift: (p) => `**Die wichtigste Baustelle:** In ${p.title} ${n(p.early) ? 'eilt' : 'schleppt'} die ${n(p.left) ? 'linke' : 'rechte'} Hand im Mittel um ${p.ms} ms. Laut mitzählen und das Metronom leiser stellen, damit du dich selbst hörst.`,
    unclean: '**Die wichtigste Baustelle:** {title} war in {runs} Durchläufen bei {tempo} % noch nicht sauber. Lieber eine Stufe langsamer oder Takt für Takt in der Schleife als weitere ganze Durchläufe.',
    last: '**Zum Schluss:** {text}',
    sessionTitle: 'Rückblick auf deine Session',
    // weekly letter
    weekIntro: (p) => `Letzte Woche hast du an ${p.days} von 7 Tagen geübt (Ziel: ${p.goal}), zusammen ${plural('de', n(p.minutes), { one: '{n} Minute', other: '{n} Minuten' })}.`,
    weekRuns: (p) => ` Von ${plural('de', n(p.runs), { one: '{n} ganzem Durchlauf', other: '{n} ganzen Durchläufen' })} mit Metronom ${n(p.clean) === 1 ? 'war' : 'waren'} ${p.clean} sauber.`,
    trend: '{label}: {sign}{points} Punkte auf {pct}. {detail}',
    lessonsDone: (p) => `${plural('de', n(p.n), { one: '{n} Lektion', other: '{n} Lektionen' })} abgeschlossen: ${p.list}.`,
    piecesAt80: (p) => `${plural('de', n(p.n), { one: '{n} Stück', other: '{n} Stücke' })} sauber bei 80 % des Zieltempos oder mehr.`,
    improvedHead: '**Was besser geworden ist**',
    stuckSpot: '{label} in {title}: an {days} Tagen fehlerhaft ({errors} von {notes} Tönen).',
    stuckPiece: '{title} bei {tempo} %: nur {clean} von {runs} Durchläufen sauber.',
    stuckHead: '**Wo es hakt**',
    planSpot: 'Jede Session beginnt mit {label} aus {title} in der Schleife{alone}.',
    planAloneL: ' (linke Hand allein)', planAloneR: ' (rechte Hand allein)',
    planShort: 'Lieber {goal}-mal zehn Minuten als zweimal eine halbe Stunde – über Nacht festigt sich, was du am Tag davor geübt hast.',
    planHead: '**Plan für diese Woche**',
    littleChange: (p) => `Messbar verändert hat sich noch wenig – das ist nach ${plural('de', n(p.n), { one: '{n} Übetag', other: '{n} Übetagen' })} normal. Die Daten werden mit jeder Session aussagekräftiger.`,
    weekTitle: 'Dein Wochenbrief',
    // checkpoint
    cpNotPlayed: '{title}: nicht gespielt.',
    cpSame: ' (wie beim letzten Mal)',
    cpPoints: ' ({sign}{diff} Punkte)',
    cpSeconds: ' ({sign}{diff} s)',
    cpPiece: '{title} kalt bei {tempo} %: {acc} der Töne richtig{cmp}, {clean}.',
    cpClean: 'sauber', cpNotClean: 'noch nicht sauber',
    cpSightread: 'Blattspiel: {acc} der Töne getroffen{cmp}.',
    cpReading: 'Notenlesen: {acc} richtig{cmp}{rt}.',
    cpReadingRt: ', {s} s pro Note{cmp}',
    cpCompared: 'Standortbestimmung vom {day} im Vergleich zum {prev}:',
    cpFirst: 'Deine erste Standortbestimmung ({day}). Ab der nächsten siehst du hier den Vergleich.',
    cpStrength: 'Deine Stärke im Moment: {strong} ({strongPct}). Am meisten zu holen ist bei: {weak} ({weakPct}). {detail}',
    cpTitle: 'Standortbestimmung',
  },
  en: {
    learnRuns: (p) => `${plural('en', n(p.n), { one: '{n} pass', other: '{n} passes' })} in learn mode`,
    fullRuns: (p) => `${plural('en', n(p.n), { one: '{n} full run', other: '{n} full runs' })} with the metronome${p.tempo}, ${p.clean} of them clean`,
    atTempo: ' at {tempo}%',
    loops: (p) => `${plural('en', n(p.n), { one: '{n} loop', other: '{n} loops' })} with the metronome`,
    pieceLine: '{title} ({parts})',
    playedBriefly: 'played briefly',
    pedalPart: 'pedal right at {ok} of {total} marks',
    fermataPart: (p) => `${plural('en', n(p.n), { one: '{n} fermata', other: '{n} fermatas' })} too short`,
    cleanOnce: '{title} went through cleanly once{upTo}.', cleanTimes: '{title} went through cleanly {n} times{upTo}.',
    upTo: ' (up to {tempo}%)',
    skillUp: '{label}: from {from} to {to}.',
    drillGood: '{title}: {correct} of {total} correct.',
    drillLine: '{title} ({correct} of {total})',
    planDone: 'The plan is ticked off completely ({n} of {n} blocks).',
    learned: 'In {title} the notes are now secure in learn mode – that is the foundation for the metronome tomorrow.',
    minutesFocused: '{n} minutes of focused practice at the piano – this regularity is exactly what carries you.',
    practised: (p) => `Practised for ${plural('en', n(p.n), { one: '{n} minute', other: '{n} minutes' })} today: ${p.what}.`,
    noScored: 'without a scored exercise',
    good: '**Good:** {text}',
    spot: '**The main thing to work on:** {label} in {title}{hand} – {errors} of {notes} notes went wrong, {nature}. Next time, start with just this spot in a loop{alone}, slowly, until it is clean three times in a row.',
    handL: ', left hand', handR: ', right hand',
    aloneL: ', left hand alone', aloneR: ', right hand alone',
    drift: (p) => `**The main thing to work on:** In ${p.title} the ${n(p.left) ? 'left' : 'right'} hand ${n(p.early) ? 'rushes' : 'drags'} by ${p.ms} ms on average. Count out loud and turn the metronome down so that you can hear yourself.`,
    unclean: '**The main thing to work on:** {title} was not clean yet in {runs} runs at {tempo}%. Better one step slower, or bar by bar in a loop, than more full runs.',
    last: '**To finish:** {text}',
    sessionTitle: 'Looking back on your session',
    weekIntro: (p) => `Last week you practised on ${p.days} of 7 days (goal: ${p.goal}), ${plural('en', n(p.minutes), { one: '{n} minute', other: '{n} minutes' })} in total.`,
    weekRuns: (p) => ` Of ${plural('en', n(p.runs), { one: '{n} full run', other: '{n} full runs' })} with the metronome, ${p.clean} ${n(p.clean) === 1 ? 'was' : 'were'} clean.`,
    trend: '{label}: {sign}{points} points to {pct}. {detail}',
    lessonsDone: (p) => `${plural('en', n(p.n), { one: '{n} lesson', other: '{n} lessons' })} completed: ${p.list}.`,
    piecesAt80: (p) => `${plural('en', n(p.n), { one: '{n} piece', other: '{n} pieces' })} clean at 80% of the target tempo or more.`,
    improvedHead: '**What has improved**',
    stuckSpot: '{label} in {title}: went wrong on {days} days ({errors} of {notes} notes).',
    stuckPiece: '{title} at {tempo}%: only {clean} of {runs} runs clean.',
    stuckHead: '**Where it sticks**',
    planSpot: 'Every session starts with {label} from {title} in a loop{alone}.',
    planAloneL: ' (left hand alone)', planAloneR: ' (right hand alone)',
    planShort: 'Better ten minutes {goal} times than half an hour twice – what you practised the day before settles overnight.',
    planHead: '**Plan for this week**',
    littleChange: (p) => `Little has changed measurably yet – that is normal after ${plural('en', n(p.n), { one: '{n} practice day', other: '{n} practice days' })}. The data become more telling with every session.`,
    weekTitle: 'Your weekly letter',
    cpNotPlayed: '{title}: not played.',
    cpSame: ' (same as last time)',
    cpPoints: ' ({sign}{diff} points)',
    cpSeconds: ' ({sign}{diff} s)',
    cpPiece: '{title} cold at {tempo}%: {acc} of the notes correct{cmp}, {clean}.',
    cpClean: 'clean', cpNotClean: 'not clean yet',
    cpSightread: 'Sight-reading: {acc} of the notes hit{cmp}.',
    cpReading: 'Note reading: {acc} correct{cmp}{rt}.',
    cpReadingRt: ', {s} s per note{cmp}',
    cpCompared: 'Checkpoint of {day} compared with {prev}:',
    cpFirst: 'Your first checkpoint ({day}). From the next one on you will see the comparison here.',
    cpStrength: 'Your strength at the moment: {strong} ({strongPct}). The most to gain is in: {weak} ({weakPct}). {detail}',
    cpTitle: 'Checkpoint',
  },
});
