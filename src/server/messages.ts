// User-facing texts of the server: API error messages, authentication, the operator CLI and the notices of the
// automatic teacher. Error *codes* (the `error` field of a response) are stable identifiers and never translated.
// German is the reference; texts stay word for word.

import { DEFAULT_LANG, defineMessages, pickLang, plural, translator, type Lang, type Params } from '../shared/i18n/core.js';

export const serverMsg = defineMessages({
  de: {
    // generic
    invalidInput: 'Ungültige Eingabe.',
    invalidRequest: 'Ungültige Anfrage.',
    internalError: 'Interner Fehler.',
    unknownEndpoint: 'Unbekannter Endpunkt.',
    notFound: 'Nicht gefunden.',
    // domain
    userNotFound: 'Benutzer nicht gefunden.',
    unknownScore: 'Unbekanntes Stück.',
    scoreNotFound: 'Stück nicht gefunden.',
    attemptNotFound: 'Versuch nicht gefunden.',
    lessonNotFound: 'Lektion nicht gefunden.',
    tooManyScores: 'Zu viele eigene Stücke (maximal 500).',
    tooManyTitles: 'Es gibt schon zu viele Stücke mit diesem Titel.',
    unknownMilestone: 'Unbekannter Meilenstein „{id}“.',
    noPlanForDay: 'Für diesen Tag gibt es keinen Plan.',
    planItemNotFound: 'Planpunkt nicht gefunden.',
    invalidMeasureRange: 'Ungültiger Taktbereich.',
    learnSummaryMissing: 'Im Lernmodus fehlt die Zusammenfassung.',
    noProgressYet: 'Für dieses Stück gibt es noch keinen Fortschritt.',
    licenseTeacher: 'Vom Lehrer erstellte Übung',
    licenseOwn: 'Eigenes Stück',
    // statistics
    compareReadingSpeed: 'Lesetempo (Reaktionszeit)',
    compareTiming: 'Timing im Spielmodus',
    compareCleanRuns: 'Saubere Durchläufe pro Woche',
    comparePracticeTime: 'Übezeit pro Woche',
    // authentication
    csrf: 'Anfrage abgelehnt (fehlender JSON-Inhaltstyp).',
    notLoggedIn: 'Nicht angemeldet.',
    tooManyFailures: (p) => `Zu viele Fehlversuche. Bitte in ${plural('de', Number(p.minutes), { one: '{n} Minute', other: '{n} Minuten' })} noch einmal versuchen.`,
    invalidCredentials: 'Benutzername oder Passwort stimmt nicht.',
    setupDone: 'Die Einrichtung ist schon abgeschlossen. Bitte anmelden.',
    signupDisabled: 'Die Registrierung ist auf diesem Server nicht freigeschaltet.',
    setupRequired: 'Zuerst muss das erste Konto eingerichtet werden.',
    localOnly: 'Nur mit lokalem Konto möglich.',
    adminOnly: 'Das darf nur ein Verwaltungskonto.',
    currentPasswordWrong: 'Das aktuelle Passwort stimmt nicht.',
    selfDelete: 'Das eigene Konto kann man nicht selbst löschen.',
    invalidUsername: 'Benutzername: 2–40 Zeichen, nur Buchstaben, Ziffern und . _ - @ (am Anfang ein Buchstabe oder eine Ziffer).',
    passwordTooShort: 'Das Passwort braucht mindestens {min} Zeichen.',
    passwordTooLong: 'Das Passwort darf höchstens {max} Zeichen haben.',
    usernameTaken: 'Diesen Benutzernamen gibt es schon.',
    lastAdmin: 'Das ist das einzige Verwaltungskonto – es muss mindestens eines bleiben.',
    // teacher
    feedbackNotFound: 'Rückmeldung nicht gefunden.',
    directiveNotFound: 'Vorgabe nicht gefunden.',
    noteNotFound: 'Notiz nicht gefunden.',
    messageMissing: 'Die Nachricht fehlt.',
    checkpointEmpty: 'Es ist noch keine Aufgabe der Standortbestimmung gespielt.',
    checkpointNothing: 'Für eine Standortbestimmung gibt es noch nichts zu prüfen – erst ein Stück sauber spielen.',
    checkpointTaskSightread: 'Eine Zeile Blattspiel',
    checkpointTaskReading: 'Eine Runde Notenlesen',
    teacherDisabled: 'Der Lehrer ist nicht eingerichtet. Die App funktioniert auch ohne ihn – der Tagesplan wird dann automatisch erstellt.',
    teacherRateLimit: 'Der Lehrer ist gerade nicht verfügbar: Das Nutzungslimit ist erreicht. Bitte später noch einmal versuchen – dein Plan und alle Übungen funktionieren weiter.',
    teacherAuth: 'Der Lehrer konnte sich nicht anmelden. Wahrscheinlich ist das Token abgelaufen – bitte Token erneuern (claude setup-token) und im Deployment hinterlegen.',
    teacherBilling: 'Der Lehrer ist gerade nicht verfügbar: Das Konto hat kein Guthaben oder die Abrechnung ist gesperrt.',
    teacherTimeout: 'Der Lehrer hat zu lange gebraucht und wurde abgebrochen. Bitte noch einmal versuchen.',
    teacherUnavailable: 'Der Lehrer ist gerade nicht erreichbar. Bitte später noch einmal versuchen.',
    teacherBusy: 'Der Lehrer ist gerade beschäftigt – er antwortet noch auf die vorige Anfrage oder schreibt eine Auswertung. Bitte gleich noch einmal versuchen.',
    teacherStepLimit: '_(Der Lehrer hat das Schrittlimit erreicht – die Antwort ist möglicherweise unvollständig.)_',
    autoRateLimit: 'Das Nutzungslimit war erreicht – die Rückmeldung kam deshalb aus der automatischen Auswertung.',
    autoAuth: 'Der Lehrer konnte sich nicht anmelden (Token abgelaufen?) – die Rückmeldung kam deshalb aus der automatischen Auswertung.',
    autoBilling: 'Das Konto des Lehrers ist gesperrt oder ohne Guthaben – die Rückmeldung kam deshalb aus der automatischen Auswertung.',
    autoTimeout: 'Der Lehrer hat zu lange gebraucht – die Rückmeldung kam deshalb aus der automatischen Auswertung.',
    autoUnavailable: 'Der Lehrer war nicht erreichbar – die Rückmeldung kam deshalb aus der automatischen Auswertung.',
    autoFailed: 'Die automatische Auswertung ist fehlgeschlagen.',
    autoRetry: 'Der Lehrer war gerade nicht erreichbar – er versucht es gleich noch einmal.',
    autoRetryRateLimit: 'Das Nutzungslimit ist erreicht – der Lehrer versucht es später noch einmal.',
    kindEvaluation: 'Session auswerten',
    kindWeekly: 'Wochenrückblick',
    threadEarlier: 'Bisheriger Verlauf',
    threadNew: 'Neues Gespräch',
    threadNotFound: 'Gespräch nicht gefunden.',
    threadBusy: 'Der Lehrer antwortet in diesem Chat noch. Halte die Antwort an und lösche ihn dann.',
    runNotFound: 'Anfrage an den Lehrer nicht gefunden.',
    runInterrupted: 'Die Antwort wurde unterbrochen, weil der Server neu gestartet ist. Bitte schick die Nachricht noch einmal.',
    runStopped: 'Gestoppt.',
    teacherQueueFull: 'Es warten schon mehrere Nachrichten auf den Lehrer. Bitte warte, bis er sie beantwortet hat.',
    attachmentInvalid: 'Das Bild gibt es nicht (mehr) oder es wurde schon mit einer anderen Nachricht gesendet.',
    attachmentTooMany: 'Höchstens 4 Bilder pro Nachricht.',
    attachmentType: 'Nur Bilder im Format PNG, JPEG, WebP oder GIF.',
    attachmentTooLarge: 'Das Bild ist zu groß (höchstens 3,7 MB).',
    attachmentNotFound: 'Bild nicht gefunden.',
    modelNotAllowed: 'Dieses Modell steht nicht zur Auswahl.',
    fromTeacher: 'Vorgabe des Lehrers: {reason}',
    lockedDrillPlanned: 'Eigentlich noch gesperrt – der Lehrer plant es trotzdem: {reason}',
    // operator CLI
    cliUsage: `Tastentier – Benutzerverwaltung (AUTH_MODE=local), braucht DATABASE_URL

  user list                              alle Konten anzeigen
  user add <name> [--admin] [--generate] Konto anlegen (fragt nach dem Passwort oder liest es von stdin)
  user passwd <name> [--generate]        Passwort neu setzen (meldet das Konto überall ab)
  user delete <name>                     Konto samt Übedaten löschen

  --generate   zufälliges Passwort erzeugen und ausgeben
  --admin      Konto darf andere Konten verwalten`,
    cliNewPassword: 'Neues Passwort: ',
    cliRepeatPassword: 'Passwort wiederholen: ',
    cliPasswordMismatch: 'Die Passwörter stimmen nicht überein.',
    cliUnknownOption: 'Unbekannte Option: {options}',
    cliUnknownCommand: 'Unbekannter Befehl.',
    cliUnknownUserCommand: 'Unbekannter Befehl: user {cmd}',
    cliNoAccounts: 'Noch keine Konten.',
    cliAccountCreated: 'Konto „{name}“ angelegt{admin}.',
    cliAdminSuffix: ' (Verwaltungskonto)',
    cliPassword: 'Passwort: {password}',
    cliNoAccount: 'Kein Konto „{name}“.',
    cliPasswordSet: 'Passwort für „{name}“ gesetzt; alle Sitzungen des Kontos wurden beendet.',
    cliAccountDeleted: 'Konto „{name}“ samt Übedaten gelöscht.',
    cliError: 'Fehler: {message}',
    cliDatabaseUrlMissing: 'DATABASE_URL ist nicht gesetzt.',
    cliAborted: 'abgebrochen',
  },
  en: {
    invalidInput: 'Invalid input.',
    invalidRequest: 'Invalid request.',
    internalError: 'Internal error.',
    unknownEndpoint: 'Unknown endpoint.',
    notFound: 'Not found.',
    userNotFound: 'User not found.',
    unknownScore: 'Unknown piece.',
    scoreNotFound: 'Piece not found.',
    attemptNotFound: 'Attempt not found.',
    lessonNotFound: 'Lesson not found.',
    tooManyScores: 'Too many pieces of your own (500 at most).',
    tooManyTitles: 'There are already too many pieces with this title.',
    unknownMilestone: 'Unknown milestone “{id}”.',
    noPlanForDay: 'There is no plan for this day.',
    planItemNotFound: 'Plan item not found.',
    invalidMeasureRange: 'Invalid range of bars.',
    learnSummaryMissing: 'The summary is missing for learn mode.',
    noProgressYet: 'There is no progress for this piece yet.',
    licenseTeacher: 'Exercise written by the teacher',
    licenseOwn: 'Own piece',
    compareReadingSpeed: 'Reading speed (response time)',
    compareTiming: 'Timing in play mode',
    compareCleanRuns: 'Clean runs per week',
    comparePracticeTime: 'Practice time per week',
    csrf: 'Request rejected (missing JSON content type).',
    notLoggedIn: 'Not signed in.',
    tooManyFailures: (p) => `Too many failed attempts. Please try again in ${plural('en', Number(p.minutes), { one: '{n} minute', other: '{n} minutes' })}.`,
    invalidCredentials: 'User name or password is wrong.',
    setupDone: 'The setup is already complete. Please sign in.',
    signupDisabled: 'Sign-up is not enabled on this server.',
    setupRequired: 'The first account has to be set up first.',
    localOnly: 'Only possible with a local account.',
    adminOnly: 'Only an administrator account may do this.',
    currentPasswordWrong: 'The current password is wrong.',
    selfDelete: 'You cannot delete your own account.',
    invalidUsername: 'User name: 2–40 characters, only letters, digits and . _ - @ (starting with a letter or a digit).',
    passwordTooShort: 'The password needs at least {min} characters.',
    passwordTooLong: 'The password may have at most {max} characters.',
    usernameTaken: 'This user name already exists.',
    lastAdmin: 'This is the only administrator account – at least one has to remain.',
    feedbackNotFound: 'Feedback not found.',
    directiveNotFound: 'Directive not found.',
    noteNotFound: 'Note not found.',
    messageMissing: 'The message is missing.',
    checkpointEmpty: 'No task of the checkpoint has been played yet.',
    checkpointNothing: 'There is nothing to check yet for a checkpoint – play a piece cleanly first.',
    checkpointTaskSightread: 'One line of sight-reading',
    checkpointTaskReading: 'One round of note reading',
    teacherDisabled: 'The teacher is not set up. The app works without it too – the daily plan is then created automatically.',
    teacherRateLimit: 'The teacher is not available right now: the usage limit has been reached. Please try again later – your plan and all exercises keep working.',
    teacherAuth: 'The teacher could not sign in. The token has probably expired – please renew it (claude setup-token) and store it in the deployment.',
    teacherBilling: 'The teacher is not available right now: the account has no credit or billing is blocked.',
    teacherTimeout: 'The teacher took too long and was stopped. Please try again.',
    teacherUnavailable: 'The teacher cannot be reached right now. Please try again later.',
    teacherBusy: 'The teacher is busy right now – still answering the previous request or writing a review. Please try again in a moment.',
    teacherStepLimit: '_(The teacher reached the step limit – the answer may be incomplete.)_',
    autoRateLimit: 'The usage limit had been reached – so the feedback came from the automatic review.',
    autoAuth: 'The teacher could not sign in (token expired?) – so the feedback came from the automatic review.',
    autoBilling: 'The teacher’s account is blocked or has no credit – so the feedback came from the automatic review.',
    autoTimeout: 'The teacher took too long – so the feedback came from the automatic review.',
    autoUnavailable: 'The teacher could not be reached – so the feedback came from the automatic review.',
    autoFailed: 'The automatic review failed.',
    autoRetry: 'The teacher could not be reached just now – it will try again shortly.',
    autoRetryRateLimit: 'The usage limit has been reached – the teacher will try again later.',
    kindEvaluation: 'Review my session',
    kindWeekly: 'Weekly review',
    threadEarlier: 'Earlier chat',
    threadNew: 'New chat',
    threadNotFound: 'Chat not found.',
    threadBusy: 'The teacher is still answering in this chat. Stop the answer, then delete it.',
    runNotFound: 'Request to the teacher not found.',
    runInterrupted: 'The answer was interrupted because the server restarted. Please send your message again.',
    runStopped: 'Stopped.',
    teacherQueueFull: 'Several messages are already waiting for the teacher. Please wait until it has answered them.',
    attachmentInvalid: 'The image does not exist (any more) or was already sent with another message.',
    attachmentTooMany: 'At most 4 images per message.',
    attachmentType: 'Only images in PNG, JPEG, WebP or GIF format.',
    attachmentTooLarge: 'The image is too large (3.7 MB at most).',
    attachmentNotFound: 'Image not found.',
    modelNotAllowed: 'This model is not available.',
    fromTeacher: 'From your teacher: {reason}',
    lockedDrillPlanned: 'Actually still locked – your teacher plans it anyway: {reason}',
    cliUsage: `Tastentier – user management (AUTH_MODE=local), needs DATABASE_URL

  user list                              show all accounts
  user add <name> [--admin] [--generate] create an account (asks for the password or reads it from stdin)
  user passwd <name> [--generate]        set a new password (signs the account out everywhere)
  user delete <name>                     delete an account together with its practice data

  --generate   generate a random password and print it
  --admin      the account may manage other accounts`,
    cliNewPassword: 'New password: ',
    cliRepeatPassword: 'Repeat password: ',
    cliPasswordMismatch: 'The passwords do not match.',
    cliUnknownOption: 'Unknown option: {options}',
    cliUnknownCommand: 'Unknown command.',
    cliUnknownUserCommand: 'Unknown command: user {cmd}',
    cliNoAccounts: 'No accounts yet.',
    cliAccountCreated: 'Account “{name}” created{admin}.',
    cliAdminSuffix: ' (administrator)',
    cliPassword: 'Password: {password}',
    cliNoAccount: 'No account “{name}”.',
    cliPasswordSet: 'Password for “{name}” set; all sessions of the account were ended.',
    cliAccountDeleted: 'Account “{name}” deleted together with its practice data.',
    cliError: 'Error: {message}',
    cliDatabaseUrlMissing: 'DATABASE_URL is not set.',
    cliAborted: 'aborted',
  },
});

export type ServerMsgKey = keyof typeof serverMsg.de;

/** A server text in `lang`. */
export function serverText(lang: Lang, key: ServerMsgKey, params?: Params): string {
  return translator(serverMsg, lang)(key, params);
}

/**
 * Language of a request: the language stored in the user's settings, else the best match of the
 * `Accept-Language` header, else DEFAULT_LANG.
 */
export function requestLang(settingsLanguage: Lang | null | undefined, acceptLanguage: string | string[] | undefined): Lang {
  if (settingsLanguage) return settingsLanguage;
  const header = Array.isArray(acceptLanguage) ? acceptLanguage.join(',') : acceptLanguage;
  return header ? acceptedLang(header) : DEFAULT_LANG;
}

/** Best supported language of an Accept-Language header, honouring q-values ("de;q=0.5, en" → en). */
export function acceptedLang(header: string): Lang {
  const tags = header
    .split(',')
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      const weight = q === undefined ? 1 : Number(q.slice(2));
      return { tag: tag.trim(), weight: Number.isFinite(weight) ? weight : 0, i };
    })
    .filter((t) => t.tag && t.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.i - b.i);
  return pickLang(tags.map((t) => t.tag));
}

/** Language of the operator CLI: TASTENTIER_LANG, else the locale of the shell (LC_ALL, LC_MESSAGES, LANG), else DEFAULT_LANG. */
export function cliLang(env: Record<string, string | undefined> = process.env): Lang {
  for (const name of ['TASTENTIER_LANG', 'LC_ALL', 'LC_MESSAGES', 'LANG']) {
    const base = env[name]?.toLowerCase().split(/[_.@-]/)[0];
    if (base === 'de' || base === 'en') return base;
  }
  return DEFAULT_LANG;
}
