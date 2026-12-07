// Scores of units 9–16 (months 5–12). Text format: ../parser.ts.

import { S, V } from './registry.js';

// ------------------------------------------------------------------ unit 9: minor positions and transposing

S('u9-d-moll-lage', 'd-Moll-Lage', 'lesen', 'uebung', { tempo: 76 }, `
R: d'4-1 e' f' g' | a'2-5 f'2 | g'4 e' f' d' | d'1 |
L: d1-5 | a1-1 | a1 | d1 |`);

S('u9-e-moll-lage', 'e-Moll-Lage', 'lesen', 'uebung', { tempo: 76, keySig: 1 }, `
R: e'4-1 fis' g' a' | h'2-5 g'2 | a'4 fis' g' e' | e'1 |
L: e1-5 | h1-1 | h1 | e1 |`);

V('u9-abendlied-d', 'Abendlied in d-Moll', 'u8-abendlied', 5);
V('u9-largo-g', 'Largo in der G-Lage', 'u4-largo', 7);
V('u9-largo-f', 'Largo in der F-Lage', 'u4-largo', 5);

// ------------------------------------------------------------------ unit 10: inversions and minor chords

S('u10-umkehrungen', 'C-Dur in drei Stellungen', 'begleiten', 'technik', { tempo: 60 }, `
R: <c'-1 e'-3 g'-5>2 <e'-1 g'-2 c''-5>2 | <g'-1 c''-3 e''-5>2 <e'-1 g'-2 c''-5>2 | <c'-1 e'-3 g'-5>1 |
A: C:1 | C:1 | C:1`);

S('u10-umkehrungen-links', 'C-Dur in drei Stellungen, linke Hand', 'begleiten', 'technik', { tempo: 60 }, `
L: <c-5 e-3 g-1>2 <e-5 g-3 c'-1>2 | <g-5 c'-2 e'-1>2 <e-5 g-3 c'-1>2 | <c-5 e-3 g-1>1 |
A: C:1 | C:1 | C:1`);

S('u10-kadenz-a-moll', 'Kadenz in a-Moll: Am – Dm – E7', 'begleiten', 'uebung', { tempo: 60 }, `
L: <a,-5 c-3 e-1>1 | <a,-5 d-2 f-1>1 | <a, c e>1 | <gis,-5 d-2 e-1>1 | <a, c e>2 <a, d f>2 | <a, c e>2 <gis, d e>2 | <a, c e>1 |
A: Am:1 | Dm:1 | Am:1 | E7:1 | Am:2 Dm:2 | Am:2 E7:2 | Am:1`);

S('u10-kadenz-c', 'Kadenz I–IV–V7–I in C-Dur', 'begleiten', 'uebung', { tempo: 60 }, `
R: <c'-1 e'-3 g'-5>2 <c'-1 f'-3 a'-5>2 | <h-1 f'-4 g'-5>2 <c'-1 e'-3 g'-5>2 |
L: c2-5 f2-2 | g2-1 c2-5 |
A: C:2 F:2 | G7:2 C:2`);

S('u10-kadenz-g', 'Kadenz I–IV–V7–I in G-Dur', 'begleiten', 'uebung', { tempo: 60, keySig: 1 }, `
R: <h-1 d'-2 g'-5>2 <c'-1 e'-3 g'-5>2 | <c'-1 d'-2 fis'-4>2 <h-1 d'-2 g'-5>2 |
L: g2-1 c2-5 | d2-4 g2-1 |
A: G:2 C:2 | D7:2 G:2`);

V('u10-kadenz-f', 'Kadenz I–IV–V7–I in F-Dur', 'u10-kadenz-c', 5);

S('u10-sailor', 'What Shall We Do with the Drunken Sailor', 'begleiten', 'stueck', { tempo: 92, license: 'Shanty (trad., 19. Jh.), gemeinfrei; eingerichtet' }, `
R: a'4-5 a'8 a' a'4 a'8 a' | a'4 d'-1 f'-3 a'-5 | g'4-5 g'8 g' g'4 g'8 g' | g'4 c'-1 e'-3 g'-5 |
L: <d-5 f-3 a-1>1 | <d f a>1 | <c-5 e-3 g-1>1 | <c e g>1 |
A: Dm:1 | Dm:1 | C:1 | C:1 |
R: a'4-5 a'8 a' a'4 a'8 a' | a'4-2 h'-3 c''-4 d''-5 | c''4-4 a'-3 g'-2 e'-1 | d'2-2 d'2 |
L: <d f a>1 | <d f a>1 | <c e g>1 | <d f a>1 |
A: Dm:1 | Dm:1 | C:1 | Dm:1`);

// ------------------------------------------------------------------ unit 11: scales and broken triads

S('u11-g-dur-rechts', 'G-Dur-Tonleiter rechts', 'technik', 'technik', { tempo: 72, keySig: 1 }, `
R: g'4-1 a'-2 h'-3 c''-1 | d''-2 e''-3 fis''-4 g''-5 | fis''-4 e''-3 d''-2 c''-1 | h'-3 a'-2 g'2-1 |`);

S('u11-g-dur-links', 'G-Dur-Tonleiter links', 'technik', 'technik', { tempo: 72, keySig: 1 }, `
L: g,4-5 a,-4 h,-3 c-2 | d-1 e-3 fis-2 g-1 | fis-2 e-3 d-1 c-2 | h,-3 a,-4 g,2-5 |`);

S('u11-f-dur-rechts', 'F-Dur-Tonleiter rechts', 'technik', 'technik', { tempo: 72, keySig: -1 }, `
R: f'4-1 g'-2 a'-3 b'-4 | c''-1 d''-2 e''-3 f''-4 | e''-3 d''-2 c''-1 b'-4 | a'-3 g'-2 f'2-1 |`);

S('u11-f-dur-links', 'F-Dur-Tonleiter links', 'technik', 'technik', { tempo: 72, keySig: -1 }, `
L: f,4-5 g,-4 a,-3 b,-2 | c-1 d-3 e-2 f-1 | e-2 d-3 c-1 b,-2 | a,-3 g,-4 f,2-5 |`);

S('u11-a-moll-natuerlich', 'a-Moll-Tonleiter (natürlich)', 'technik', 'technik', { tempo: 72 }, `
R: a'4-1 h'-2 c''-3 d''-1 | e''-2 f''-3 g''-4 a''-5 | g''-4 f''-3 e''-2 d''-1 | c''-3 h'-2 a'2-1 |`);

S('u11-a-moll-harmonisch', 'a-Moll-Tonleiter (harmonisch)', 'technik', 'technik', { tempo: 66 }, `
R: a'4-1 h'-2 c''-3 d''-1 | e''-2 f''-3 gis''-4 a''-5 | gis''-4 f''-3 e''-2 d''-1 | c''-3 h'-2 a'2-1 |`);

S('u11-a-moll-links', 'a-Moll-Tonleiter (harmonisch), linke Hand', 'technik', 'technik', { tempo: 66 }, `
L: a,4-5 h,-4 c-3 d-2 | e-1 f-3 gis-2 a-1 | gis-2 f-3 e-1 d-2 | c-3 h,-4 a,2-5 |`);

S('u11-c-dur-achtel', 'C-Dur in Achteln', 'technik', 'technik', { tempo: 60 }, `
R: c'8-1 d'-2 e'-3 f'-1 g'-2 a'-3 h'-4 c''-5 | h'-4 a'-3 g'-2 f'-1 e'-3 d'-2 c'4-1 |
R: c'8-1 d' e' f'-1 g' a' h' c''-5 | h'-4 a' g' f'-1 e'-3 d' c'4-1 |`);

S('u11-c-dur-2-oktaven', 'C-Dur-Tonleiter über zwei Oktaven', 'technik', 'technik', { tempo: 60 }, `
R: c'8-1 d'-2 e'-3 f'-1 g'-2 a'-3 h'-4 c''-1 | d''-2 e''-3 f''-1 g''-2 a''-3 h''-4 c'''-5 h''-4 |
R: a''8-3 g''-2 f''-1 e''-3 d''-2 c''-1 h'-4 a'-3 | g'-2 f'-1 e'-3 d'-2 c'2-1 |`);

S('u11-arpeggio-c', 'Gebrochener C-Dur-Dreiklang', 'technik', 'technik', { tempo: 66 }, `
R: c'8-1 e'-2 g'-3 c''-5 g'-3 e'-2 c'4-1 | c'8-1 e'-2 g'-3 c''-5 g'-3 e'-2 c'4-1 | r1 | r1 |
L: r1 | r1 | c8-5 e-4 g-2 c'-1 g-2 e-4 c4-5 | c8 e g c' g e c4 |`);

S('u11-arpeggio-am', 'Gebrochener a-Moll-Dreiklang', 'technik', 'technik', { tempo: 66 }, `
R: a'8-1 c''-2 e''-3 a''-5 e''-3 c''-2 a'4-1 | a'8 c'' e'' a'' e'' c'' a'4 | r1 | r1 |
L: r1 | r1 | a,8-5 c-4 e-2 a-1 e-2 c-4 a,4-5 | a,8 c e a e c a,4 |`);

// ------------------------------------------------------------------ unit 12: independent hands

S('u12-kanon', 'Kleiner Kanon', 'lesen', 'stueck', { tempo: 84 }, `
R: c'4-1 d' e' c' | e'4 f' g'2 | g'4 f' e' d' | e'2 c'2 | g'4-5 g' e' e' | e'2 c'2 | g'4 f' e' d' | e'2 g'2 | c'1 |
L: r1 | c4-5 d e c | e4 f g2 | g4 f e d | e2 c2 | g4-1 g e e | e2 c2 | g4 f e d | c1 |`);

S('u12-andantino', 'Zwei Stimmen: Andantino', 'lesen', 'stueck', { tempo: 80 }, `
R: e'2-3 g'2-5 | f'4-4 e' d'2 | e'2 g'2 | d'1-2 | e'2 g'2 | f'4 e' d' f' | e'2 d'2 | c'1 |
L: c4-5 g-1 e-3 g | d2-4 g2-1 | c4 g e g | g4-1 f e d | c4 g e g | d2 g2 | c4 e g2 | c1 |`);

S('u12-legato-staccato', 'Rechts gebunden, links getupft', 'technik', 'technik', { tempo: 72, durationCounts: true }, `
R: c'4-1( d' e' f') | g'2-5( e'2) | g'4( f' e' d') | c'1 |
L: c4-5-. g-1-. c-. g-. | c4-. g-. c-. g-. | c4-. g-. c-. g-. | c1 |`);

S('u12-alberti', 'Alberti-Begleitung', 'begleiten', 'uebung', { tempo: 60 }, `
L: c8-5 g-1 e-3 g-1 c g e g | h,-5 g-1 f-2 g-1 h, g f g | c g e g c g e g | <c e g>1 |
A: C:1 | G7:1 | C:1 | C:1`);

S('u12-alberti-stueck', 'Melodie über Alberti-Bass', 'begleiten', 'stueck', { tempo: 66 }, `
R: g'2-5 e'2-3 | f'2-4 d'2-2 | e'4 f' g' e' | d'1 |
L: c8-5 g-1 e-3 g c g e g | h,8-5 g-1 f-2 g h, g f g | c8 g e g c g e g | h,8 g f g h, g f g |
A: C:1 | G7:1 | C:1 | G7:1 |
R: g'2 e'2 | f'4 e' d' f' | e'4 g' f' d' | c'1 |
L: c8 g e g c g e g | h,8 g f g h, g f g | c8 g e g h, g f g | <c e g>1 |
A: C:1 | G7:1 | C:2 G7:2 | C:1`);

// ------------------------------------------------------------------ unit 13: lead sheets and pedal

S('u13-grundton-quinte', 'Begleitmuster Grundton–Quinte', 'begleiten', 'uebung', { tempo: 80 }, `
R: e'2-2 g'2-4 | a'2-5 g'2-4 | f'2-3 d'2-1 | e'1-2 |
L: c4-5 g-1 c g | f,-5 c-1 c-5 g-1 | g,-5 d-1 g, d | c1-5 |
A: C:1 | F:2 C:2 | G7:1 | C:1`);

S('u13-walzer', 'Walzer-Begleitung', 'begleiten', 'uebung', { tempo: 100, timeSig: [3, 4] }, `
R: e'2.-3 | d'2.-2 | f'2.-4 | e'2. |
L: c4-5 <e-3 g-1> <e g> | h,-5 <f-2 g-1> <f g> | h, <f g> <f g> | c <e g> <e g> |
A: C:2. | G7:2. | G7:2. | C:2.`);

// tune "New Britain" (USA, printed 1829/1835), words by John Newton (1779); melody as in the common hymnal form
// (Wikipedia, "Amazing Grace"); accompaniment written for this course. The left hand lies an octave below the
// melody's lowest notes c' and d', so that the two hands never need the same key.
S('u13-amazing-grace', 'Amazing Grace (mit Walzer-Begleitung)', 'begleiten', 'stueck',
  { tempo: 84, timeSig: [3, 4], keySig: -1, pickup: 1, license: 'Melodie „New Britain“ (USA, 1829), gemeinfrei; eingerichtet' }, `
R: c'4-1 | f'2-3 a'8-5 f'-3 | a'2-5 g'4-4 | f'2-3 d'4-2 | c'2-1 c'4-1 | f'2-1 a'8-3 f'-1 | a'2-3 g'4-2 | c''2.-5~ | c''2 a'4-3 |
L: r4 | f,4-5 <a,-3 c-1>2 | f,4 <a, c>2 | f,4 <b,-2 d-1>2 | f,4 <a,-3 c-1>2 | f,4 <a, c>2 | f,4 <a, c>2 | e,4-5 <g,-3 c-1>2 | e,4 <g, c>2 |
A: _:4 | F:2. | F:2. | Bb:2. | F:2. | F:2. | F:2. | C:2. | C:2. |
R: c''4.-5 a'8-3 c''-5 a'-3 | f'2-2 c'4-1 | d'4.-2 f'8-3 f' d'-2 | c'2-1 c'4 | f'2-3 a'8-5 f'-3 | a'2-5 g'4-4 | f'2.-3~ | f'2 |
L: f,4-5 <a,-3 c-1>2 | f,4 <a, c>2 | f,4 <b,-2 d-1>2 | f,4 <a,-3 c-1>2 | f,4 <a, c>2 | e,4-5 <g,-3 c-1>2 | f,4-5 <a,-3 c-1>2 | <f,-5 c-1>2 |
A: F:2. | F:2. | Bb:2. | F:2. | F:2. | C:2. | F:2. | F:2`);

S('u13-pedal', 'Akkorde mit Pedal verbinden', 'technik', 'technik', { tempo: 60 }, `
R: e'2-2 g'2-4 | f'2-3 a'2-5 | d'2-1 f'2-3 | e'1-2 |
L: <c-5 e-3 g-1>1 | <c-5 f-2 a-1>1 | <h,-5 f-2 g-1>1 | <c e g>1 |
A: C:1 | F:1 | G7:1 | C:1 |
P: ped:1 | ped:1 | ped:1 | ped:1`);

S('u13-abendstimmung', 'Abendstimmung (mit Pedal)', 'technik', 'stueck', { tempo: 66 }, `
R: e'2-1 g'2-3 | a'2-4 e'2-1 | f'2-2 a'2-4 | g'1-3 | e'2 g'2 | a'2 h'2-5 | a'2-4 g'4 f' | e'1-1 |
L: c4-5 g-2 c'-1 g | a,4-5 e-2 a-1 e | f,4-5 c-2 f-1 c | g,4-5 d-2 g-1 d | c4 g c' g | a,4 e a e | f,4-5 c-2 g,-5 d-2 | <c-5 g-2 c'-1>1 |
A: C:1 | Am:1 | F:1 | G:1 | C:1 | Am:1 | F:2 G:2 | C:1 |
P: ped:1 | ped:1 | ped:1 | ped:1 | ped:1 | ped:1 | ped:2 ped:2 | ped:1`);

// ------------------------------------------------------------------ unit 14: rhythm II and expression

S('u14-sechzehntel-klopfen', 'Sechzehntel zählen: 1 e und e', 'rhythmus', 'uebung', { tempo: 60 }, `
R: g'4-2 g'8 g' g'16 g' g' g' g'4 | g'16 g' g' g' g'8 g' g'2 | g'8 g' g'16 g' g' g' g'8 g' g'4 | g'1 |`);

S('u14-sechzehntel-lauf', 'Sechzehntel im Fünftonraum', 'rhythmus', 'uebung', { tempo: 60 }, `
R: c'16-1 d' e' f' g'4-5 g'16 f' e' d' c'4 | c'16 d' e' f' g' f' e' d' c'2 | c'8 e' g'16 f' e' d' c'4 r | c'1 |`);

S('u14-synkope', 'Synkope und Nachschlag', 'rhythmus', 'uebung', { tempo: 66 }, `
R: g'8-2 g'4 g'8 g'4 g' | g'8 g'4 g'8 g'2 | r8 g' r g' g'2 | g'8 g'4 g'8 g'2 |`);

S('u14-sechsachtel-zaehlen', 'Sechsachteltakt zählen', 'rhythmus', 'uebung', { tempo: 60, timeSig: [6, 8] }, `
R: g'8-2 g' g' g' g' g' | g'4. g'4. | g'4 g'8 g'4 g'8 | g'2. |`);

S('u14-barkarole', 'Barkarole', 'lesen', 'stueck', { tempo: 60, timeSig: [6, 8] }, `
R: e'8-3 f' g' g'4 e'8 | f'8-4 e' d' d'4. | e'8 f' g' g'4 e'8 | d'4-2 e'8 c'4. |
L: c2.-5 | g2.-1 | c2. | g4. c4. |
R: g'8-5 f' e' e'4 c'8 | d'8 e' f' f'4. | e'8 f' g' f'4 d'8 | c'2. |
L: c2. | g2. | c4. g4. | c2. |`);

S('u14-wiederholung', 'Wiederholung mit zwei Schlüssen', 'lesen', 'uebung', { tempo: 80, fermataCounts: true }, `
R: |: e'4-3 g' f' e' | d'4 f' e' d' | [1 c'4 e' g'2 :| [2 c'4 d' c'2-^ |
L: |: c1-5 | g1-1 | [1 c1 :| [2 c1-^ |`);

// ------------------------------------------------------------------ unit 15: first original pieces

S('u15-etuede', 'Kleine Etüde (Fingerwechsel)', 'technik', 'stueck', { tempo: 80 }, `
R: c'8-1 e'-3 d'-2 f'-4 e'-3 g'-5 f'-4 d'-2 | e'-3 g'-5 f'-4 d'-2 c'2-1 | d'8-2 f'-4 e'-3 g'-5 f'-4 d'-2 e'-3 c'-1 | d'-2 h-1 d'-2 f'-4 e'2-3 |
L: <c-5 g-1>1 | <c e g>1 | <h,-5 f-2 g-1>1 | <h,-5 f-2 g-1>2 <c-5 e-3 g-1>2 |`);

S('u15-menuett', 'Menuett G-Dur (Takte 1–8)', 'lesen', 'stueck',
  { tempo: 100, timeSig: [3, 4], keySig: 1, composer: 'Christian Petzold', license: 'Petzold, Menuett BWV Anh. 114 (um 1725, früher J. S. Bach zugeschrieben), gemeinfrei' }, `
R: d''4-5 g'8-1 a' h' c'' | d''4-5 g'-1 g' | e''4-3 c''8-1 d'' e'' fis'' | g''4-5 g'-1 g' |
L: g2-5 a4-4 | h2.-3 | c'2.-2 | h2.-3 |
R: c''4-4 d''8 c'' h' a' | h'4-3 c''8 h' a' g' | fis'4-2 g'8 a' h' g' | a'2.-4 |
L: a2.-4 | g2.-5 | d'4-1 h-3 g-5 | d'4-1 d8-5 c'-1 h-2 a-3 |`);

// notes checked against the Mutopia edition (public domain); the held notes of the left hand are
// left to the pedal here
S('u15-praeludium', 'Präludium C-Dur BWV 846 (Takte 1–4)', 'lesen', 'stueck',
  { tempo: 56, composer: 'Johann Sebastian Bach', license: 'Bach, Das Wohltemperierte Klavier I (1722), gemeinfrei; Haltetöne der linken Hand dem Pedal überlassen' }, `
R: r8 g'16-1 c''-2 e''-4 g' c'' e'' r8 g'16 c'' e'' g' c'' e'' | r8 a'16-1 d''-2 f''-4 a' d'' f'' r8 a'16 d'' f'' a' d'' f'' |
L: c'16-2 e'-1 r8 r4 c'16 e' r8 r4 | c'16-2 d'-1 r8 r4 c'16 d' r8 r4 |
P: ped:2 ped:2 | ped:2 ped:2 |
R: r8 g'16-1 d''-3 f''-5 g' d'' f'' r8 g'16 d'' f'' g' d'' f'' | r8 g'16-1 c''-2 e''-4 g' c'' e'' r8 g'16 c'' e'' g' c'' e'' |
L: h16-2 d'-1 r8 r4 h16 d' r8 r4 | c'16-2 e'-1 r8 r4 c'16 e' r8 r4 |
P: ped:2 ped:2 | ped:2 ped:2`);

// ------------------------------------------------------------------ unit 16: target piece and outlook

S('u16-blattspiel-1', 'Blattspiel-Probe: unbekannte Melodie', 'lesen', 'uebung', { tempo: 72 }, `
R: e'4-3 g' f' d' | e'2 c'2 | d'4 f' e' g' | f'2 d'2 | e'4 c' d' e' | f' g' e'2 | d'4 e' f' d' | c'1 |
L: c1-5 | c2 e2 | g1 | g2 f2 | c1 | d2 c2 | g1 | c1 |`);

// the reachable target piece for the end of year one: the tune in its older Dorian form (F sharp)
S('u16-greensleeves', 'Greensleeves', 'lesen', 'stueck',
  { tempo: 96, timeSig: [3, 4], pickup: 1, license: 'Volkslied (England, 16. Jh.), gemeinfrei; eingerichtet' }, `
R: a'4-1 | c''2-2 d''4-3 | e''4.-4 fis''8-5 e''4-4 | d''2-3 h'4-2 | g'4.-1 a'8-2 h'4-3 | c''2-4 a'4-2 | a'4.-2 gis'8-1 a'4-2 | h'2-3 gis'4-1 | e'2-1 a'4-1 |
L: r4 | a,4-5 e-2 a-1 | a,4 e a | g,4-5 d-2 g-1 | g,4 d g | a,4-5 e a | a,4 e a | e,4-5 h,-2 e-1 | e,4 h, e |
A: _:4 | Am:2. | Am:2. | G:2. | G:2. | Am:2. | Am:2. | E:2. | E:2. |
P: _:4 | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. |
R: c''2-2 d''4-3 | e''4.-4 fis''8-5 e''4-4 | d''2-3 h'4-2 | g'4.-1 a'8-2 h'4-3 | c''4.-5 h'8-4 a'4-3 | gis'4.-2 fis'8-1 gis'4-2 | a'2.-3 | a'2. |
L: a,4-5 e a | a,4 e a | g,4-5 d g | g,4 d g | a,4-5 e a | e,4-5 h, e | a,4-5 e a | a,2. |
A: Am:2. | Am:2. | G:2. | G:2. | Am:2. | E:2. | Am:2. | Am:2. |
P: ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. |
R: g''2.-5 | g''4.-5 fis''8-4 e''4-3 | d''2-2 h'4-1 | g'4.-1 a'8-2 h'4-3 | c''2-4 a'4-2 | a'4.-2 gis'8-1 a'4-2 | h'2-3 gis'4-1 | e'2.-1 |
L: c4-5 g-2 c'-1 | c4 g c' | g,4-5 d g | g,4 d g | a,4-5 e a | a,4 e a | e,4-5 h, e | e,4 h, e |
A: C:2. | C:2. | G:2. | G:2. | Am:2. | Am:2. | E:2. | E:2. |
P: ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. |
R: g''2.-5 | g''4.-5 fis''8-4 e''4-3 | d''2-2 h'4-1 | g'4.-1 a'8-2 h'4-3 | c''4.-5 h'8-4 a'4-3 | gis'4.-2 fis'8-1 gis'4-2 | a'2.-3~ | a'2 |
L: c4-5 g c' | c4 g c' | g,4-5 d g | g,4 d g | a,4-5 e a | e,4-5 h, e | a,4-5 e a | a,2 |
A: C:2. | C:2. | G:2. | G:2. | Am:2. | E:2. | Am:2. | Am:2
P: ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2. | ped:2`);

S('u16-elise', 'Für Elise (Anfang)', 'lesen', 'stueck',
  { tempo: 60, timeSig: [3, 8], pickup: 0.5, composer: 'Ludwig van Beethoven', license: 'Beethoven, WoO 59 (1810), gemeinfrei; Takte 1–8' }, `
R: e''16-5 dis''-4 | e''-5 dis''-4 e''-5 h'-2 d''-4 c''-3 | a'8-1 r16 c'-1 e'-2 a'-3 | h'8-4 r16 e'-1 gis'-3 h'-4 | c''8-5 r16 e'-1 e''-5 dis''-4 |
L: r8 | r4. | a,16-5 e-2 a-1 r r8 | e,16-5 e-2 gis-1 r r8 | a,16-5 e-2 a-1 r r8 |
R: e''16-5 dis''-4 e''-5 h'-2 d''-4 c''-3 | a'8-1 r16 c'-1 e'-2 a'-3 | h'8-4 r16 e'-1 c''-3 h'-2 | a'4-1 |
L: r4. | a,16-5 e-2 a-1 r r8 | e,16-5 e-2 gis-1 r r8 | a,16-5 e-2 a-1 r |`);
