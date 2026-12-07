// Texts of the login, first-run setup and signup pages. They render before the settings are loaded, so they
// follow the browser's language (or the one chosen on this page).
import { defineMessages } from '../shared/i18n/core';

export const authMsg = defineMessages({
  de: {
    failed: 'Das hat nicht geklappt. Bitte noch einmal versuchen.',
    passwordMismatch: 'Die beiden Passwörter stimmen nicht überein.',
    titleSetup: 'Erstes Konto anlegen',
    titleSignup: 'Konto anlegen',
    titleLogin: 'Anmelden',
    setupIntro: 'Willkommen! Auf diesem Server gibt es noch kein Konto. Das erste Konto darf später weitere Benutzer anlegen.',
    signupIntro: 'Jedes Konto hat seinen eigenen Lernstand.',
    username: 'Benutzername',
    password: 'Passwort',
    passwordMin: 'Mindestens 8 Zeichen.',
    passwordRepeat: 'Passwort wiederholen',
    createAccount: 'Konto anlegen',
    logIn: 'Anmelden',
    noAccountYet: 'Noch kein Konto?',
    haveAccount: 'Schon ein Konto?',
    language: 'Sprache',
    loading: 'Lädt',
  },
  en: {
    failed: 'That did not work. Please try again.',
    passwordMismatch: 'The two passwords do not match.',
    titleSetup: 'Create the first account',
    titleSignup: 'Create account',
    titleLogin: 'Sign in',
    setupIntro: 'Welcome! There is no account on this server yet. The first account can add more users later.',
    signupIntro: 'Every account has its own learning progress.',
    username: 'Username',
    password: 'Password',
    passwordMin: 'At least 8 characters.',
    passwordRepeat: 'Repeat password',
    createAccount: 'Create account',
    logIn: 'Sign in',
    noAccountYet: 'No account yet?',
    haveAccount: 'Already have an account?',
    language: 'Language',
    loading: 'Loading',
  },
});
