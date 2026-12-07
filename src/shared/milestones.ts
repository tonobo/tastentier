// Musical milestones. The mascot grows with milestones, never with minutes.

import type { Lang } from './i18n/core.js';
import { CURRICULUM_SCORES, LESSONS, SCALE_2_OCT_ID, SCALE_SCORE_ID, UNITS } from './curriculum/index.js';
import { ladderComplete, type PieceProgress } from './progress.js';
import { handsOf } from './score.js';

export interface MilestoneDef {
  id: string;
  title: string;
  description: string;
  /** only the teacher can award these (things MIDI cannot verify) */
  teacherOnly?: boolean;
}

export const MILESTONES: MilestoneDef[] = [
  { id: 'erster-ton', title: 'Erster Ton', description: 'Die erste Übung gespielt.' },
  { id: 'erster-stern', title: 'Erster Stern', description: 'Die Töne eines Stücks sitzen: fehlerarm im Lernmodus, fast ohne Tastenhinweise.' },
  { id: 'erster-sauberer-durchlauf', title: 'Sauber im Takt', description: 'Der erste saubere Durchlauf mit Metronom.' },
  { id: 'beide-haende', title: 'Erstes Stück mit beiden Händen', description: 'Ein zweihändiges Stück mit zwei Sternen: die 80-%-Stufe der Tempo-Leiter geschafft.' },
  { id: 'zieltempo', title: 'Im Zieltempo', description: 'Drei Sterne: die ganze Tempo-Leiter geschafft und an einem zweiten Tag sauber im Zieltempo bestätigt.' },
  { id: 'tempo-leiter', title: 'Leiter erklommen', description: 'Eine Tempo-Leiter vollständig geschafft (3 saubere Durchläufe bei 100 %).' },
  { id: 'lesen-25', title: '25 Noten in Folge', description: '25 Noten hintereinander richtig gelesen.' },
  { id: 'lesen-100', title: '100 Noten in Folge', description: '100 Noten hintereinander richtig gelesen.' },
  { id: 'bassschluessel', title: 'Beide Schlüssel', description: 'Violin- und Bassschlüssel im Notenlese-Trainer freigeschaltet und gelernt.' },
  { id: 'rhythmus-sicher', title: 'Rhythmus sitzt', description: 'Eine Rhythmus-Übung ohne Fehler und fast durchweg „gut“ geklopft.' },
  { id: 'erstes-akkordlied', title: 'Erstes Lied mit Akkorden', description: 'Ein Lied mit Akkordbegleitung mit zwei Sternen (80-%-Stufe geschafft).' },
  { id: 'drei-akkorde', title: 'Drei Hauptakkorde', description: 'Ein Lied mit C, F und G7 sauber begleitet.' },
  { id: 'dynamik', title: 'Laut und leise', description: 'In der Echo-Übung waren die leisen Stellen deutlich leiser als die lauten.' },
  { id: 'c-dur-tonleiter', title: 'C-Dur-Tonleiter', description: 'C-Dur mit beiden Händen: die 80-%-Stufe der Tempo-Leiter geschafft.' },
  { id: 'c-dur-2-oktaven', title: 'C-Dur über zwei Oktaven', description: 'C-Dur-Tonleiter über zwei Oktaven sauber gespielt.' },
  { id: 'fuenf-stuecke', title: 'Fünf Stücke', description: 'Fünf Stücke mit mindestens zwei Sternen.' },
  { id: 'zehn-stuecke', title: 'Kleines Repertoire', description: 'Zehn Stücke mit mindestens zwei Sternen.' },
  { id: 'wochenziel', title: 'Erste volle Woche', description: 'Das Wochenziel zum ersten Mal erreicht.' },
  { id: 'vier-wochen', title: 'Vier Wochen dabei', description: 'Vier Wochen in Folge das Wochenziel erreicht.' },
  { id: 'kalibriert', title: 'Gut eingestellt', description: 'Die Latenz kalibriert.' },
  { id: 'eigenes-stueck', title: 'Eigenes Stück', description: 'Ein eigenes Stück im Textformat angelegt.' },
  { id: 'boss', title: 'Herausforderung gemeistert', description: 'Das selbst gewählte Herausforderungs-Stück mit drei Sternen.' },
  { id: 'grundlagen', title: 'Grundlagen geschafft', description: 'Alle Lektionen der Einheiten 1–4 abgeschlossen.' },
  { id: 'drei-monate', title: 'Fundament gelegt', description: 'Alle Lektionen der Einheiten 1–8 abgeschlossen.' },
  { id: 'lockere-hand', title: 'Lockere Hand', description: 'Vom Lehrer vergeben: spielt nach eigener Auskunft entspannt und schmerzfrei.', teacherOnly: true },
  { id: 'ohne-bildschirm', title: 'Vom Papier gespielt', description: 'Vom Lehrer vergeben: ein Stück von gedruckten Noten ohne App gespielt.', teacherOnly: true },
  { id: 'vorgespielt', title: 'Vorgespielt', description: 'Vom Lehrer vergeben: jemandem ein Stück vorgespielt.', teacherOnly: true },
];

/** English titles and descriptions; German lives in MILESTONES (the reference, with the ids). */
const MILESTONES_EN: Record<string, { title: string; description: string }> = {
  'erster-ton': { title: 'First note', description: 'Played the first exercise.' },
  'erster-stern': { title: 'First star', description: 'The notes of a piece are secure: few mistakes in learn mode, almost without key hints.' },
  'erster-sauberer-durchlauf': { title: 'Clean and in time', description: 'The first clean run with the metronome.' },
  'beide-haende': { title: 'First piece with both hands', description: 'A two-handed piece with two stars: the 80% step of the tempo ladder completed.' },
  zieltempo: { title: 'At target tempo', description: 'Three stars: the whole tempo ladder completed and confirmed with a clean run at target tempo on a second day.' },
  'tempo-leiter': { title: 'Ladder climbed', description: 'A tempo ladder completed in full (3 clean runs at 100%).' },
  'lesen-25': { title: '25 notes in a row', description: 'Read 25 notes in a row correctly.' },
  'lesen-100': { title: '100 notes in a row', description: 'Read 100 notes in a row correctly.' },
  bassschluessel: { title: 'Both clefs', description: 'Treble and bass clef unlocked and learned in the note-reading trainer.' },
  'rhythmus-sicher': { title: 'Rhythm is solid', description: 'Tapped a rhythm exercise without mistakes and almost entirely “good”.' },
  'erstes-akkordlied': { title: 'First song with chords', description: 'A song with chord accompaniment with two stars (80% step completed).' },
  'drei-akkorde': { title: 'Three primary chords', description: 'Accompanied a song with C, F and G7 cleanly.' },
  dynamik: { title: 'Loud and soft', description: 'In the echo exercise the soft passages were clearly softer than the loud ones.' },
  'c-dur-tonleiter': { title: 'C major scale', description: 'C major with both hands: the 80% step of the tempo ladder completed.' },
  'c-dur-2-oktaven': { title: 'C major over two octaves', description: 'Played the C major scale over two octaves cleanly.' },
  'fuenf-stuecke': { title: 'Five pieces', description: 'Five pieces with at least two stars.' },
  'zehn-stuecke': { title: 'A small repertoire', description: 'Ten pieces with at least two stars.' },
  wochenziel: { title: 'First full week', description: 'Reached the weekly goal for the first time.' },
  'vier-wochen': { title: 'Four weeks in', description: 'Reached the weekly goal four weeks in a row.' },
  kalibriert: { title: 'Well tuned in', description: 'Calibrated the latency.' },
  'eigenes-stueck': { title: 'Your own piece', description: 'Created a piece of your own in the text format.' },
  boss: { title: 'Challenge mastered', description: 'Your self-chosen challenge piece with three stars.' },
  grundlagen: { title: 'Basics done', description: 'Completed all lessons of units 1–4.' },
  'drei-monate': { title: 'Foundation laid', description: 'Completed all lessons of units 1–8.' },
  'lockere-hand': { title: 'Relaxed hand', description: 'Awarded by the teacher: plays relaxed and without pain, by their own account.' },
  'ohne-bildschirm': { title: 'Played from paper', description: 'Awarded by the teacher: played a piece from printed music without the app.' },
  vorgespielt: { title: 'Performed', description: 'Awarded by the teacher: played a piece for someone.' },
};

export const MILESTONE_IDS = MILESTONES.map((m) => m.id);

/**
 * A milestone by id. The database stores only the id, so the texts follow `lang` whenever they are read
 * (default German, the reference).
 */
export function getMilestone(id: string, lang: Lang = 'de'): MilestoneDef | undefined {
  const m = MILESTONES.find((x) => x.id === id);
  if (!m || lang === 'de') return m;
  return { ...m, ...(MILESTONES_EN[id] ?? {}) };
}

/** All milestones with their texts in `lang`. */
export function milestones(lang: Lang = 'de'): MilestoneDef[] {
  return MILESTONES.map((m) => getMilestone(m.id, lang)!);
}

export interface MilestoneSnapshot {
  attempts: number;
  pieces: Record<string, PieceProgress>;
  completedLessons: string[];
  readingBestStreak: number;
  readingLearnedTreble: number;
  readingLearnedBass: number;
  rhythmClean: boolean;
  dynamicsShown: boolean;
  weekGoalMet: boolean;
  weekStreak: number;
  calibrated: boolean;
  customScores: number;
  bossId: string | null;
}

/** Which milestones are earned according to the data (pure, idempotent). */
export function earnedMilestones(s: MilestoneSnapshot): string[] {
  const out: string[] = [];
  const pieces = Object.entries(s.pieces);
  const stars = (min: number) => pieces.filter(([, p]) => p.stars >= min);
  const info = (id: string) => CURRICULUM_SCORES.get(id);

  if (s.attempts > 0) out.push('erster-ton');
  if (stars(1).length > 0) out.push('erster-stern');
  if (pieces.some(([, p]) => p.cleanRuns > 0)) out.push('erster-sauberer-durchlauf');
  if (stars(2).some(([id]) => { const c = info(id); return c ? handsOf(c.score).length === 2 : false; })) out.push('beide-haende');
  if (stars(3).length > 0) out.push('zieltempo');
  if (pieces.some(([, p]) => ladderComplete(p))) out.push('tempo-leiter');
  if (s.readingBestStreak >= 25) out.push('lesen-25');
  if (s.readingBestStreak >= 100) out.push('lesen-100');
  if (s.readingLearnedTreble >= 5 && s.readingLearnedBass >= 5) out.push('bassschluessel');
  if (s.rhythmClean) out.push('rhythmus-sicher');
  const chordSongs = stars(2).filter(([id]) => { const c = info(id); return !!c && c.kind === 'stueck' && !!c.score.chords?.length; });
  if (chordSongs.length > 0) out.push('erstes-akkordlied');
  if (chordSongs.some(([id]) => new Set(info(id)!.score.chords!.map((c) => c.symbol)).size >= 3)) out.push('drei-akkorde');
  if (s.dynamicsShown) out.push('dynamik');
  if ((s.pieces[SCALE_SCORE_ID]?.stars ?? 0) >= 2) out.push('c-dur-tonleiter');
  if ((s.pieces[SCALE_2_OCT_ID]?.cleanRuns ?? 0) > 0) out.push('c-dur-2-oktaven');
  if (stars(2).length >= 5) out.push('fuenf-stuecke');
  if (stars(2).length >= 10) out.push('zehn-stuecke');
  if (s.weekGoalMet || s.weekStreak >= 1) out.push('wochenziel');
  if (s.weekStreak >= 4) out.push('vier-wochen');
  if (s.calibrated) out.push('kalibriert');
  if (s.customScores > 0) out.push('eigenes-stueck');
  if (s.bossId && (s.pieces[s.bossId]?.stars ?? 0) >= 3) out.push('boss');
  const done = new Set(s.completedLessons);
  const unitsDone = (to: number) => UNITS.filter((u) => u.n <= to).every((u) => u.lessons.every((l) => done.has(l.id)));
  if (LESSONS.length > 0 && unitsDone(4)) out.push('grundlagen');
  if (LESSONS.length > 0 && unitsDone(8)) out.push('drei-monate');
  return out;
}

// ---------------------------------------------------------------- mascot

export interface MascotStage {
  stage: number;
  name: string;
  /** milestones needed to reach this stage */
  at: number;
  accessory: string;
}

export const MASCOT_STAGES: MascotStage[] = [
  { stage: 0, name: 'Tastentierchen', at: 0, accessory: 'noch ganz klein' },
  { stage: 1, name: 'Neugieriges Tastentier', at: 2, accessory: 'mit Schleife' },
  { stage: 2, name: 'Fleißiges Tastentier', at: 5, accessory: 'mit Notenheft' },
  { stage: 3, name: 'Musikalisches Tastentier', at: 9, accessory: 'mit Schal' },
  { stage: 4, name: 'Konzert-Tastentier', at: 14, accessory: 'mit Zylinder' },
  { stage: 5, name: 'Meister-Tastentier', at: 20, accessory: 'mit Stern' },
];

const MASCOT_STAGES_EN: { name: string; accessory: string }[] = [
  { name: 'Little Tastentier', accessory: 'still tiny' },
  { name: 'Curious Tastentier', accessory: 'with a bow' },
  { name: 'Diligent Tastentier', accessory: 'with a music book' },
  { name: 'Musical Tastentier', accessory: 'with a scarf' },
  { name: 'Concert Tastentier', accessory: 'with a top hat' },
  { name: 'Master Tastentier', accessory: 'with a star' },
];

/** The mascot stages with name and accessory in `lang`. */
export function mascotStages(lang: Lang = 'de'): MascotStage[] {
  return lang === 'de' ? MASCOT_STAGES : MASCOT_STAGES.map((s) => ({ ...s, ...MASCOT_STAGES_EN[s.stage] }));
}

export function mascotStage(milestoneCount: number, lang: Lang = 'de'): { stage: MascotStage; next: MascotStage | null; toNext: number } {
  const stages = mascotStages(lang);
  let cur = stages[0];
  for (const s of stages) if (milestoneCount >= s.at) cur = s;
  const next = stages[cur.stage + 1] ?? null;
  return { stage: cur, next, toNext: next ? next.at - milestoneCount : 0 };
}
