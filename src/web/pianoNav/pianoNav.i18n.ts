// Texts of the piano navigation overlay (src/web/pianoNav). Key names come from shared/music (H or B).
import { defineMessages } from '../../shared/i18n/core';

export const pianoNavMsg = defineMessages({
  de: {
    title: 'Steuern über die Klaviatur',
    goTitle: 'Gehe zu …',
    anyOctave: 'Jede Oktave zählt.',
    main: 'Hauptknopf: {label}',
    noMain: 'Hier gibt es gerade keinen Hauptknopf',
    focused: 'Drücken: {label}',
    back: 'Zurück',
    today: 'Heute',
    go: 'Gehe zu …',
    focusPrev: 'Knopf davor',
    focusNext: 'nächster Knopf',
    closeHint: 'Schließen: Esc, {leader} noch einmal oder {s} s warten',
    secondsLeft: 'noch {s} s',
    keysAria: 'Tasten der Befehle in einer Oktave',
  },
  en: {
    title: 'Control from the piano keys',
    goTitle: 'Go to …',
    anyOctave: 'Any octave works.',
    main: 'Main button: {label}',
    noMain: 'There is no main button here right now',
    focused: 'Press: {label}',
    back: 'Back',
    today: 'Today',
    go: 'Go to …',
    focusPrev: 'previous button',
    focusNext: 'next button',
    closeHint: 'Close: Esc, {leader} again or wait {s} s',
    secondsLeft: '{s} s left',
    keysAria: 'Keys of the commands in one octave',
  },
});
