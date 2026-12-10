// English texts of units 5–8 (units-b.ts), keyed by lesson id. The figures come from the German text: each
// `f(caption, …)` stands for the next ```noten / ```tastatur block there (see build.ts).

import { en, type LessonEnDef } from './build.js';

export const LESSONS_B_EN: Record<string, LessonEnDef> = {
  // ------------------------------------------------------------------ unit 5: new positions, accidentals, articulation

  'u5-g-lage': en('The G position', ['Read five notes from G4 (right hand) and from G3 (left hand)', 'Think position + distance, not finger = note', 'Get to know the notes above C5 and below bass C'], (f) => `
You already know the G position of the right hand from “Mary Had a Little Lamb” moved up. Now it gets its permanent place – and the left hand follows:

- **Right hand:** thumb on **G4** → G4 A4 B4 C5 D5.
- **Left hand:** little finger on **G3** → G3 A3 B3 C4 D4.

${f('The G position in both hands: on the left the little finger is on G3, on the right the thumb is on G4. The left index finger now rests on middle C.')}

${f('The G position in both hands. A new landmark in the right hand: the C in the third space from the bottom.')}

You know the landmark note G4. New is **C5** in the third space from the bottom – another good landmark. In the left hand the upper notes lie at the edge of the staff: B3 hangs above the top line, **C4** has its ledger line, **D4** sits on top of it.

The reading principle stays the same: find the starting note, then direction and distance.

**This is how it continues upwards and downwards** – the note-reading trainer asks for these notes next:

${f('Right hand up to the G above the top line, left hand down to the low G on the bottom line')}

**“Aura Lee”** (1861) is your first piece in the G position. The left hand stays in the C position and plays the roots C, D and G.`),

  'u5-quarte-quinte': en('Fourth and fifth', ['Recognise the fourth (two fingers left out) and the fifth (thumb to little finger)', 'Tell intervals apart by how they look on the staff'], (f) => `
Two larger skips within the five-finger position:

${f('Second and fourth look “unlike”, third and fifth look “alike”', { words: 'Second:1 | Third:1 | Fourth:1 | Fifth:1 |' })}

- **Fourth:** It spans four notes (C D E F). On the staff: line → space, but with a gap. In the hand two fingers are left out (1–4 or 2–5).
- **Fifth:** five notes (C D E F G). Line → the line after next. In the hand: thumb and little finger.

A picture to remember: second and fourth look “unlike” (line/space), third and fifth look “alike” (line/line or space/space).

The fifth C–G is the frame of the C major triad, which comes in unit 6.`),

  'u5-fis': en('Sharp, flat and natural', ['Understand what a sharp and a flat do', 'Know how long an accidental applies', 'Read the natural sign'], (f) => `
A **sharp (♯)** raises a note by a semitone – to the next key on the right, usually a black one. F becomes **F sharp (F♯)**, C becomes C sharp. You already saw sharps in the first week; now you read them.

${f('F sharp lies between F and G: the black key to the right of F', { keys: 'f\'=F g\'=G', keys2: 'fis\'=F♯' })}

Its counterpart is the **flat (♭)**: it lowers a note by a semitone, to the next key on the left. B becomes **B flat (B♭)**, E becomes E flat, A becomes A flat. (German note names are a special case here: B is called “H” there, and B flat is simply “B”.) You will play the flat in the lesson on the F position.

**How long does an accidental apply?** For this note **in this octave until the next bar line**. So within one bar it is written only once; in the next bar everything is as it was before.

If the note is to sound normal again before that, a **natural sign (♮)** stands before it. It cancels the accidental – again until the bar line.

${f('The sharp carries on through the bar. The natural sign turns F sharp back into F.')}`),

  'u5-d-lage': en('The D position and the key signature', ['Play five notes from D with F sharp', 'Read a key signature at the start of the line and keep it in mind'], (f) => `
Place the thumb of your right hand on **D4** and take the same shape as in the C position. For it to *sound* the same too, the third finger has to go onto the black key: **F sharp** instead of F.

${f('The D position: the third finger rests on F sharp')}

Because this holds for the whole piece, the sharps are not written before every note but once at the start of the line. This is the **key signature**. It applies to all bars and **all octaves**.

${f('Two sharps at the beginning: every F becomes F sharp, every C becomes C sharp. This is the key signature of D major.')}

In the D position you only need the F sharp; the C sharp stands at the front all the same because it belongs to the key. **Remember it yourself** – there is no longer a sign at the note.

You know “Mary Had a Little Lamb” from the C and the G position. In the D position it starts on F sharp.`),

  'u5-f-lage': en('The F position and the flat', ['Play five notes from F with B flat', 'Read the flat as an accidental and as a key signature'], (f) => `
In the **F position** the thumb of the right hand rests on F4. Here the **fourth** finger has to go onto a black key: **B flat**, the black key to the left of B.

${f('The F position: the fourth finger rests on B flat')}

${f('The flat before the note lowers B to B flat')}

As a key signature the flat sits on the middle line: **every B becomes B flat.** One flat at the start of the line is the key signature of F major.

${f('The F position with its key signature')}

The left hand takes the F position from F3; its thumb lands on middle C. It needs the B flat too – with the second finger.

${f('The F position in both hands. Left: little finger on F3, thumb on C4. Right: thumb on F4. Both hands have a B flat.')}

“Ode to Joy” in the F position needs the B flat in the very first bar.`),

  'u5-lagenwechsel': en('Changing position', ['Move the hand calmly from one position to the next', 'Send your eyes ahead'], (f) => `
When you change position, the whole arm moves, not just the fingers. Use the rest before it: the hand lifts slightly, the arm carries it to the new position, it lands loosely.

${f('During the rest the thumb travels from middle C to G. The “1” at the note shows the new position.')}

- Look at the target key **before** the change, not during it.
- The fingering at the first note after the change tells you the new position.
- Do not “jump” there: the movement is calm and starts in good time.`),

  'u5-stuecke': en('Six notes: the hand opens', ['Play melodies that go beyond the five-finger position', 'Tell a stretch of the hand from a change of position'], (f) => `
Some melodies need one note more than the hand has fingers. **“Twinkle, Twinkle, Little Star”** – originally the French song “Ah! vous dirai-je, maman”, on which Mozart wrote his famous variations – ranges from C4 to A4.

${f('The hand stretches: middle C with the thumb, G with the 4th finger, so that the 5th reaches A')}

This is **not a change of position** but a **stretch**: the thumb stays on C4, the hand opens between the thumb and the fourth finger. Keep your hand soft as you do it – if it feels tight, let go of the thumb and move along.

In the left hand a third root note joins in: **F**, played with the 2nd finger. C, F and G are the roots of the three most important chords in C major. In the next unit the single notes turn into whole chords.`),

  'u5-artikulation': en('Staccato and slur', ['Tell short and detached (staccato) from smoothly joined (legato) on purpose', 'Tell the slur from the tie'], (f) => `
**Articulation** tells you how notes are connected to each other. Two signs:

${f('Joined under the slur – short with a dot')}

- **Slur:** A curved line over **different** notes means *legato* – all the notes under it flow into one another, just as you have been practising since unit 2. At the end of the slur the hand lifts slightly, like taking a breath. (A reminder: if a curved line joins two notes of the *same* pitch, it is a tie.)
- **Staccato:** A dot above or below the note head means *short*. The note sounds only about half as long as it is written. The finger springs back from the key as if it were hot. The pulse does not change – the next note comes just as punctually.

In both technique exercises of this lesson the **duration** counts towards a clean run: staccato notes that stay down, and joined notes with a gap in between, stand out. After the run the app shows how many notes were too short or too long.

Tip: staccato comes from a loose wrist, not from a stiff finger.`,
    ['In staccato the wrist stays loose', 'At the end of the slur the hand lifts slightly']),

  // ------------------------------------------------------------------ unit 6: accompanying with chords

  'u6-c-dur': en('The C major triad', ['Strike three notes at the same time and evenly', 'Read the chord symbol “C”'], (f) => `
A **triad** consists of three notes a third apart. **C major:** C – E – G. In the left hand: fingers 5 – 3 – 1.

${f('C major in the left hand: every other key of the C position')}

${f('Three notes stacked, all in spaces: the “snowman” picture. Above it the chord symbol.')}

Notes that stand **one above the other** are struck at the same time. Above the staff is the **chord symbol**: a letter for the root. “C” means C major.

Technically, what matters is that all three notes sound **at exactly the same moment** and equally loud. Leave your fingers resting on the keys and press from the arm, not from single fingers. The feedback shows how even your attack was.`),

  'u6-g7': en('G7 – the neighbouring chord', ['Understand what an inversion is', 'Play G7 in close position (B–F–G)', 'Change between C and G7 without moving the hand'], (f) => `
A chord stays the same no matter which of its notes is at the bottom. C–E–G, E–G–C and G–C–E are all C major. When a note other than the root is at the bottom, this is called an **inversion**.

${f('C major three times: root position and two inversions – the same notes, stacked differently')}

Inversions are practical: you pick the one that makes the hand travel least.

The second chord, **G7**, really consists of four notes: G – B – D – F. We play a **simplified shape without the D**, right next to the C major shape: **B – F – G** (fingers 5 – 2 – 1).

${f('G7 next to C major: the thumb stays on G, the little finger slides from C down to B')}

The change C → G7:

- The thumb **stays** on G.
- Finger 3 (E) makes room, finger 2 takes F.
- The little finger slides a semitone to the left onto B.

Practise the change silently first (just finding the shape), then slowly with sound. G7 sounds tense and “wants” to go back to C – with these two chords you can already accompany hundreds of songs.

**Reading symbols:** A “7” after the letter means a four-note chord with a minor seventh. In lead sheets the flat sign is often typed as a small b: “Bb” is the chord on B flat.`),

  'u6-lieder': en('Melody in the right hand, chords in the left', ['Play a song with a chord accompaniment', 'Think ahead to the chord changes', 'Play chords on the pulse instead of as long sounds'], (f) => `
Now both come together: the right hand plays the melody, the left hand changes the chords – usually at the start of a bar.

The chord change has to be **finished before** beat “1” arrives. So: look one bar ahead to the next symbol and prepare the shape.

In “Chords on the beat” the left hand strikes on 1 and 3 and lets go in between. This gives the accompaniment movement:

${f('Chord on 1 and 3, rest on 2 and 4')}

If the changes do not work cleanly at 60 %, practise only the left hand with the metronome on the practice screen. That is not a punishment but the fastest way.

You know the **Largo** by Dvořák from unit 4 with single root notes. With full chords it sounds like a chorale.`),

  'u6-f-dur': en('Adding F major: the three primary chords', ['Play F major in close position (C–F–A)', 'Change fluently between C, F and G7'], (f) => `
The third primary chord is **F major** (F – A – C). Here too we play an inversion close by: **C – F – A** (fingers 5 – 2 – 1).

${f('F major next to C major: the little finger stays on C, the thumb moves from G up to A')}

The change C → F:

- The little finger **stays** on C.
- Finger 2 takes F, the thumb moves one note higher onto A.

${f('The three shapes side by side: one finger always stays down')}

C, F and G7 are called the **primary chords**, or degrees **I, IV and V** of the key of C major. Most folk songs, children’s songs and pop songs get by with them. With “Twinkle, Twinkle, Little Star” you play your first song with all three.`),

  'u6-symbole': en('Reading chord symbols – and the first minor chord', ['Tell major, minor and seventh chords apart by their symbol', 'Play A minor', 'Steer safely around the B/H trap'], (f) => `
Chord symbols are shorthand for the accompaniment:

| Symbol | Meaning | Notes (root position) |
|---|---|---|
| C | C major | C E G |
| F | F major | F A C |
| G | G major | G B D |
| G7 | G major with a minor seventh | G B D F |
| Am | A minor | A C E |
| Dm | D minor | D F A |

- A capital letter alone = **major**.
- A small **m** after it = **minor**.
- **7** = a minor seventh added.

Which *inversion* you play is left to you by the symbol. Rule of thumb: the one that moves the hand least.

**Playing A minor:** From the C major shape the whole hand slides two keys to the left: **A – C – E**, again with 5 – 3 – 1. A minor shares two of its three notes (C and E) with C major – that is why the two sound related, A minor just darker.

${f('C major and A minor: two notes in common, a different colour')}

The progression C – Am – F – G7 in the exercise is found in countless songs of the fifties and sixties.

**B or H?** In English and in international sheet music, B is the white key and B♭ the black key to its left. German sheet music calls the white key H and the black key B. The app shows symbols in the notation you have chosen in Settings.`),

  'u6-improvisieren': en('Make it up yourself: a melody over two chords', ['Play a melody of your own over C and G7', 'Hear which notes fit which chord'], (f) => `
This lesson has no notation to play from and no score. You only need the C position in the right hand and the two shapes C and G7 in the left.

**Here is how:**

1. The left hand plays four bars: C – C – G7 – C, each chord for a whole bar.
2. The right hand plays anything from the five notes C4 to G4 along with it. Start with a few long notes.
3. Repeat the four bars several times. Change just one small thing each time.

${f('The framework: notes that belong to the chord sound especially stable on beat one')}

**What you hear as you do it:** Over C, the notes C, E and G sound calm; D and F want to move on. Over G7 it is the other way round – D and F fit, E and C rub. At the end almost every melody finds its own way back to C.

This is not just playing around: if you improvise over chords, you learn harmony with your ear instead of your head. Two or three minutes at the end of a practice session are enough.`,
    ['Kept four bars of C – C – G7 – C going in the left hand while the right hand played freely', 'Found a melody I like and played it the same way twice']),

  // ------------------------------------------------------------------ unit 7: dotted rhythm, upbeat, expression

  'u7-punktiert': en('Dotted quarter notes', ['Count dotted quarter + eighth note securely', 'Play the famous spot in “Ode to Joy” as written'], (f) => `
You know the dot from the dotted half note: it lengthens a note by half. The **dotted quarter note** therefore lasts 1½ beats. It is almost always followed by a single eighth note that completes the second beat.

${f('The dotted quarter note sounds across beat 2; the eighth note comes on the “and” after it')}

Count “**1** (2) **and** 3 4”: the dotted quarter note starts on 1 and sounds across beat 2; the eighth note comes on the “and” after 2.

The most common mistake: the eighth note comes too early – on 2 instead of after it. Count the 2 silently without playing.

With the dotted rhythm Beethoven’s theme finally sounds the way you know it.`,
    ['Clapped the rhythm and counted “1 – 2 and 3 – 4” out loud', 'Counted the 2 without playing it']),

  'u7-auftakt': en('The upbeat', ['Recognise an incomplete first bar', 'Come in correctly after the count-in'], (f) => `
Many songs do not start on beat one but with an **upbeat** (also called a pickup): a few notes *before* the first full bar. The first bar is then incomplete; the last bar of the piece is shorter to match, so that the two together make one whole bar.

${f('An upbeat of three quarter notes: the first note comes on beat two. The left hand rests for that long.')}

**“When the Saints Go Marching In”** starts with an upbeat of three quarter notes. The app counts in a full bar; your entry then comes on beat 2 of the incomplete bar: “1 – 2 – 3 – 4 – (1) – **Oh – when – the** – Saints”. The left hand’s rest in the upbeat is as long as the upbeat itself – a half rest with a dot.

The final note is tied over into the last, short bar: hold it until it really is over.

**“Oh! Susanna”** (Stephen Foster, 1848) has a shorter upbeat: two eighth notes, that is one beat. Count “1 – 2 – 3 – **4 and**” and come in on four. Here upbeat, dotted quarter note and chord accompaniment meet in one piece.`),

  'u7-ausdruck': en('Growing louder and softer', ['Read mf (mezzo-forte)', 'Shape a crescendo and a decrescendo over several notes'], (f) => `
Between p and f lies **mf** (*mezzo-forte*, moderately loud) – the normal speaking voice of music.

Volume can also change gradually. **Hairpins** below the notes stand for that:

${f('The hairpin opens: grow louder (crescendo). It closes: grow softer (decrescendo).')}

- **crescendo:** each note a little stronger than the one before. Start more softly than you think – otherwise there is no room left upwards after two notes.
- **decrescendo** (also *diminuendo*): each note a little weaker. Stay close to the keys so that the soft notes do not fail to sound.

Melodies almost always breathe like this: they rise to a high point and fall away again. If a piece has no signs, try exactly that.

After the run the feedback shows you how loudly you played in the individual sections.`),

  'u7-pedal-klang': en('The pedal as a colour', ['Press the right pedal and hear what it does', 'Read the pedal marking'], (f) => `
The **right pedal** lifts all the dampers off the strings: notes go on sounding even when the fingers let go, and the whole sound becomes bigger and softer. On most digital pianos it is a foot switch or pedal that is plugged in at the back of the instrument (socket “Sustain” or “Pedal”); check where it is connected on yours. If your keyboard has no pedal socket, read this lesson anyway and skip the pedal markings in the pieces – the notes and the rhythm count just the same.

**Try it out:** Press the pedal, play a note, let go of the key – it goes on sounding. Lift your foot: silence. The heel stays on the floor; only the front of the foot moves.

${f('The bracket below the notes shows how long the pedal stays down')}

**“Bells”** is a reunion: the black keys from the first week, now with pedal. In every bar you press the pedal on beat one and lift your foot on beat four – so every bar has its own resonance and nothing blurs.

On the black keys everything may ring into everything else. In most other pieces a pedal held down throughout would turn everything to mush. How to **change** it while you play comes later – here it is only about the colour and the joy of a big sound.

The app listens to the pedal and takes it into account for the sounding durations. As soon as it hears a pedal in a run, play mode also checks the brackets: pressed at the start, lifted at the end. Without a pedal only the notes and the rhythm count. Whether it sounds beautiful is for your ear to decide.`,
    ['The heel stays on the floor', 'Lifted the pedal on purpose and heard the silence', 'Played a little piece of my own on the black keys with pedal']),

  // ------------------------------------------------------------------ unit 8: C major scale, ledger lines, A minor

  'u8-untersatz': en('Passing the thumb under', ['Pass the thumb under the 3rd finger without twisting the wrist', 'Prepare the movement instead of catching up with it'], (f) => `
A scale has eight notes, the hand only five fingers. The solution: after the 3rd finger the **thumb travels under the hand** and plays the fourth note. After that the hand is in a new five-finger position.

${f('After the third finger the thumb comes again')}

What matters:

- The thumb sets off **as soon as it has let go** – not only when it is needed.
- The **wrist stays calm** and at one height; the elbow does not swing out.
- The arm guides the hand evenly sideways.

The preparatory exercise only alternates between E (3) and F (1). Play it slowly and watch your wrist.`,
    ['The wrist stays calm when the thumb passes under', 'The elbow does not swing outwards', 'No accent on the thumb after it has passed under']),

  'u8-c-dur': en('The C major scale', ['Play C major over one octave with the correct fingering', 'First hands separately, then in contrary motion, then parallel', 'Recognise the sixth and the octave as intervals'], (f) => `
**Right-hand fingering going up:** 1 2 3 – 1 2 3 4 5. Going down, the same backwards; here the 3rd finger reaches *over* the thumb.

**Left-hand fingering going up:** 5 4 3 2 1 – 3 2 1. Here the 3rd finger reaches over on the way up, and the thumb passes under on the way down.

${f('At the top strike only once and turn straight back')}

**Together, first in contrary motion:** Both thumbs rest on middle C, the hands move apart. A key can only sound once: the right thumb strikes middle C, the left one lies ready next to it – that is why the left hand has a rest there. Then both hands have *the same* fingering at the same time, and the thumbs pass under together. Read the finger numbers as you do this, not the notes.

**Then parallel:** Now the changes fall in different places in the two hands – that is considerably harder. Give yourself several days for it. The goal is an even run with no audible gap at the changes.

From now on scales are your warm-up: two minutes a day, slowly, cleanly.

**Two new intervals** are hidden in the scale:

${f('Sixth: six notes, line ↔ space. Octave: eight notes, the same name one register higher.', { words: 'Sixth:1 | Octave:1 |' })}`),

  'u8-dur-aufbau': en('Whole step, half step and how the major scale is built', ['Show half steps and whole steps on the keyboard', 'Know the pattern whole–whole–half–whole–whole–whole–half'], (f) => `
The smallest distance on the piano is the **half step** (semitone): from one key to the very next, black or white. Two half steps make a **whole step** (whole tone).

${f('There is no black key between E and F or between B and C: these are the two half steps.', { keys: 'e\'=E f\'=F h\'=B c\'\'=C' })}

Between the white keys there is usually a black one (whole step) – except between **E–F** and **B–C** (half step).

Every **major scale** follows the same pattern:

**whole – whole – half – whole – whole – whole – half**

Starting from C this gives exactly the white keys. Starting from G you need an F sharp for the last step to be a half step – that is why G major has one sharp. Starting from D you need F sharp and C sharp – the two sharps you know from the D position. Starting from F you need a B flat – that is why F major has one flat.

**To try out:** Play the pattern once from G and once from F, with one finger, and say “whole, whole, half …” as you go. You will find the black keys by yourself.

The notes of a scale are called **degrees** and are written with Roman numerals. You already know the chords on degrees I, IV and V: C, F and G.

The **reading piece “Scale Song”** uses the whole octave. Watch for the small 1s: that is where the thumb passes under.`),

  'u8-hilfslinien': en('Reading ledger lines', ['Work out notes above and below the staff from their ledger lines', 'Count from a note you know instead of guessing'], (f) => `
When the five lines are not enough, the staff is extended upwards or downwards with short **ledger lines**. You have known one for a long time: middle C. The principle is always the same – line, space, line, space, onwards in steps.

${f('Around middle C: the right hand down to A, the left hand up to E')}

The notes around middle C can be written on either staff. Which hand plays them decides where they stand: the A below C4 sits on the **second ledger line** in the treble clef when the right hand plays it.

${f('Outside: in the right hand the A on the first ledger line above the staff, in the left hand down to low C')}

**How to read ledger lines:** Start from the nearest note you are sure of. Above the treble staff that is G5 (it sits on top of the top line), below the bass staff F2 (it hangs below the bottom line). From there you count in steps. In time you will recognise the most common ones – A5, C2 – at a glance.

The note-reading trainer now adds these notes to its cards.`),

  'u8-a-moll': en('A minor: the first minor sound', ['Play the A minor five-finger position in both hands', 'Tell major and minor apart by ear'], (f) => `
If you play five white keys starting from **A**, it sounds darker than from C: this is **minor**. The difference lies in the third note – in minor the third is a semitone smaller.

${f('One note makes the difference: C gives A minor, C sharp gives A major')}

The exercise “Minor and major” lets you hear exactly that: first as a melody, then as a chord. Sing the two third notes back if you like – what you can sing, you recognise again. From now on the ear trainer asks “major or minor?”.

A minor is the **relative minor** of C major: the same keys, a different root, a different mood. You have been playing its chord (A – C – E) since unit 6.

The “Evening Song” is in A minor and lies one position higher than usual for the right hand (A4 to E5). Read from C5, which you know from the G position. The left hand plays lower than before: **A2** lies in the bottom space, a third below bass C; B2 sits on the line in between.

${f('The A minor position in both hands: on the left the little finger is on A2, on the right the thumb is on A4. All white keys.')}

${f('The A minor position of the left hand')}`),
};
