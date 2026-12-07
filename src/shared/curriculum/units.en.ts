// English texts of the curriculum: unit titles here, lesson texts in units-a.en.ts, units-b.en.ts and units-c.en.ts.
// Everything is keyed by the ids of the German reference data (units-*.ts); see units.ts for how it is attached.

import type { LessonEnDef } from './build.js';
import type { Unit } from './types.js';
import { LESSONS_A_EN } from './units-a.en.js';
import { LESSONS_B_EN } from './units-b.en.js';
import { LESSONS_C_EN } from './units-c.en.js';

export const LESSONS_EN: Record<string, LessonEnDef> = { ...LESSONS_A_EN, ...LESSONS_B_EN, ...LESSONS_C_EN };

export const UNITS_EN: Record<string, NonNullable<Unit['en']>> = {
  u1: { title: 'Keyboard & pulse', period: 'Week 1', summary: 'Settling in: sit comfortably, find your way around the keyboard, play a first piece and keep a steady pulse.' },
  u2: { title: 'C position, right hand', period: 'Weeks 2–3', summary: 'Read the first five notes in the treble clef – through landmark notes and distances, not mnemonics – and play your first songs from notation.' },
  u3: { title: 'C position, left hand', period: 'Weeks 4–5', summary: 'Read the bass clef, give the left hand melodies of its own and use both hands in turn.' },
  u4: { title: 'Both hands', period: 'Weeks 6–8', summary: 'Both hands play at the same time: first as a mirror image, then a melody with its root note. Plus eighth notes, rests, three-four time and the tie.' },
  u5: { title: 'New positions, accidentals, articulation', period: 'Weeks 9–11', summary: 'The hand leaves the C position: G, D and F position, sharp, flat and natural, larger intervals – and notes become short or smoothly joined.' },
  u6: { title: 'Accompanying with chords', period: 'Weeks 12–13', summary: 'Play C, G7, F and A minor, read chord symbols and accompany songs with them – and make up a melody of your own for the first time.' },
  u7: { title: 'Dotted rhythm, upbeat, expression', period: 'Weeks 14–15', summary: 'The rhythm comes alive, songs start before beat one, the volume swells and fades – and the pedal adds colour.' },
  u8: { title: 'C major scale and A minor', period: 'Weeks 16–17', summary: 'Passing the thumb under opens up the whole octave, ledger lines widen your reading range, and A minor brings the second tone colour.' },
  u9: { title: 'Minor positions and transposing', period: 'Month 5', summary: 'The same hand shape from any note: D minor, E minor, and one piece in three keys. Plus: reading key signatures.' },
  u10: { title: 'Inversions and minor chords', period: 'Months 5–6', summary: 'Chords in all positions, the cadence in three keys, minor chords – and a sea shanty with just two chords.' },
  u11: { title: 'Scales and broken triads', period: 'Months 6–7', summary: 'G major, F major and A minor, C major over two octaves – and chords that dissolve into single notes.' },
  u12: { title: 'Independent hands', period: 'Months 7–8', summary: 'Two voices doing different things: canon, two-part playing, smooth against short, a melody over a flowing accompaniment.' },
  u13: { title: 'Lead sheets and pedal', period: 'Months 8–9', summary: 'Build an accompaniment of your own from melody and chord symbols – and connect sounds with the pedal without blurring them.' },
  u14: { title: 'Rhythm II and expression', period: 'Months 9–10', summary: 'Sixteenth notes, syncopation, six-eight time – and the signs that tell you where to go: repeats, endings, fermata.' },
  u15: { title: 'First original pieces', period: 'Months 10–11', summary: 'Music that was not written for a method book: a minuet from the Notebook for Anna Magdalena Bach, the opening of a Bach prelude, an étude.' },
  u16: { title: 'Target piece and outlook', period: 'Months 11–12', summary: 'Sight-reading as a daily habit, a target piece you really can play after one year – and an honest look at what comes after.' },
};
