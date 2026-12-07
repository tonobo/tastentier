// English titles and licence lines of the curriculum scores (scores-*.ts), keyed by score id. Notes, ids, tempo
// and everything else are shared with the German data; read through `localizedScore` / `scoreTitle` (./l10n.ts).
//
// Songs carry their well-known English title where one exists (the original title follows in brackets where it
// helps to recognise the tune). Octaves are written in scientific pitch notation (C4 = middle C).

export const SCORE_TITLE_EN: Record<string, string> = {
  // ---------------------------------------------------------------- unit 1: keyboard and pulse
  'u1-finger-rechts': 'Five fingers, five keys',
  'u1-schwarze-tasten': 'Twos and Threes',
  'u1-c-finden': 'Find every C',
  'u1-weisse-tasten': 'C D E – F G A B',
  'u1-puls-viertel': 'Pulse: quarter, half and whole notes',
  'u1-puls-links': 'Pulse with the left hand',

  // ---------------------------------------------------------------- unit 2: C position, right hand
  'u2-leitnoten': 'Landmark notes C4 and G4',
  'u2-schritte': 'Steps',
  'u2-treppauf': 'Upstairs, downstairs',
  'u2-lamm': 'Mary Had a Little Lamb',
  'u2-terzen': 'Skips',
  'u2-fuenfton': 'Five-finger position, legato',
  'u2-lese-1': 'Reading piece 1: A Stroll',
  'u2-freude': 'Ode to Joy (part 1, simplified)',
  'u2-lese-2': 'Reading piece 2: Hopping',
  'u2-echo': 'Echo: loud and soft',

  // ---------------------------------------------------------------- unit 3: C position, left hand
  'u3-leitnoten-bass': 'Landmark notes C3 and F3',
  'u3-zwei-c': 'C3 and middle C',
  'u3-schritte-links': 'Steps, left hand',
  'u3-terzen-links': 'Skips, left hand',
  'u3-fuenfton-links': 'Five-finger position, left hand',
  'u3-mondschein': 'Au clair de la lune (opening, left hand)',
  'u3-jakob-links': 'Frère Jacques (opening, left hand)',
  'u3-lese-3': 'Reading piece 3: In the Cellar',
  'u3-frage-antwort': 'Question and answer',
  'u3-lese-4': 'Reading piece 4: Dialogue',

  // ---------------------------------------------------------------- unit 4: both hands
  'u4-gegenbewegung': 'Mirror image: same fingers, contrary motion',
  'u4-parallel': 'Side by side: parallel motion',
  'u4-lamm-beide': 'Mary Had a Little Lamb with root notes',
  'u4-freude-beide': 'Ode to Joy with root notes (part 1)',
  'u4-lamm-g': 'Mary Had a Little Lamb in the G position',
  'u4-achtel-klopfen': 'Counting eighth notes: 1 and 2 and',
  'u4-achtel-lauf': 'Eighth notes in the five-finger position',
  'u4-pausen': 'Counting through the rests',
  'u4-lese-5': 'Reading piece 5: Pauses for Breath',
  'u4-dreiertakt': 'In three-four time',
  'u4-kuckuck': 'Cuckoo, Cuckoo (Kuckuck, Kuckuck, ruft’s aus dem Wald)',
  'u4-haltebogen': 'Holding across the bar line',
  'u4-lese-6': 'Reading piece 6: Rocking Step',
  'u4-haenschen': 'Lightly Row (Hänschen klein, part 1)',
  'u4-jakob': 'Frère Jacques',
  'u4-largo': 'Largo (theme from the “New World” Symphony, simplified)',

  // ---------------------------------------------------------------- unit 5: new positions, accidentals, articulation
  'u5-g-lage-rechts': 'G position, right hand',
  'u5-g-lage-links': 'G position, left hand',
  'u5-aura-lee': 'Aura Lee (part 1)',
  'u5-quarten-quinten': 'Fourth and fifth',
  'u5-lese-7': 'Reading piece 7: Wide Steps',
  'u5-fis-vorzeichen': 'F sharp: the sharp before the note',
  'u5-aufloesung': 'F sharp and F: the natural sign',
  'u5-d-lage': 'D position',
  'u5-lamm-d': 'Mary Had a Little Lamb in the D position',
  'u5-f-lage': 'F position',
  'u5-freude-f': 'Ode to Joy in the F position',
  'u5-lagenwechsel': 'From C to G and back',
  'u5-weihnachtsmann': 'Twinkle, Twinkle, Little Star (Ah! vous dirai-je, maman)',
  'u5-lese-8': 'Reading piece 8: Six Notes',
  'u5-staccato': 'Short and springy: staccato',
  'u5-bindebogen': 'Slurs: connected and detached',
  'u5-lese-9': 'Reading piece 9: Dance Step',

  // ---------------------------------------------------------------- unit 6: accompanying with chords
  'u6-c-akkord': 'The C major triad',
  'u6-c-g7': 'Changing between C and G7',
  'u6-lamm-akkorde': 'Mary Had a Little Lamb with chords',
  'u6-akkord-viertel': 'Chords on the beat',
  'u6-largo-akkorde': 'Largo (theme) with chords',
  'u6-c-f-g7': 'Three shapes: C – F – G7',
  'u6-weihnachtsmann-akkorde': 'Twinkle, Twinkle, Little Star with chords',
  'u6-lese-10': 'Reading piece 10: Song Without a Name',
  'u6-moll-akkorde': 'Major and minor: C – Am – F – G7',

  // ---------------------------------------------------------------- unit 7: dotted rhythm, upbeat, expression
  'u7-punktiert': 'Dotted quarter notes',
  'u7-freude-original': 'Ode to Joy (part 1, with the dotted rhythm)',
  'u7-saints': 'When the Saints Go Marching In',
  'u7-susanna': 'Oh! Susanna',
  'u7-wellen': 'Waves: growing louder and softer',
  'u7-lese-11': 'Reading piece 11: With a Swing',
  'u7-glocken': 'Bells (with pedal)',

  // ---------------------------------------------------------------- unit 8: C major scale, ledger lines, A minor
  'u8-untersatz': 'Preparing the thumb-under',
  'u8-c-dur-rechts': 'C major scale, right hand',
  'u8-c-dur-links': 'C major scale, left hand',
  'u8-c-dur-gegen': 'C major in contrary motion',
  'u8-c-dur-zusammen': 'C major scale, hands together',
  'u8-hilfslinien-mitte': 'Around middle C',
  'u8-hilfslinien-aussen': 'High above, far below',
  'u8-a-moll-rechts': 'A minor five-finger position, right hand',
  'u8-a-moll-links': 'A minor five-finger position, left hand',
  'u8-moll-dur': 'Minor and major: one note makes the difference',
  'u8-abendlied': 'Evening Song in A minor',
  'u8-lese-12': 'Reading piece 12: Minor Melody',
  'u8-lese-13': 'Reading piece 13: Scale Song',

  // ---------------------------------------------------------------- unit 9: minor positions and transposing
  'u9-d-moll-lage': 'D minor position',
  'u9-e-moll-lage': 'E minor position',
  'u9-abendlied-d': 'Evening Song in D minor',
  'u9-largo-g': 'Largo in the G position',
  'u9-largo-f': 'Largo in the F position',

  // ---------------------------------------------------------------- unit 10: inversions and minor chords
  'u10-umkehrungen': 'C major: root position and two inversions',
  'u10-umkehrungen-links': 'C major: root position and two inversions, left hand',
  'u10-kadenz-a-moll': 'Cadence in A minor: Am – Dm – E7',
  'u10-kadenz-c': 'Cadence I–IV–V7–I in C major',
  'u10-kadenz-g': 'Cadence I–IV–V7–I in G major',
  'u10-kadenz-f': 'Cadence I–IV–V7–I in F major',
  'u10-sailor': 'What Shall We Do with the Drunken Sailor',

  // ---------------------------------------------------------------- unit 11: scales and broken triads
  'u11-g-dur-rechts': 'G major scale, right hand',
  'u11-g-dur-links': 'G major scale, left hand',
  'u11-f-dur-rechts': 'F major scale, right hand',
  'u11-f-dur-links': 'F major scale, left hand',
  'u11-a-moll-natuerlich': 'A minor scale (natural)',
  'u11-a-moll-harmonisch': 'A minor scale (harmonic)',
  'u11-a-moll-links': 'A minor scale (harmonic), left hand',
  'u11-c-dur-achtel': 'C major in eighth notes',
  'u11-c-dur-2-oktaven': 'C major scale over two octaves',
  'u11-arpeggio-c': 'Broken C major triad',
  'u11-arpeggio-am': 'Broken A minor triad',

  // ---------------------------------------------------------------- unit 12: independent hands
  'u12-kanon': 'Little Canon',
  'u12-andantino': 'Two voices: Andantino',
  'u12-legato-staccato': 'Right hand legato, left hand staccato',
  'u12-alberti': 'Alberti accompaniment',
  'u12-alberti-stueck': 'Melody over an Alberti bass',

  // ---------------------------------------------------------------- unit 13: lead sheets and pedal
  'u13-grundton-quinte': 'Accompaniment pattern: root – fifth',
  'u13-walzer': 'Waltz accompaniment',
  'u13-amazing-grace': 'Amazing Grace (with waltz accompaniment)',
  'u13-pedal': 'Connecting chords with the pedal',
  'u13-abendstimmung': 'Evening Mood (with pedal)',

  // ---------------------------------------------------------------- unit 14: rhythm II and expression
  'u14-sechzehntel-klopfen': 'Counting sixteenth notes: 1 e and a',
  'u14-sechzehntel-lauf': 'Sixteenth notes in the five-finger position',
  'u14-synkope': 'Syncopation and offbeat',
  'u14-sechsachtel-zaehlen': 'Counting six-eight time',
  'u14-barkarole': 'Barcarolle',
  'u14-wiederholung': 'Repeat with two endings',

  // ---------------------------------------------------------------- unit 15: first original pieces
  'u15-etuede': 'Little Étude (alternating fingers)',
  'u15-menuett': 'Minuet in G major (bars 1–8)',
  'u15-praeludium': 'Prelude in C major, BWV 846 (bars 1–4)',

  // ---------------------------------------------------------------- unit 16: target piece and outlook
  'u16-blattspiel-1': 'Sight-reading test: an unknown melody',
  'u16-greensleeves': 'Greensleeves',
  'u16-elise': 'Für Elise (opening)',
};

/** English licence lines, keyed by the German line (several scores share one). */
export const LICENSE_EN: Record<string, string> = {
  'Eigene Übung (Tastentier), CC0': 'Original exercise (Tastentier), CC0',
  'Eigenes Stück (Tastentier), CC0': 'Original piece (Tastentier), CC0',
  'Volkslied, gemeinfrei': 'Folk song, public domain',
  'Volkslied, gemeinfrei (Frankreich, 18. Jh.)': 'Folk song, public domain (France, 18th century)',
  'Volkslied, gemeinfrei (Frère Jacques)': 'Folk song, public domain (Frère Jacques)',
  'Volkslied, gemeinfrei (österreichische Volksweise, 19. Jh.)': 'Folk song, public domain (Austrian folk tune, 19th century)',
  'Volkslied, gemeinfrei (Ah! vous dirai-je, maman, Frankreich, 18. Jh.)': 'Folk song, public domain (Ah! vous dirai-je, maman, France, 18th century)',
  'Kinderlied (USA, 19. Jh.), gemeinfrei': 'Children’s song (USA, 19th century), public domain',
  'Beethoven, 9. Sinfonie (1824), gemeinfrei; vereinfacht': 'Beethoven, Symphony No. 9 (1824), public domain; simplified',
  'Beethoven, 9. Sinfonie (1824), gemeinfrei; eingerichtet': 'Beethoven, Symphony No. 9 (1824), public domain; arranged',
  'Dvořák, 9. Sinfonie (1893), gemeinfrei; vereinfacht': 'Dvořák, Symphony No. 9 (1893), public domain; simplified',
  'Dvořák, 9. Sinfonie (1893), gemeinfrei; eingerichtet': 'Dvořák, Symphony No. 9 (1893), public domain; arranged',
  'Poulton (1861), gemeinfrei; eingerichtet': 'Poulton (1861), public domain; arranged',
  'Spiritual (USA, um 1900), gemeinfrei; eingerichtet': 'Spiritual (USA, c. 1900), public domain; arranged',
  'Foster (1848), gemeinfrei; eingerichtet': 'Foster (1848), public domain; arranged',
  'Shanty (trad., 19. Jh.), gemeinfrei; eingerichtet': 'Sea shanty (trad., 19th century), public domain; arranged',
  'Melodie „New Britain“ (USA, 1829), gemeinfrei; eingerichtet': 'Tune “New Britain” (USA, 1829), public domain; arranged',
  'Petzold, Menuett BWV Anh. 114 (um 1725, früher J. S. Bach zugeschrieben), gemeinfrei': 'Petzold, Minuet BWV Anh. 114 (c. 1725, formerly attributed to J. S. Bach), public domain',
  'Bach, Das Wohltemperierte Klavier I (1722), gemeinfrei; Haltetöne der linken Hand dem Pedal überlassen': 'Bach, The Well-Tempered Clavier I (1722), public domain; the held notes of the left hand are left to the pedal',
  'Volkslied (England, 16. Jh.), gemeinfrei; eingerichtet': 'Folk song (England, 16th century), public domain; arranged',
  'Beethoven, WoO 59 (1810), gemeinfrei; Takte 1–8': 'Beethoven, WoO 59 (1810), public domain; bars 1–8',
  generiert: 'generated',
};
