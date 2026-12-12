import type { Lang } from './i18n/core.js';
import type { HandTone } from './handTones.js';
import type { NoteNaming } from './music.js';

export interface Settings {
  /** UI and teacher language; null = not chosen yet (the browser saves its language on first load) */
  language: Lang | null;
  naming: NoteNaming;
  /** planned practice time per day in minutes */
  dailyMinutes: number;
  /** practice days per week needed for the weekly streak */
  weeklyGoal: number;
  /** measured input latency in ms, subtracted when scoring */
  latencyMs: number;
  calibratedAt: string | null;
  /** where playback and metronome go */
  output: 'audio' | 'midi';
  midiOutChannel: number;
  metronomeVolume: number;
  /** self-chosen challenge piece */
  bossId: string | null;
  /** write the weekly letter automatically on the first visit of a week */
  autoWeekly: boolean;
  /** review every session automatically once it has ended (teacher, or rule-based without one) */
  autoReview: boolean;
  /** free text for the teacher: what the learner wants to achieve */
  goals: string;
  /** how the app greets the learner; the login token often carries no name */
  name: string;
  /** instrument profile: lowest and highest key as MIDI pitch (88 keys: 21–108) */
  instrumentLow: number;
  instrumentHigh: number;
  /** does the instrument send touch? 'auto' follows `velocityDetected` */
  velocityMode: 'auto' | 'on' | 'off';
  /** what the app saw in the played data: null until enough notes arrived */
  velocityDetected: 'sensitive' | 'fixed' | null;
  /**
   * Sustain pedal in play mode: 'auto' = the pedal marks count in a run that contains pedal messages (a keyboard
   * without a pedal never sends any), 'on' = a pedal is connected, the marks always count, 'off' = never evaluated.
   */
  pedalMode: 'auto' | 'on' | 'off';
  /** how lively the mascot is: every move, faces and poses only, or a still picture */
  mascotMotion: 'full' | 'reduced' | 'off';
  /** the first-run welcome on the start page was finished or put aside */
  welcomeDone: boolean;
  /** learn mode and the simulation draw the hands on the on-screen keyboard (finger on key, moves, start position) */
  showHands: boolean;
  /** skin tone of the drawn hands (shared/handTones.ts) */
  handTone: HandTone;
  /** the hands are shown in 3D above their own keyboard (web/hands3d); off or without WebGL: the 2D hands */
  hands3d: boolean;
  /** the two lowest white keys pressed together open a command mode; any key goes on after a trainer answer (web/pianoNav) */
  pianoNav: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  language: null, naming: 'de', dailyMinutes: 20, weeklyGoal: 5, latencyMs: 0, calibratedAt: null, output: 'audio', midiOutChannel: 1,
  metronomeVolume: 0.7, bossId: null, autoWeekly: true, autoReview: true, goals: '', name: '',
  instrumentLow: 21, instrumentHigh: 108, velocityMode: 'auto', velocityDetected: null, pedalMode: 'auto', mascotMotion: 'full', welcomeDone: false,
  showHands: true, handTone: 'tone3', hands3d: true, pianoNav: true,
};

export function mergeSettings(stored: unknown): Settings {
  return { ...DEFAULT_SETTINGS, ...(stored && typeof stored === 'object' ? (stored as Partial<Settings>) : {}) };
}

/** Usual keyboard sizes with the range most instruments of that size have. */
export const KEYBOARD_SIZES: { keys: number; low: number; high: number }[] = [
  { keys: 25, low: 48, high: 72 },
  { keys: 32, low: 53, high: 84 },
  { keys: 37, low: 48, high: 84 },
  { keys: 49, low: 36, high: 84 },
  { keys: 61, low: 36, high: 96 },
  { keys: 73, low: 28, high: 100 },
  { keys: 76, low: 28, high: 103 },
  { keys: 88, low: 21, high: 108 },
];

export interface InstrumentRange {
  low: number;
  high: number;
  keys: number;
}

type InstrumentFields = Pick<Settings, 'instrumentLow' | 'instrumentHigh' | 'velocityMode' | 'velocityDetected'>;

/** The key range of the learner's instrument (sane even with broken stored values). */
export function instrumentRange(s: Partial<InstrumentFields>): InstrumentRange {
  const a = Number.isFinite(s.instrumentLow) ? Math.round(s.instrumentLow!) : DEFAULT_SETTINGS.instrumentLow;
  const b = Number.isFinite(s.instrumentHigh) ? Math.round(s.instrumentHigh!) : DEFAULT_SETTINGS.instrumentHigh;
  const low = Math.max(0, Math.min(127, Math.min(a, b)));
  const high = Math.max(0, Math.min(127, Math.max(a, b)));
  return { low, high, keys: high - low + 1 };
}

/** The pitches that the instrument does not have, sorted and without duplicates. */
export function pitchesOutOfRange(pitches: Iterable<number>, range: { low: number; high: number }): number[] {
  return [...new Set(pitches)].filter((p) => p < range.low || p > range.high).sort((x, y) => x - y);
}

/** false when touch cannot be evaluated: switched off by hand, or detected as a fixed value. */
export function hasVelocity(s: Partial<InstrumentFields>): boolean {
  if (s.velocityMode === 'on') return true;
  if (s.velocityMode === 'off') return false;
  return s.velocityDetected !== 'fixed';
}

/** The manual switch for touch response: true/false when set by hand, undefined = let the played data decide. */
export function velocityOverride(s: Partial<InstrumentFields>): boolean | undefined {
  return s.velocityMode === 'on' ? true : s.velocityMode === 'off' ? false : undefined;
}

export interface UserStats {
  readingStreak: number;
  readingBestStreak: number;
  /** highest note-reading stage ever reached; stages never close again */
  readingStage: number;
  /** highest rhythm level reached by practice (lesson gating is applied on top, see shared/gating.ts) */
  rhythmLevel: number;
  /** = rhythmCleanPatterns.length */
  rhythmCleanAtLevel: number;
  /** signatures of the different patterns tapped cleanly at first sight on the current level */
  rhythmCleanPatterns: string[];
  rhythmClean: boolean;
  dynamicsShown: boolean;
  lastWeeklyReview: string | null;
}

export const DEFAULT_STATS: UserStats = {
  readingStreak: 0, readingBestStreak: 0, readingStage: 0, rhythmLevel: 0, rhythmCleanAtLevel: 0, rhythmCleanPatterns: [], rhythmClean: false, dynamicsShown: false, lastWeeklyReview: null,
};

export function mergeStats(stored: unknown): UserStats {
  return { ...DEFAULT_STATS, ...(stored && typeof stored === 'object' ? (stored as Partial<UserStats>) : {}) };
}

export type TeacherMode = 'api-key' | 'abo' | 'lokal' | 'aus';
