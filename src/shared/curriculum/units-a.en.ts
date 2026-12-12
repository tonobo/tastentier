// English texts of units 1–4 (units-a.ts), keyed by lesson id. The figures come from the German text: each
// `f(caption, …)` stands for the next ```noten / ```tastatur block there (see build.ts).
//
// Wording: US note-value names (quarter note, half note …), "bar", octaves in scientific pitch notation
// (C4 = middle C), English note names (B, B♭).

import { en, type LessonEnDef } from './build.js';

export const LESSONS_A_EN: Record<string, LessonEnDef> = {
  // ------------------------------------------------------------------ unit 1: keyboard and pulse

  'u1-haltung': en('Sitting and the relaxed hand', ['Set your seat height and distance', 'Find your hand shape without tensing up', 'Play your first five notes'], (f) => `
Before the first note sounds, it is worth spending a minute on your posture – it decides whether practising still feels good after twenty minutes.

- **Seat height:** Your forearms are roughly level, your elbows slightly in front of your body. Sit on the front half of the stool.
- **Distance:** Far enough away that your elbows can move freely past your body.
- **Hand:** Let your arm hang down and shake it out. The shape your hand takes on its own – gently rounded – is your playing position. The fingers stand on their tips, the thumb rests on its side edge.
- **Finger numbers:** thumb = 1, index finger = 2 … little finger = 5, the same in both hands.

**Your first hand position:** Place your right hand on the white keys so that the thumb rests on the C in the middle of the keyboard. The other fingers rest on the four keys to its right.

${f('Five fingers on five keys. The thumb rests on middle C – the white key directly to the left of the two black keys in the middle.')}

**What you see while practising:** Above the keyboard there is sheet music. **You do not have to read it this week** – that begins in unit 2. Until then the key that comes next always lights up, and the small number at the note tells you the finger. In **learn mode** the app waits until you have found the right key. There is no time pressure.

The app only hears *which* keys you press and *when*. It cannot see whether your shoulders, wrist or thumb are tense. That is what the checklist is for – and at some point it pays to have a teacher take a look at your hands.`,
    ['Forearms roughly level, shoulders hanging loose', 'Wrist neither pushed up nor sagging', 'Fingers rounded, thumb on its side edge', 'After the exercise: shake out your hands, nothing hurts']),

  'u1-schwarze-tasten': en('Black keys: your first piece', ['See and play the groups of two and three black keys', 'Play a little piece with both hands', 'Play freely for one minute'], (f) => `
The black keys are your signposts. They always come in groups: **two** side by side, then **three** side by side, then two again … all the way along the keyboard. We call them the **twins** (2) and the **triplets** (3).

${f('Twins (2 black keys) and triplets (3 black keys) take turns.')}

**How to place your hands for your first piece:**

1. Find **middle C** (the white key directly to the left of the twins in the middle).
2. **Right hand:** To the right of middle C come the twins first, then the **triplets**. Put fingers 2, 3 and 4 on these triplets.
3. **Left hand:** To the left of middle C come the triplets first – leave them free. Behind them are the **twins**. Put fingers 3 and 2 on them.

${f('Left: two fingers on the twins. Right: three fingers on the triplets. The groups in between stay free.')}

**A memory aid while you play:** The hands take turns like question and answer.

- If the note is in the **upper** staff, the **right** hand plays – on the **triplets**.
- If it is in the **lower** staff, the **left** hand plays – on the **twins**.

Which key exactly is shown by the key that lights up. You do not have to read the notes yet this week.

**What does the ♯ before the notes mean?** In this piece there is a **♯ (sharp)** before every note. It means: take the key **just to the right** – here always a black one. Its counterpart, the **♭ (flat)**, means: the key **just to the left**. It only comes in unit 5.

${f('♯ = one key to the right (F → F♯). ♭ = one key to the left (A → A♭).', { keys: "f'=F a'=A", keys2: "fis'=F♯ gis'=A♭" })}

**Rests:** The black bar hanging in a bar is a **rest**. This hand waits, it is the other hand’s turn.

**Afterwards: play freely for one minute.** Nothing can sound wrong on the black keys. Play black keys only, slow or fast, loud or soft. There is no score for this – just listen to what your hands are doing.

The app counts in one bar as soon as you switch to **play mode**. For today, learn mode is enough.`,
    ['Played freely on the black keys for one minute', 'Played once very softly and once firmly']),

  'u1-tastatur': en('The white keys and their names', ['Find every C', 'Know the seven names of the white keys', 'Know where middle C is'], (f) => `
The black groups lead you to every white key:

- **C** is always directly to the left of a group of two.
- From there the white keys to the right are called **C D E F G A B** – then comes the next C.
- **F** is to the left of a group of three.

${f('Every C sits before the twos, every F before the threes. After B the row starts again.')}

The C in the middle of the keyboard – on most digital pianos roughly below the brand name; on a smaller keyboard look for the C closest to the middle – is called **middle C** or **C4**. If you are unsure: press the key, and the app shows you in Settings and on the on-screen keyboard which note has arrived. It is the most important landmark for everything that follows.

**English and German names:** The note that is called **B** in English is called **H** in German-speaking countries, and the German **B** is the black key to the left of it (B♭ in English). You may come across this in German sheet music. The app writes note names in the style that goes with your language; you can change it in Settings.

**About the exercises:** Say the names out loud as you play. In “C D E – F G A B” there is a **quarter rest** after three notes (the sign that looks like a small lightning bolt): play nothing for one beat. Use it to **move your hand** – the thumb shifts from C to F.

${f('First fingers 1–2–3 on C D E. During the rest the thumb moves to F, then 1–2–3–4–5 on F G A B C.')}

**“Find every C” – how it works:**

- Play every C with the **middle finger (3)** – the small 3 above or below the note. The hand does not stay put here, it **jumps** from C to C, and the middle finger hits most reliably.
- When jumping, don't look for the C, look for the **twins**: eyes on the next pair of black keys, middle finger just left of it.
- Move in time: hold the half note almost to its end and lift the hand only just before the next note – then you are there on time.
- **c** and **C** are both a C, one octave apart (seven white keys on). Small letter = higher.
- At the end on the left: first a **half note** (hollow, with stem – 2 beats), last a **whole note** (hollow, no stem – 4 beats). Same key, just held longer. You do not need to read this yet – more on it right after in “Pulse, quarter, half and whole notes”.
- First in learn mode without time pressure until every jump lands without a wrong key – then with the metronome.

This is not about speed. The goal is that one glance at the black keys is enough to name any white key.`),

  'u1-puls': en('Pulse, quarter, half and whole notes', ['Play a steady pulse with the metronome', 'Tell quarter notes (1 beat), half notes (2) and whole notes (4) apart', 'Know how play mode and the tempo ladder work'], (f) => `
Music runs on a steady **pulse** – the thing you tap your foot to. Now you really learn to read the first signs of notation: they tell you how many beats of the pulse a note lasts.

${f('Four quarter notes, two half notes, one whole note – every bar lasts four beats', { words: 'Quarter:1 | Half:1 | Whole:1 |' })}

| Name | Length | What it looks like |
|---|---|---|
| Quarter note | 1 beat | filled head with a stem |
| Half note | 2 beats | hollow head with a stem |
| Whole note | 4 beats | hollow head without a stem |

**Bar and bar line:** The vertical lines divide the music into sections of equal length, the **bars**. The two numbers at the beginning are the **time signature**. **4/4** means: four quarter notes fit into each bar. Count out loud “**1** – 2 – 3 – 4”. Beat one has a slight emphasis; the metronome plays it with a higher click. You hold a half note for two numbers, a whole note for all four.

**Clap first, then play:** Clap the rhythm of an exercise once and count out loud as you do. It sounds like primary school, but it is the fastest way – after that your hands only have to find the key.

**Learn mode and play mode:** In learn mode the app waits for you. In play mode the metronome runs, one bar is counted in, and the app measures whether you hit the beat. **Letting go** is part of it too: a half note that only sounds for one beat is not a half note.

**The tempo ladder:** Every exercise has a target tempo. You start slowly, at 60 % of it. After **three clean runs** in a row you move one step faster: 70, 80, 90, 100 %. “Clean” means: no wrong or missing notes, almost everything in time. Practising slowly and with few mistakes gets you to the goal sooner than fighting your way through at full speed.

Beginners are early more often than late. If the feedback says “rushing”: wait for the click on purpose.

The left hand practises the pulse on the next C to the left of middle C (seven white keys lower), with finger 2. Its notation has a clef of its own at the start of the line. You do not have to read the clefs or the height of the notes yet – that begins in unit 2 for the right hand and in unit 3 for the left. Until then the marked key shows you the note.`,
    ['Clapped the rhythm first and counted out loud', 'Counted “1 – 2 – 3 – 4” out loud while playing']),

  // ------------------------------------------------------------------ unit 2: C position, right hand

  'u2-violinschluessel': en('Treble clef and landmark notes', ['Recognise C4 and G4 on the staff at once', 'Understand how lines and spaces map onto keys'], (f) => `
From now on you read. First you put your right hand in its fixed place: the **C position**.

**What is a position?** Five fingers rest on five white keys side by side, one key per finger. The hand stays there; only the fingers move. The position is named after its lowest key – here **C**.

**How to find the C position without searching:**

1. Look at the **twins** (the two black keys) in the middle of the keyboard.
2. The white key **directly to the left** of them is **middle C**, written **C4**.
3. Put your **right thumb (1)** on C4. Fingers 2, 3, 4 and 5 rest on the next four white keys.

${f('The right hand in the C position: thumb on C4, little finger on G4.')}

**Is the thumb always on C?** No. The right hand puts its thumb on the key the position is named after. In units 4 and 5 you learn the **G position**, for example – then the thumb is on G. The **left hand** is mirrored: in its C position the **little finger (5)** rests on C, namely on the next C further to the left. The left hand gets its turn in unit 3. This is what it will look like with both hands:

${f('Both hands in the C position. On the left the little finger is on C3, on the right the thumb is on C4. Two keys stay free in between.')}

**Now the reading.** Notes sit on **five lines** and in the four **spaces** between them. The higher a note sits, the further to the right its key is. From a line to the next space is exactly **one white key**.

The **treble clef** stands at the beginning of every line for the right hand. It curls around the second line from the bottom. That is where **G4** lives (the G above middle C). That is why it is also called the G clef.

Instead of learning every note by heart one at a time, you remember two **landmark notes**:

${f('The landmark notes: middle C on its short ledger line below the staff, G on the second line')}

- **C4** – middle C, under your thumb. It lies below the five lines and therefore gets a short line of its own, a **ledger line**.
- **G4** – under your little finger, on the second line, where the clef curls in.

You read every other note as a *distance* from a landmark note. At first this is a little slower than a mnemonic. But this way your hand learns to respond directly, without you thinking of the name first.

**New from this unit on:** The keys no longer light up straight away. The marking only appears when you hesitate or miss – as a help, not as an instruction. You earn the first star when you need it only rarely.`),

  'u2-schritte': en('Steps: the second', ['Read line → space as a step to the neighbouring key', 'See the direction: up, down, the same', 'Join notes together (legato)'], (f) => `
When a note moves from a line to the next space (or the other way round), that is a **step**. The distance between two notes is called an **interval**; this smallest one is called a **second**. On the keyboard: the neighbouring key, with the neighbouring finger.

${f('Steps from middle C up to G: line and space take turns')}

Read by asking three questions:

1. Where do I start? (landmark note)
2. Does it go up, down or stay the same?
3. Step or skip?

Look at the notes while you play, not at your hands. Your hand rests in the C position and knows its five keys. If you hit a wrong key, that is information – slow down, do not look down.

**Legato – playing smoothly joined:** One finger lifts at exactly the moment the next note sounds. No gap in between, no overlap – as if the fingers were walking from key to key instead of hopping. This is the basic movement at the piano. In “Five-finger position, legato” the app pays attention to it: notes you let go too early do not count as clean there.`),

  'u2-erstes-lied': en('Your first song from notation', ['Play a well-known melody in the C position from notation', 'Read an unfamiliar piece without hearing it first', 'Earn your first star'], (f) => `
You know the landmark notes and you can read steps – that is enough for a whole song. **“Mary Had a Little Lamb”** starts on E4 (finger 3) and moves almost entirely in steps.

${f('The opening: from E two steps down and back up again')}

In one place the melody makes a small **skip**: from E4 to G4 one key is left out, finger 3 → finger 5. In the notation you can tell because both notes sit on lines. Skips like this are the subject of the next lesson.

**How to approach every piece:**

1. **Learn mode:** Find the notes without time pressure. Read landmark note, direction, distance.
2. **Play mode at 60 %:** with the metronome. Three clean runs open the next step.
3. Stop before you get tired. Tomorrow it will be easier – your brain sorts things out while you sleep.

**Stars** are awarded for musical milestones: ★ = notes learnt, ★★ = clean at 80 % tempo, ★★★ = clean at the target tempo, on two different days.

**Two kinds of pieces:** Songs like this one stay with you for longer and climb the whole tempo ladder. From now on there are also **reading pieces** – short melodies you do not know. Your ear cannot prompt you there; you really have to read. A reading piece is done as soon as one run with the metronome at 60 % is clean. Then you put it away.

**Do you already know a piece by heart?** Good – then it trains your fingers, but no longer your eyes. For reading, take a reading piece, the sight-reading trainer or the note-reading trainer.`),

  'u2-terzen': en('Skips: the third', ['Read line → line and space → space as a third', 'Play thirds with fingers 1–3, 2–4, 3–5'], (f) => `
From a line to the next line, or from a space to the next space, one key is skipped: that is a **third**. In your hand: one finger is left out.

${f('On the left steps (seconds), on the right skips (thirds)', { words: 'Second:1 | Second:1 | Third:1 | Third:1 |' })}

- **Second:** line ↔ space, neighbouring fingers.
- **Third:** line ↔ line or space ↔ space, one finger apart.

This picture – “looks alike = third” – is one of the most useful patterns in reading. Later it lets you recognise whole chords at a glance: three notes stacked, all on lines.

The interval trainer asks you exactly this.`),

  'u2-stuecke': en('Beethoven in five notes', ['Play “Ode to Joy” from notation', 'Mix steps and thirds in an unfamiliar piece'], (f) => `
The theme from Beethoven’s Ninth Symphony – the “Ode to Joy” – gets by with the five notes of the C position. It is one of the most famous melodies of all, and you can read it now.

${f('The opening: E twice, then up in steps to G and back down again')}

The melody consists almost entirely of steps and repeated notes. Watch out for the places where a note comes **twice**: the finger stays on the key and strikes it again.

Here you play the first part in a simplified version with even quarter notes. You will learn the typical little “kink” at the end of the line in unit 7 – one note value is still missing for it.

The **reading piece “Hopping”** mixes steps and thirds. Before the first note, take a quick look at every bar: where are the skips?`),

  'u2-dynamik': en('Loud and soft', ['Read p (piano) and f (forte)', 'Control the volume through the speed of the key'], (f) => `
**Dynamics** means volume. Two signs below the notes stand for it:

${f('f = forte, loud · p = piano, soft. A sign applies until the next one comes.')}

At the piano it is the **speed** at which the key goes down that determines how loud the note is – not the pressure afterwards. Loud: more arm weight, a faster key. Soft: stay close to the key, slow and controlled.

Most digital pianos and many keyboards measure how hard you strike in fine gradations, and the app evaluates it: after the run you see whether the soft passages really were softer than the loud ones – and how evenly you played within one volume. If your instrument has no touch-sensitive keys, it says “not measurable” there; the run still counts, and you shape loud and soft as well as your instrument allows (look for “touch sensitivity” or “touch” in its manual).

Playing softly and still evenly is harder than playing loudly. If single notes fail to sound in piano: a little more weight, but keep your fingers close to the keys.

Afterwards try it with “Mary Had a Little Lamb”: the first line forte, the second as a piano echo.`,
    ['In forte the shoulder stays down', 'In piano the fingers stay on the keys']),

  // ------------------------------------------------------------------ unit 3: C position, left hand

  'u3-bassschluessel': en('Bass clef and landmark notes', ['Recognise C3, F3 and middle C in the bass clef', 'Understand the grand staff made of two staves', 'Tell whole and half rests apart'], (f) => `
The left hand reads in the **bass clef**. Its two dots enclose the fourth line from the bottom: this is where **F3** lives (the F below middle C). That is why it is called the F clef.

${f('Three landmark notes for the left hand')}

- **C3** (bass C) – in the second space from the bottom, one octave below middle C,
- **F3** – on the fourth line, between the two dots,
- **C4** – middle C, on a ledger line *above* the bass staff.

Treble and bass staff together form the **grand staff**, joined by a curly brace. The right hand reads the upper staff, the left hand the lower one. Middle C lies exactly in between: ledger line below the upper staff = ledger line above the lower staff = the same key.

${f('The same key, written twice – and bass C one octave lower')}

**Rests:** When a hand has nothing to do, a rest stands there. The **whole rest** hangs below the fourth line and fills a whole bar. The **half rest** sits on the third line and lasts two beats. A way to remember: the whole rest is heavier and hangs down.

Careful, a trap: the same position means different notes in the two clefs. The second line is a G4 in the treble clef and a B2 in the bass clef. So always read from the landmark notes of the clef you are in.`),

  'u3-c-lage-links': en('C position, left hand', ['Read and play the five notes C–G with the left hand', 'Make the mirrored fingering your own'], (f) => `
In the C position of the left hand the **little finger (5) rests on bass C (C3)**, the thumb (1) on G. The fingers are mirrored: going up, the left hand plays 5–4–3–2–1.

**How to find bass C:** Go left from middle C to the next C – seven white keys lower. This C, too, lies directly to the left of the twins.

${f('The C position of the left hand: steps from C up to G')}

${f('The left hand in the C position: little finger on C3, thumb on G3 – one octave below the right hand. Middle C (C4) stays free.')}

For most people the left hand is clumsier at first – especially the ring finger and little finger. That passes when it regularly gets tasks of its own. This is why the exercises here follow the same patterns as in unit 2: steps, then thirds.

Watch your fourth finger: it should press the key by itself, without the wrist helping.`),

  'u3-melodie-links': en('The left hand sings', ['Play two melodies with the left hand from notation', 'Read as fluently in the bass clef as in the treble clef'], (f) => `
Most of the time the left hand accompanies. But it learns to read best when it gets the melody itself.

**“Au clair de la lune”** begins with three Cs – finger 5 stays on the key and strikes it again. You know **“Frère Jacques”**; here you play the opening. Both songs consist of steps and one third.

${f('Frère Jacques, left hand: three steps up, then the third back down to C')}

Read just as you do in the right hand: landmark note (C in the second space), direction, distance. If you notice that you are “working the notes out from the right hand”, take the tempo down – the bass clef should get a picture of its own.

The **reading piece “In the Cellar”** is unfamiliar and stays entirely in the left hand.`),

  'u3-abwechselnd': en('Hands taking turns', ['Move between the staves of the grand staff', 'Read rests in one hand as “the other one’s turn”', 'Make up an answer of your own'], (f) => `
Now both staves stand one below the other. Whatever is vertically aligned happens at the same time – but for now only one hand plays at a time, the other one has a **rest**.

${f('Question in the right hand, answer in the left. The whole rest means: this hand waits for one bar.')}

Keep both hands in their position from the start, even when one of them is doing nothing. Your eyes move between the staves; your hands stay where they are.

With “hands separately” on the practice screen you can prepare each hand on its own. The star is awarded for both together.

**Make something up:** Play a short question of three or four notes from the C position with your right hand – and answer with the left, without notation. An answer sounds finished when it ends on C. Two minutes are enough. Nobody grades this; your ear learns more from it than from any exercise.`,
    ['Played three questions and answers of my own', 'Ended one answer on C on purpose – and one on purpose not']),

  'u3-klaviersystem': en('Octaves and their names', ['Tell C3, C4 and C5 apart', 'Find the notes around middle C in both clefs'], (f) => `
The same seven note names repeat in every **octave**. To tell them apart, the octaves are numbered; a new number begins at every C:

| Written | Name | Where |
|---|---|---|
| C2 | low C | two octaves below middle C |
| C3 | bass C | one octave below middle C |
| C4 | middle C | in the middle of the keyboard |
| C5 | treble C | one octave above middle C |

${f('Four Cs, four names. Between two keys of the same name lies one octave.', { keys: 'c,=C2 c=C3 c\'=C4 c\'\'=C5' })}

German-speaking countries use a different system: there middle C is **c¹**, the C below it a small **c** and the one below that a capital **C**. In Settings you can switch the notation.

**Around middle C** the two staves meet. You can write the notes there in either clef:

${f('At the top of the bass clef: A, B and middle C. The treble clef carries on from there.')}

The note-reading trainer always asks for the key in the **right octave** – that is exactly what reading is about: a position on the staff → one particular key.`),

  // ------------------------------------------------------------------ unit 4: both hands

  'u4-gegenbewegung': en('Both hands at once: mirror image', ['Play both hands at the same time with the same fingers', 'Read vertically: what falls together?', 'Feel the difference between contrary and parallel motion'], (f) => `
Both hands rest in their C position: the right thumb on C4, the left little finger on C3.

${f('Both hands in the C position. The two thumbs face each other: the left one on G3, the right one on C4.')}

The easiest way to move both hands at the same time: **the same fingers at the same moment**. Both thumbs begin, both little fingers arrive last. The hands move apart and back together – like a mirror image. This is called **contrary motion**.

${f('Contrary motion: the same finger numbers, the hands move apart')}

In the notation, notes that sound together stand **exactly one above the other**. From now on, read not only from left to right but also from bottom to top.

In the second exercise both hands move in the same direction: **parallel motion**. This feels harder because different fingers now play at the same time: the thumb in the right hand, the little finger in the left. Take it more slowly.

**How to proceed:** each hand alone, then together in learn mode – the app waits at every point until both notes are there – and only then with the metronome.`),

  'u4-zusammen': en('Melody and root note', ['Play a melody in the right hand with long notes in the left', 'Take out a difficult spot instead of repeating everything'], (f) => `
The simplest way to play a song with two hands: the right hand plays the melody, the left hand holds a long note underneath – the **root** of the harmony (here C or G).

${f('On beat one both hands press together, then the right hand plays on while the left holds')}

What is new is the coordination: the left hand has to stay down while the right hand moves. At first it wants to twitch along – that is normal.

**How to proceed:**

1. Right hand alone until it feels easy. Left hand alone (that is quickly done).
2. Together in learn mode.
3. Only then with the metronome.

If it gets stuck when the hands are together: do not repeat it faster, but take out that **one spot**. This is what the loop over single bars is for.`),

  'u4-versetzen': en('The same song, a new position', ['Play a well-known melody starting from a different note', 'Read distances instead of “finger 3 = E”'], (f) => `
Until now your thumb has always rested on middle C. If you stay there for long, you secretly learn “finger 3 = E” – and then you read fingers instead of notes. A simple trick helps against that: **the same song from a different note**.

Place the thumb of your right hand on **G4** – your second landmark note. The five fingers now rest on G4 A4 B4 C5 D5.

${f('The G position of the right hand: the same hand shape, four white keys further to the right. The thumb now rests on G4.')}

${f('“Mary Had a Little Lamb” now starts on B (finger 3). The pattern of steps is the same.')}

The notation has slid upwards; the **distances have stayed the same**: step, step, step – and later the same third. If you read distances, the new picture is familiar at once. That is exactly the point of this lesson.

The G position gets a lesson of its own in unit 5, then for the left hand as well.`),

  'u4-achtel': en('Eighth notes', ['Count eighth notes as half beats: “1 and 2 and”', 'Play even eighth notes with the metronome'], (f) => `
An **eighth note** lasts half a beat; two eighth notes fill one quarter note. It has a small flag on its stem. When several follow each other, the flags are joined into a **beam**.

${f('Two eighth notes share one beat. The “+” is the “and”.')}

Count “**1 and 2 and 3 and 4 and**”. The numbers fall on the metronome, the “ands” exactly in between.

The typical mistake: the eighth notes are rushed and the quarter note that follows comes too early. The feedback shows you this as “rushing”. The remedy: set a slower tempo and say the “ands” out loud.

The rhythm trainer practises patterns like these on a single key – with no pitches at all.`,
    ['Clapped the rhythm first and counted “1 and 2 and” out loud', 'Counted out loud while playing']),

  'u4-pausen': en('Rests', ['Read quarter, half and whole rests', 'Count rests actively and let go of notes in time'], (f) => `
Rests are music: counted silence. Every note value has a rest of the same length.

${f('Quarter rest (1 beat), half rest (2 beats, sits on the line), whole rest (hangs, fills the bar)')}

You already met the **quarter rest** – the little zigzag – in the first week. Now you count it precisely: for one beat nothing sounds.

Two things matter:

- **Keep counting.** The pulse runs straight through the rest.
- **Let go.** A note that sounds on into the rest is too long.

That is why in the exercise “Counting through the rests” the **duration** counts too: a note that reaches well into the rest, or stays far too short, makes the run unclean – that is exactly the subject here.`),

  'u4-dreiertakt': en('3/4 time', ['Count and stress in three-four time', 'Read the dotted half note (3 beats)'], (f) => `
In **3/4 time** every bar has three quarter notes: “**1** – 2 – 3”, with the stress on beat one. This is waltz time.

${f('Three quarter notes per bar. The dotted half note fills the whole bar.')}

The **dotted half note** is new: a dot after a note lengthens it by half its value. Half note (2) + dot (1) = **3 beats**, a whole bar.

The metronome stresses beat one. The count-in in play mode now has three beats.

**“Cuckoo, Cuckoo”** (“Kuckuck, Kuckuck, ruft’s aus dem Wald”) is sung to an Austrian folk tune from the early 19th century; the German poet Hoffmann von Fallersleben wrote the words in 1835. The cuckoo’s call at the beginning consists of two quarter notes and a quarter rest: G4 – E4 – silence. Later in the song it calls more broadly: a half note and a quarter note. The left hand holds the root for the whole bar.`,
    ['Counted “1 – 2 – 3” out loud and stressed beat one']),

  'u4-haltebogen': en('The tie', ['Read two notes of the same pitch as one long note', 'Hold across the bar line and keep counting'], (f) => `
A curved line between two notes of the **same pitch** joins them into a single note: strike only once and hold for both values. This is how a note can sound across the bar line.

${f('The E sounds for four beats: two in the first bar, two in the next. Do not strike it again.')}

Count straight through the tie. The most common mistake is to strike the second note after all – the hand sees a note and wants to play.

In “Holding across the bar line” the **duration** counts towards a clean run: if you let go of the tied note too early, you have not held it.

A curved line between **different** notes looks similar but means something else. It comes in unit 5.`),

  'u4-stuecke': en('Songs with both hands', ['Play three pieces with both hands in tempo', 'Reach a small stretch beyond the five-finger position'], (f) => `
**“Lightly Row”** (the German children’s song “Hänschen klein”) stays entirely in the C position. **“Frère Jacques”** needs A4 in one place – one note above the position. The written fingering takes care of that: G4 is played with the 4th finger there, so the 5th can reach A4. The hand stretches briefly instead of jumping. The low G at the end (“ding, dang, dong”) is taken by the thumb of the left hand.

${f('Frère Jacques: G with the 4th finger so that the 5th reaches A')}

The **Largo** comes from Dvořák’s “New World” Symphony. It is a calm, spacious melody – play it legato and really let the half notes ring out.

Fingerings are not compulsory, but the written ones are tried and tested. What matters is that you use **the same one every time** – only then can the movement become automatic.

When these pieces have two stars, you have reached the first big milestone: you play with two hands from notation.

**Once without the screen:** Copy out one of the pieces or print it, and play it from paper. That is the most honest test of whether you are learning to play the piano – or just to operate this app.`),
};
