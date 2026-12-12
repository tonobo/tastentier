// English texts of units 9–16 (units-c.ts), keyed by lesson id. The figures come from the German text: each
// `f(caption, …)` stands for the next ```noten / ```tastatur block there (see build.ts).

import { en, type LessonEnDef } from './build.js';

export const LESSONS_C_EN: Record<string, LessonEnDef> = {
  // ------------------------------------------------------------------ unit 9: minor positions and transposing

  'u9-moll-lagen': en('D minor and E minor', ['Play the minor five-finger positions from D and from E', 'Read the key signature with one sharp'], (f) => `
You know the A minor position. Two more minor positions lie almost entirely on white keys:

- **D minor:** D E F G A – all white. Compare it with the D position from unit 5: there the third finger rested on F sharp, here on F. This one semitone turns major into minor.
- **E minor:** E F♯ G A B – the second finger rests on F sharp.

${f('The E minor position: the second finger rests on F sharp')}

E minor has the same key signature as G major: **one sharp** on the top line. Every F becomes F sharp.

${f('One sharp at the beginning: the key signature of G major and E minor')}

**The minor rule for the hand:** In every minor position the step from the second to the third finger is a semitone; in every major position it is the step from the third to the fourth. Feel this once in A, D and E.

The “Evening Song” appears here in D minor – the same melody, a fourth higher. In the right hand A5 turns up on its ledger line.`),

  'u9-transponieren': en('Transposing: one piece, three keys', ['Read and play a familiar piece in two more positions', 'Move a short song to another position without notation'], (f) => `
**Transposing** means: playing a piece starting from a different note. All the distances stay the same, only the keys change. You have already done this with “Mary Had a Little Lamb”.

You know the Largo by Dvořák in C. Here it is in G and in F:

${f('Largo in G: the same distances, starting on B instead of E')}

Do not read it afresh note by note. Tell yourself: “It starts on the third note of the position, skips to the fifth, …” – then the hand plays the pattern it already knows.

**Without notation:** Play “Mary Had a Little Lamb” or “Ode to Joy” by ear in the A minor position. Suddenly it sounds sad – the same melody, a different colour. Then in E minor. It takes five minutes and trains ear and hand at once.

Why this matters: singers often need songs higher or lower. And if you can transpose, you have understood that music is made of distances, not of key names.`,
    ['Played a song by ear in A minor', 'Played the same song in a third position']),

  'u9-tonarten': en('Reading key signatures', ['Work out the key from the key signature', 'Know which notes are raised or lowered in G, D and F major'], (f) => `
The key signature at the start of the line gives away the key. So far you have met four:

| Key signature | Major key | Minor key | Altered notes |
|---|---|---|---|
| none | C major | A minor | – |
| 1 sharp | G major | E minor | F♯ |
| 2 sharps | D major | B minor | F♯, C♯ |
| 1 flat | F major | D minor | B♭ |

${f('G major: one sharp. The F sharp is no longer marked at the note.')}

**Two rules of thumb:**

- **Sharps:** The major key lies a semitone above the last sharp. Last sharp F♯ → G major. Last sharp C♯ → D major.
- **Flats:** One flat is F major. With several, the *second-to-last* flat is the name of the key.

Every key signature belongs to **one major and one minor key** that use the same notes – the relative keys. Which of the two is meant is revealed by the beginning and the end: a piece almost always ends on its root.

**Before every new piece:** look at the key signature first, strike the altered keys once, and only then read.`),

  // ------------------------------------------------------------------ unit 10: inversions and minor chords

  'u10-umkehrungen': en('Inversions', ['Play C major in root position, first and second inversion', 'Recognise inversions on the staff'], (f) => `
In unit 6 you saw: a chord stays the same no matter which note is at the bottom. Now you play all three positions deliberately.

${f('Root position, 1st inversion, 2nd inversion: the bottom note moves to the top', { words: 'Root_position:1 | 1st_inversion:1 | 2nd_inversion:1 |' })}

**Recognising them on the staff:** In root position the notes are stacked evenly (third + third, the “snowman”). In the inversions one gap is larger – a fourth. The root is always **the upper note of this fourth**.

**Right-hand fingering:** 1–3–5, then 1–2–5, then 1–3–5. Mirrored in the left hand: 5–3–1, 5–3–1, 5–2–1.

The shapes from unit 6 were exactly such inversions: C–F–A is F major in second inversion. Now you know why they lie so comfortably next to C major.`),

  'u10-stufen': en('Degrees: I, IV and V in every key', ['Derive the primary triads of a major key from its scale', 'Play the cadence I–IV–V7–I in C, G and F'], (f) => `
If you build a triad on every note of a scale, you get seven chords. Three of them carry almost every song: those on the **first, fourth and fifth degree**.

| Key | I | IV | V7 |
|---|---|---|---|
| C major | C | F | G7 |
| G major | G | C | D7 |
| F major | F | B♭ | C7 |

The progression **I – IV – V7 – I** is called a **cadence**. It is the basic formula of tonal music: setting out, moving away, tension, coming home.

${f('The cadence in C major: the chords in close position in the right hand, the roots in the left')}

If you think in degrees, you can take a song into any key: “Mary Had a Little Lamb” is I – I – V7 – I, whether in C, G or F.

In G major and F major the shapes feel just like those in C major – the same hand shapes, only in a different place. In F major you meet the chord symbol **B♭**, often typed “Bb”: the chord on the black key to the left of B. (This is the **B/H trap** again: German sheet music simply calls this chord B.)`),

  'u10-moll-akkorde': en('Minor chords and the cadence in A minor', ['Play Am, Dm and E7', 'Hear what the dominant sounds like in minor'], (f) => `
Minor has its three primary chords too. In A minor: **Am** (I), **Dm** (IV) and **E7** (V).

${f('A minor (A–C–E) and D minor as its neighbour (A–D–F): the little finger stays down')}

The shapes behave like those in C major:

- **Am → Dm:** The little finger stays on A, the upper two move one note higher (A – D – F).
- **Am → E7:** The thumb stays on E, the little finger slides a semitone lower onto **G sharp** (G♯ – D – E). This is the same change as from C to G7.

The **G sharp** does not really belong to the notes of A minor. The G is raised so that the dominant leads back as compellingly as in major. Play E7 once with G instead of G sharp – you will hear at once why.

**Em** (E – G – B) is the third white-key minor triad. It often comes between C and Am; play it in root position with 5–3–1.`),

  'u10-moll-lied': en('Accompanying a song in minor', ['Accompany a song with two chords in root position', 'Move the hand as a whole between two positions'], (f) => `
**“What Shall We Do with the Drunken Sailor”** is a sea shanty from the 19th century – a work song to which sailors hauled on the rope together. It gets by with two chords: **Dm** and **C**.

Here you play both in **root position** (5–3–1) and move the whole hand by one key: D–F–A becomes C–E–G. The shape of the hand does not change.

${f('The melody traces the chords: first D–F–A, two bars later C–E–G')}

The melody has no accidentals and still sounds minor: it uses the white keys starting from D. This old scale is called **Dorian** – you hear it in many folk songs.

In the right hand the position changes several times. Watch the finger numbers at the start of the bar; they show you each new position.

When the song is secure: play the left hand on the pulse (chord on 1 and 3), as in unit 6.`),

  // ------------------------------------------------------------------ unit 11: scales and broken triads

  'u11-g-f-dur': en('G major and F major', ['Play G major and F major with the correct fingering, each hand separately', 'Keep the key signature in mind while playing'], (f) => `
**G major** has the same fingering as C major – right hand 1 2 3 – 1 2 3 4 5, left hand 5 4 3 2 1 – 3 2 1 –, with F sharp instead of F.

**F major** is different in the right hand: **1 2 3 4 – 1 2 3 4**. The thumb only passes under after the fourth finger, because it should not land on the black key B flat. In the left hand it stays the familiar 5 4 3 2 1 – 3 2 1.

${f('F major, right hand: the fourth finger takes B flat, and only then does the thumb pass under')}

**The basic rule for all scales:** The thumb never plays a black key if it can be avoided. Almost all fingerings follow from this.

Practise each hand separately. **Your marker for the end of the first year:** C, G and F major over two octaves, each hand separately, in eighth notes at ♩ ≈ 72–80. That is a tempo you can reach without hurry – evenness counts for more than speed.`),

  'u11-moll-tonleitern': en('How minor is built', ['Play the natural and the harmonic A minor scale', 'Understand why minor has a raised seventh note'], (f) => `
The **natural minor scale** uses the same notes as its relative major but starts on that scale’s sixth note. A minor: all the white keys from A to A. The pattern is:

**whole – half – whole – whole – half – whole – whole**

The half steps now lie between the 2nd and 3rd and between the 5th and 6th note.

The natural form lacks something: the half step up to the root, which sounds so purposeful in major. That is why the seventh note is often raised – G becomes **G sharp**. This is the **harmonic minor scale**.

${f('Harmonic A minor: between F and G sharp lies a strikingly large step')}

Between F and G sharp there are three semitones. This step gives harmonic minor its slightly oriental sound – and it is the reason for the E7 chord with G sharp that you played in unit 10.

**Fingering:** as in C major. Right hand 1 2 3 – 1 2 3 4 5, left hand 5 4 3 2 1 – 3 2 1. The fourth finger of the right hand has to stretch a little for the G sharp.

D minor and E minor work the same way: in D minor the C becomes C sharp, in E minor the D becomes D sharp.`),

  'u11-zwei-oktaven': en('C major over two octaves', ['Play the scale in eighth notes', 'Continue the fingering pattern over two octaves', 'Read C6 on its two ledger lines'], (f) => `
First the tempo, then the distance: play the octave you know in **eighth notes** – two notes per beat, without the thumb changes getting louder.

Over two octaves the pattern **1 2 3 – 1 2 3 4** repeats. The fifth finger only comes at the very top, on the last note.

${f('The way up ends on high C – two ledger lines above the staff')}

**C6** lies on the second ledger line above the treble staff. Count from A5 (first ledger line): A5, B5 above it, C6 on the next line.

**How to practise long runs:**

- First only the changes: 3–1 and 4–1, with two notes before and after each.
- Then with an accent on every beat (every second note), to bundle the eighth notes in pairs.
- The arm glides along evenly; your upper body may lean slightly to the side.`),

  'u11-arpeggien': en('Broken triads', ['Play triads as a broken chord over one octave', 'Open the hand without tensing it'], (f) => `
A **broken triad** – also called an *arpeggio* – plays the notes of a chord one after the other instead of together: C – E – G – C and back. The hand opens over a whole octave as it does so.

${f('C major broken: right hand 1–2–3–5, left hand 5–4–2–1')}

The hand should stay **soft**. Do not spread your fingers like a fan; let the wrist follow the fingers instead: it travels along to the right and back again.

The left-hand fingering (5–4–2–1) seems unusual at first. It is the standard on which all arpeggios are built later.

The same thing in A minor shows you the difference again: a minor third at the bottom, a major third above it – in major it is the other way round.`),

  // ------------------------------------------------------------------ unit 12: independent hands

  'u12-zweistimmig': en('Two voices', ['Play a canon: the left hand follows the right', 'Play a two-part piece with an independent left hand'], (f) => `
Until now one hand has led and the other has supported. Now the two become equals.

In a **canon** the left hand plays the same as the right – one bar later and one octave lower. Each hand on its own is easy; the difficulty lies in keeping two melodies in your head at the same time.

${f('The canon begins: the left hand comes in one bar later with the same melody')}

**How to practise two-part music:**

1. Each hand alone until it runs without thinking.
2. Together, very slowly. Stop at every spot where it catches and look at *what exactly* falls together.
3. Play one hand and **sing or hum** the other. This is hard – and the most effective thing you can do for independence.

In the **Andantino** the left hand has a line of its own in quarter notes while the right hand sings in calm half notes. The rule here: left hand softer than right. The melody should be on top.`),

  'u12-artikulation': en('Right hand joined, left hand short', ['Play a different articulation in each hand', 'Bring out a melody over a soft accompaniment'], (f) => `
The next step of independence: both hands play at the same time but **differently** – one legato, the other staccato.

${f('A slur in the right hand, dots in the left')}

The brain wants to treat both hands alike. At first everything turns out either short or joined. Some help:

- Play it on the tabletop first: stroke with the right hand, tap with the left.
- Then at the piano at half tempo, with your eyes on the left hand.
- Exaggerate: right hand especially smooth, left hand especially short.

In this exercise the **duration** counts towards a clean run – only then can you see whether each hand really played its articulation.

You need the same separation for **volume**: the melody a little stronger, the accompaniment held back. The feedback shows you the difference between the hands as “balance”.`),

  'u12-alberti': en('The Alberti accompaniment', ['Break a chord in the figure bottom – top – middle – top', 'Play a melody over an evenly running accompaniment'], (f) => `
The **Alberti figure** – named after Domenico Alberti, who used it constantly in the 18th century – turns three chord notes into a flowing movement: **bottom – top – middle – top**. It is the standard pattern of the Viennese Classical period; Mozart’s sonatas are full of it.

${f('C major and G7 as an Alberti figure: the thumb keeps coming back to G')}

The hand rotates slightly back and forth as it plays, as when unlocking a door. The thumb plays every second note and likes to push itself forward – keep it **light**.

The piece that goes with it lays a calm melody over the figure. Practise the left hand until it runs by itself and you no longer have to listen to it. Only then does the right hand join in.`),

  'u12-form': en('Phrase and form', ['Recognise four-bar phrases', 'Name question and answer, repetition and contrast in a piece'], (f) => `
Music is divided into sentences, like speech. A musical sentence is called a **phrase** and is usually **four bars** long.

Often two phrases belong together like question and answer: the first ends open (not on the root), the second closes.

${f('“Ode to Joy”: the question ends on D, the answer on C', { words: 'Question:1 | _:1 | _:1 | open:1 | Answer:1 | _:1 | _:1 | close:1 |' })}

Larger sections are labelled with letters. When a section returns, it gets the same letter:

- **A A′** – the same thing twice, with a changed ending (as above).
- **A B A** – a middle section with something new, then the return. This is how “Twinkle, Twinkle, Little Star” is built, and “Cuckoo, Cuckoo” too.

**Why this helps when practising:** If you see the form, you practise less. In an A-B-A piece a third of the work is already done once the A section is secure. And if you think in phrases, you play more musically: towards a goal, and easing off a little at the end.

**Task:** Look at the Largo from unit 4. Where does the question end, where the answer? What is different in the second line?`),

  // ------------------------------------------------------------------ unit 13: lead sheets and pedal

  'u13-begleitmuster': en('Accompaniment patterns', ['Play root – fifth in 4/4 time', 'Play bass – chord – chord in 3/4 time'], (f) => `
A chord symbol says *which* notes fit – not *how* you play them. That is what **accompaniment patterns** are for. Two that work almost everywhere:

**Root – fifth** (4/4): The left hand alternates between the lowest and the highest note of the chord. This sounds like a march, country music or a folk song.

**Bass – chord – chord** (3/4): The root on beat one, the rest of the chord on two and three. This is the waltz accompaniment.

${f('Waltz: the bass on beat one, then the chord twice above it')}

In a waltz, beat one is heavy and two and three are light – like one step and two closing steps. The little finger may ring; the two chords are only dabbed.`),

  'u13-leadsheet': en('Playing from a lead sheet', ['Accompany a song from melody and chord symbols alone', 'Read symbols with a seventh and with B♭ securely'], (f) => `
A **lead sheet** writes down only the melody and the chord symbols above it. You shape the accompaniment yourself. This is how pop, jazz and folk songs are usually written down.

${f('This is what a lead sheet looks like: “Amazing Grace”, the first bars')}

**“Amazing Grace”** is in F major here. The symbol **B♭** (often typed “Bb”) is the chord on B flat: B♭ – D – F. Close to F major you play it as F – B♭ – D.

The piece in the app shows you **one possible accompaniment**: bass and chord in waltz rhythm. Learn it – and then free yourself from it:

1. Play only the roots as dotted half notes.
2. Play full chords, one per bar.
3. Play the waltz pattern.
4. Switch between these options within the song.

There is no score for this free accompanying; the app cannot know what you have come up with. Take the melody from the picture above or copy it out.`,
    ['Accompanied “Amazing Grace” from melody and symbols alone', 'Tried two different accompaniment patterns in the same song']),

  'u13-symbole': en('Chord symbols II: seventh and bass note', ['Read symbols with a 7 and with a slash', 'Derive the notes from a symbol'], (f) => `
Lead sheets contain more symbols than the six from unit 6. Three types cover almost everything you will meet in folk songs and simple pop songs:

| Symbol | Read as | Notes |
|---|---|---|
| C7 | C seven | C E G B♭ – major triad with a minor seventh |
| Am7 | A minor seven | A C E G – minor triad with a minor seventh |
| C/E | C over E | C E G, but with **E as the lowest note** |

${f('C, C7, Am7 and C/E in notation')}

**The minor seventh** lies a whole step below the root, thought of one octave higher: B♭ for C, F for G, C for D. Chords with a 7 sound tense and lead onwards – G7 to C, C7 to F.

**The slash** names the **bass note** after the chord. C/E is nothing other than C major in first inversion – written down for someone who reads only symbols. This is how bass lines that move in steps come about: C – C/E – F.

**Four notes, three fingers?** With seventh chords you may leave out one note, most readily the fifth. This is exactly what you have been doing since unit 6 with the G7 shape B – F – G: root, third and seventh, without the D.

**To try out:** Play C, then C7 (add the B flat), then F. Can you hear how the B flat pulls down to A?`),

  'u13-bindepedal': en('Legato pedalling', ['Change the pedal just after the new chord', 'Hear when the sound blurs'], (f) => `
In unit 7 you used the pedal as a colour. Now it is to **connect** chords that the hands alone cannot join without a gap.

The trick is called **legato pedalling** (or syncopated pedalling): the foot does not change *with* the new chord but **just after it**.

${f('Each bracket is one pedal. At the join: hands play – foot up – foot straight back down.')}

**In slow motion:**

1. Strike the chord, press the pedal.
2. Strike the next chord – the pedal is **still down**.
3. Immediately afterwards: foot up and straight back down. The fingers hold on to the new chord meanwhile.

Say along with it: “play – **up-down**”. If you change too early, there is a gap. If you change too late or not at all, two chords ring into each other.

The app listens to the pedal: after a run in play mode it shows which changes worked, which came too late or too early and where one was missing. Whether it blurs is still for your ear to decide – record yourself and listen back.

**“Evening Mood”** lays a melody over broken chords. The pedal changes with every harmony.`,
    ['Heel on the floor, only the front of the foot moves', 'Heard no gap and no blurring at the changes', 'Listened to a recording']),

  'u13-eigene-begleitung': en('Make it up yourself: your own accompaniment pattern', ['Find a pattern of your own for a chord progression', 'Accompany a familiar song in three ways'], (f) => `
This lesson has no notation to play from and no score.

Take the progression **C – Am – F – G7**, which you know from unit 6, one bar each. The left hand plays it four times in a row, differently each time:

1. as held chords,
2. as root – fifth,
3. broken: bottom – middle – top – middle,
4. with a rhythm you think up yourself.

${f('An example for round 3: each chord as a broken triad in eighth notes')}

When a pattern is running, let the right hand join in: long notes from the current chord, then small links in between.

With pedal (one change per bar) this already sounds like a real piece. Many songs came about in exactly this way: a chord progression, a pattern, a melody that finds its place on top.`,
    ['Played the chord progression with four different patterns', 'Found a melody for it with the right hand']),

  // ------------------------------------------------------------------ unit 14: rhythm II and expression

  'u14-sechzehntel': en('Sixteenth notes', ['Count sixteenth notes – four to every beat: “1 e and a”', 'Play quarter, eighth and sixteenth notes on the same pulse'], (f) => `
A **sixteenth note** lasts a quarter of a beat: four sixteenth notes fill one beat, that is one quarter note. It has two flags or – in groups – a **double beam**.

${f('One beat, divided into two eighth notes and into four sixteenth notes')}

Count “**1 e and a 2 e and a**”. The number falls on the click, the “and” in the middle, the “e” and the “a” in between.

Sixteenth notes are not “fast” – they are four per beat. Set the metronome so slowly that they become comfortably even. The most common mistake: the group is rushed and a gap opens up after it.

**An exercise away from the piano:** Walk around the room on the pulse and clap quarter notes, eighth notes and sixteenth notes in turn. The feet keep the tempo, the hands divide it.`,
    ['Counted “1 e and a” out loud', 'Clapped quarter, eighth and sixteenth notes while walking']),

  'u14-synkopen': en('Syncopation and offbeat', ['Start a note between the beats and hold it across the next beat', 'Read the eighth rest'], (f) => `
Normally the important notes fall on the beats. In a **syncopation** a note starts *between* two beats and sounds across the next beat. The beat itself stays silent – that gives the music its swing.

${f('Short – long – short: the long note starts on the “and” and sounds across beat two')}

The long note is written here as two tied eighth notes: this way you can see where the second beat lies even though you do not play it. Count “**1 and** (2) **and** 3” and clap beat two silently in your head.

Related to this is the **offbeat**: on the beat there is an **eighth rest** – the sign with the single flag – and the note only comes on the “and”.

${f('Eighth rest on the beat, note on the “and”')}

You do not play syncopations with your head but with your body. Tap the beats with your foot and play “against” them. If the foot loses its step, it was too fast.

This lesson opens the last level of the rhythm trainer.`,
    ['Tapped the beats with my foot while the hands played the syncopation']),

  'u14-sechsachtel': en('6/8 time', ['Count six eighth notes as two groups of three', 'Play the rocking character of 6/8 time'], (f) => `
In **6/8 time** a bar has six eighth notes. But they are not felt as three pairs; they are felt as **two groups of three**: “**1** 2 3 **4** 5 6”. The pulse you sway to is the **dotted quarter note** – two beats per bar, each divided into three.

${f('Two groups of three per bar; the dotted quarter note is the beat')}

This is where the rocking feel comes from: lullabies, barcarolles (the songs of the Venetian gondoliers) and many Irish dances are in 6/8 time.

The rhythm **long – short** (quarter note + eighth note) is the typical figure. The dotted half note fills a whole bar.

Here the metronome clicks in eighth notes. Set it so slowly that you can count the six comfortably, and stress one and four.`,
    ['Counted “1 2 3 4 5 6” out loud and stressed one and four']),

  'u14-zeichen': en('Signposts: repeats, endings, fermata', ['Read repeat signs and first and second endings', 'Know the fermata and the most important tempo words'], (f) => `
Not everything that is played is written out twice. A few signs tell you how to travel through the piece.

${f('The first time, play ending 1 and go back to the beginning; the second time, skip ending 1 and play ending 2')}

- **Repeat signs:** A double bar line with two dots. Whatever stands between the two signs is played twice. If the opening sign is missing, you go back to the beginning.
- **First and second endings** (the brackets marked 1 and 2): different endings for the two passes.
- **Fermata:** The arc with a dot above a note means *hold* – longer than the note value says. How long is up to you.

**Tempo words** stand at the beginning of a piece, usually in Italian:

| Word | Meaning |
|---|---|
| Largo, Adagio | very slow, calm |
| Andante | at a walking pace |
| Moderato | moderate |
| Allegro | fast, lively |
| ritardando (rit.) | getting slower |
| a tempo | back to the original tempo |

While you practise, the app always shows you which bar is being played; the bar numbers count as they are printed. In play mode the metronome waits at a fermata: hold the note about one and a half to two times as long as written; it carries on with your next note. In this exercise the fermata counts – if it is too short, the run does not count as clean yet.`),

  // ------------------------------------------------------------------ unit 15: first original pieces

  'u15-analyse': en('Reading a piece before you play it', ['Work out key, time signature, form and difficult spots before the first note', 'Divide a piece into sensible practice sections'], (f) => `
The longer the pieces get, the more a minute of preparation **away from the piano** pays off. Go through every new piece in this order:

1. **Key signature and time signature:** Which key? Which keys on the keyboard are altered? What is the beat?
2. **Form:** What repeats? Where do the phrases begin and end?
3. **Hands:** Where is the melody? What does the other hand do – hold, accompany, sing along?
4. **Stumbling blocks:** Where does the position change? Where are there accidentals? Where is the rhythm unfamiliar?
5. **Fingering:** Decide it at the stumbling blocks and write it in. Do not reinvent it every time.

${f('Minuet in G major, bars 1–2: one sharp (G major), three-four time, the melody falls a fifth and runs back in eighth notes')}

Then divide the piece into **sections of two to four bars**. Practise each one with the loop: each hand separately, then together, slowly. Join two sections only when both are secure on their own – and practise the **join** specially.

Do not always start at the beginning. If you start at bar 1 every time, you know the beginning best and the ending worst.`),

  'u15-etuede': en('An étude', ['Play a short étude evenly and loosely', 'Understand what études are for'], (f) => `
An **étude** (study) is a piece with a technical task. Here: alternating thirds – fingers 1–3, 2–4, 3–5 take over from each other while the left hand calmly holds the chords.

${f('The figure of the étude: up a third, back a second')}

What matters: all eighth notes **equally loud and equally long**. The fourth and fifth fingers are weaker and are easily drowned out – or they stumble. Listen to the notes they play.

Keep your fingers close to the keys. The movement comes from the fingers, the wrist stays flexible, the arm carries.

You will find hundreds of études of this kind in public-domain collections that fit this level exactly: **Czerny, Op. 599** (the first numbers), **Gurlitt, Op. 117**, **Beyer, Op. 101**. They are freely available online (IMSLP). You can add pieces of your own under “Pieces” in the text format.`),

  'u15-original': en('A minuet', ['Work on a minuet with an independent left hand', 'Practise section by section with the loop and the tempo ladder'], (f) => `
The **Minuet in G major** is found in the “Notebook for Anna Magdalena Bach” of 1725. For a long time it was thought to be by Johann Sebastian Bach; it was composed by the Dresden organist **Christian Petzold**. It is one of the most frequently played beginner pieces of all – and it is real Baroque music, not an exercise.

A minuet is a courtly dance in three-four time: measured, elegant, with a clear weight on beat one.

**What is new:**

- The **left hand** has a voice of its own. It does not accompany with chords but walks in calm steps against the melody.
- The right hand jumps to a new position several times. The fingering is written in – stick to it.
- **G major:** every F is an F sharp, including the high one in bar 3.

**How to proceed:** Bars 1–4 and 5–8 separately. In each section first the right hand, then the left, then together in learn mode. Practise the left hand in bars 7 and 8 specially:

${f('Bars 7–8, left hand: the broken G major triad going down, then the leap to the low D and the chain of eighth notes')}

In the Baroque, notes without a slur were played slightly detached. Try taking the quarter notes of the left hand a little shorter than written – at once it sounds like a dance.

Here you play the first eight bars. The whole piece has 32; the complete sheet music is easy to find in the public domain.`),

  'u15-praeludium': en('Bach: Prelude in C', ['Spread a chord pattern in sixteenth notes over both hands', 'Read harmonies as hand shapes instead of single notes'], (f) => `
The **Prelude in C major** opens Bach’s “Well-Tempered Clavier” (1722). It has no melody in the usual sense: every bar is **one chord**, broken in the same figure throughout. The beauty lies in the changing harmonies.

${f('The figure of half a bar: two notes in the left hand, then three going up in the right – and the whole thing once more')}

**Read shapes, not notes.** Before you play a bar, take all five notes at once as a chord: two in the left hand, three in the right. Once the shape is secure, breaking it up is easy.

The four bars are a cadence of the kind you know: **C – Dm – G7 – C**, each with different notes in the bass.

In the original the left hand holds its two notes. In this version the **pedal** takes over that job: it is pressed afresh in every half bar. This way you can keep your hands completely loose.

Play evenly and calmly, without accents. The tempo is slower than you think.

You play the first four bars. The whole prelude continues in the same figure for 35 bars – a rewarding goal for the second year.`),

  // ------------------------------------------------------------------ unit 16: target piece and outlook

  'u16-blattspiel': en('Sight-reading: the strategy', ['Prepare an unfamiliar piece and play it through in tempo without stopping', 'Know the difference between practising and sight-reading'], (f) => `
**Sight-reading** means: playing unfamiliar music in tempo, **without stopping**. It is a skill of its own – and it only grows through quantity. Since unit 2 the sight-reading trainer has been giving you new material for it every day; the reading pieces were the longer form of it.

When you practise, you stop and correct. In sight-reading the opposite applies:

**Beforehand (30 seconds, without playing):**

1. Time signature and key signature.
2. First note and position of each hand.
3. Highest and lowest note – does the hand stay where it is?
4. Tap the hardest rhythm once.

**While playing:**

- **Do not stop.** A wrong note is better than a lost pulse.
- Your eyes stay on the notes and run **one beat ahead**.
- Better slow and continuous than fast and halting.

${f('Look first: 4/4, no key signature, both hands in the C position, starting on E and C – and in bar 2 the left hand moves')}

The material has to be clearly easier than your repertoire. If you are practising the minuet right now, you sight-read pieces at the level of units 4 to 6.

The test in this lesson is such a piece: prepare it once, play it through once. After that it is no longer “at sight” – use the trainer for next time.`),

  'u16-zielstueck': en('Your target piece: Greensleeves', ['Work on a complete piece of 32 bars', 'Bring together position changes, accidentals, dotted rhythms, accompaniment patterns and pedal'], (f) => `
**“Greensleeves”** is an English melody from the 16th century – one of the oldest songs that everyone still knows today. This version is your target piece for the end of the first year: it needs everything you have learnt and nothing beyond it.

${f('The opening: upbeat, A minor, the left hand breaks the chord into root – fifth – octave')}

**What is in it:**

- **3/4 time with an upbeat**, and the dotted quarter note as a rocking rhythm.
- **A minor** with two accidentals that come and go: **F sharp** (the old, Dorian colouring) and **G sharp** (the leading note, which you know from E7).
- The left hand plays four shapes – **Am, G, E, C** – as broken chords. The shape of the hand stays the same; only its place changes.
- **Pedal:** one change per bar.

**The form** is A A′ B B′: two lines of verse, two lines of refrain, eight bars each. Lines 1 and 2 differ only in their ending, and so do lines 3 and 4. So you learn two lines and two endings.

**A plan for several weeks:**

1. Left hand alone, all four shapes in a circle: Am – G – Am – E.
2. Line 1 in the right hand, then together. Only after that line 2 – only the ending is new.
3. The refrain in the same way. The leap to the high G5 needs a loop of its own.
4. Last of all the pedal.

Take your time. A piece of this length grows over weeks, not days – and that is as it should be.`),

  'u16-ausblick': en('Outlook: the second year and a long-term goal', ['Place your own level', 'Choose a favourite piece as a long-term goal', 'Read 3/8 time and short rests'], (f) => `
After these sixteen units you read both clefs, play in several keys, accompany songs from symbols and have played your first original music. That is roughly the material the common adult piano methods cover in their first volume.

**What comes in the second year:** more original repertoire (Türk, Gurlitt, Schumann’s “Album for the Young”), scales with both hands, further keys, faster position changes, finer pedalling.

**A long-term goal:** The opening of **“Für Elise”** is here as a challenge. Honestly: it is **well above the level of the first year** – sixteenth notes in a fast three-beat bar, wide stretches in the left hand, pedal. You can still mark it as a challenge right now; then it gets a small fixed place in your daily plan, and you grow into it over months.

${f('Für Elise: 3/8 time, an upbeat of two sixteenth notes – and a D sharp, not an E flat')}

For reading: in **3/8 time** every bar has three eighth notes; you feel it as *one* swinging beat. The **sixteenth rest** has two flags. When an eighth rest follows it, the two are often written as one rest with a dot.

**And finally:** Play regularly from printed music, with no screen at all. Play something to someone. Record yourself and listen. These are the most honest tests of whether you are learning to play the piano – or just to operate this app.`),
};
