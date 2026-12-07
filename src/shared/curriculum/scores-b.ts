// Scores of units 5–8 (weeks 9–17). Text format: ../parser.ts.

import { S, TRAD, V } from './registry.js';

const LAMM = 'Kinderlied (USA, 19. Jh.), gemeinfrei';
const VOUS = `${TRAD} (Ah! vous dirai-je, maman, Frankreich, 18. Jh.)`;
const LARGO = 'Dvořák, 9. Sinfonie (1893), gemeinfrei; eingerichtet';

// ------------------------------------------------------------------ unit 5: new positions, accidentals, articulation

S('u5-g-lage-rechts', 'G-Lage rechts', 'lesen', 'uebung', { tempo: 76 }, `
R: g'4-1 a' h' c'' | d''2-5 d'' | d''4 c'' h' a' | g'1 |`);

S('u5-g-lage-links', 'G-Lage links', 'lesen', 'uebung', { tempo: 76 }, `
L: g4-5 a h c' | d'2-1 d' | d'4 c' h a | g1 |`);

// first half of the song: it lies completely in the G position
S('u5-aura-lee', 'Aura Lee (1. Teil)', 'lesen', 'stueck', { tempo: 84, composer: 'George R. Poulton', license: 'Poulton (1861), gemeinfrei; eingerichtet' }, `
R: g'4-1 c''-4 h'-3 c''-4 | d''-5 a'-2 d''2-5 | c''4-4 h' a' h' | c''1 |
L: c1-5 | d1-4 | g1-1 | c1-5 |
R: g'4 c'' h' c'' | d'' a' d''2 | c''4 h' a' h' | c''1 |
L: c1 | d1 | g1 | c1 |`);

S('u5-quarten-quinten', 'Quarte und Quinte', 'lesen', 'uebung', { tempo: 72 }, `
R: c'4-1 f'-4 e'-3 c'-1 | c'-1 g'-5 f'-4 d'-2 | g'-5 c'-1 g'-5 d'-2 | c'1-1 |`);

S('u5-lese-7', 'Lesestück 7: Weite Schritte', 'lesen', 'lesestueck', { tempo: 76 }, `
R: c'4-1 f'-4 e' c' | g'2-5 c'2 | d'4-2 g' f' d' | e'1 |
L: c1-5 | c2 e2-3 | g1-1 | c1 |
R: c'4 g' c' f' | d'2 g'2 | f'4 d' e' d' | c'1 |
L: c2 f2-2 | g1 | g1 | c1 |`);

S('u5-fis-vorzeichen', 'Fis: das Kreuz vor der Note', 'lesen', 'uebung', { tempo: 72 }, `
R: e'4-2 fis'-3 g'-4 fis'-3 | e' fis' g'2 | g'4 fis' e' fis' | g'1 |`);

S('u5-aufloesung', 'Fis und F: das Auflösungszeichen', 'lesen', 'uebung', { tempo: 66 }, `
R: g'4-3 fis'-2 f'-1 fis'-2 | g'2-3 r2 | e'4-1 f'-2 fis'-3 g'-4 | g'4 f' e'2 |`);

S('u5-d-lage', 'D-Lage', 'lesen', 'uebung', { tempo: 76, keySig: 2 }, `
R: d'4-1 e' fis'-3 g' | a'2-5 fis'2 | g'4 e' fis' d' | d'1 |
L: d1-5 | a1-1 | a1 | d1 |`);

V('u5-lamm-d', 'Kleines Lamm in der D-Lage', 'u2-lamm', 2, { tempo: 88 });

S('u5-f-lage', 'F-Lage', 'lesen', 'uebung', { tempo: 72, keySig: -1 }, `
R: f'4-1 g' a' b' | c''2-5 a'2 | b'4-4 g' a' f' | f'1 |
L: f1-5 | c'1-1 | c'1 | f1 |`);

V('u5-freude-f', 'Freude, schöner Götterfunken in der F-Lage', 'u2-freude', 5, { tempo: 92 });

S('u5-lagenwechsel', 'Von C nach G und zurück', 'technik', 'technik', { tempo: 72 }, `
R: c'4-1 d' e' f' | g'2-5 r2 | g'4-1 a' h' c'' | d''2-5 r2 | d''4-5 c'' h' a' | g'2-1 r2 | g'4-5 f' e' d' | c'1 |`);

S('u5-weihnachtsmann', 'Ah! vous dirai-je, maman (Morgen kommt der Weihnachtsmann)', 'lesen', 'stueck', { tempo: 96, license: VOUS }, `
R: c'4-1 c' g'-4 g' | a'-5 a' g'2-4 | f'4-4 f' e'-3 e' | d'-2 d' c'2-1 |
L: c1-5 | f2-2 c2 | f2 c2 | g2-1 c2 |
R: g'4-5 g' f' f' | e' e' d'2 | g'4 g' f' f' | e' e' d'2 |
L: c2 f2 | c2 g2 | c2 f2 | c2 g2 |
R: c'4-1 c' g'-4 g' | a'-5 a' g'2-4 | f'4-4 f' e' e' | d' d' c'2 |
L: c1 | f2 c2 | f2 c2 | g2 c2 |`);

S('u5-lese-8', 'Lesestück 8: Sechs Töne', 'lesen', 'lesestueck', { tempo: 80 }, `
R: c'4-1 e'-2 g'-4 a'-5 | g'2 e'2 | f'4-3 a'-5 g' f' | e'1-2 |
L: c1-5 | c1 | f1-2 | c1 |
R: c'4 e' g' a' | g'4 f' e' c' | f'4-3 g' f' e' | c'1-1 |
L: c1 | c1 | g1-1 | c1 |`);

S('u5-staccato', 'Kurz und federnd: Staccato', 'technik', 'technik', { tempo: 80, durationCounts: true }, `
R: c'4-1-. e'-. g'-. e'-. | c'4-. e'-. g'2 | g'4-5-. e'-. c'-. e'-. | g'4-. e'-. c'2 |`);

S('u5-bindebogen', 'Bögen: gebunden und abgesetzt', 'technik', 'technik', { tempo: 76, durationCounts: true }, `
R: c'4-1( d' e' f') | g'2-5( e'2) | g'4( f' e' d') | c'4-1-. c'-. c'2 |`);

S('u5-lese-9', 'Lesestück 9: Tanzschritt', 'lesen', 'lesestueck', { tempo: 84 }, `
R: e'4-3( f' g'2) | g'4-. g'-. e'2 | f'4( e' d'2) | d'4-. d'-. g'2 |
L: c1-5 | c1 | g1-1 | g1 |
R: e'4( f' g'2) | g'4-. e'-. c'2 | d'4( e' f' d') | c'1 |
L: c1 | c1 | g1 | c1 |`);

// ------------------------------------------------------------------ unit 6: accompanying with chords

S('u6-c-akkord', 'Der C-Dur-Dreiklang', 'begleiten', 'uebung', { tempo: 66 }, `
L: <c-5 e-3 g-1>1 | <c e g>2 <c e g> | <c e g>4 <c e g> <c e g> <c e g> | <c e g>1 |
A: C:1 | C:1 | C:1 | C:1`);

S('u6-c-g7', 'Wechsel C – G7', 'begleiten', 'uebung', { tempo: 60 }, `
L: <c-5 e-3 g-1>1 | <h,-5 f-2 g-1>1 | <c e g>2 <h, f g>2 | <c e g>1 |
A: C:1 | G7:1 | C:2 G7:2 | C:1`);

S('u6-lamm-akkorde', 'Kleines Lamm mit Akkorden', 'begleiten', 'stueck', { tempo: 84, license: LAMM }, `
R: e'4-3 d' c' d' | e' e' e'2 | d'4 d' d'2 | e'4 g' g'2 |
L: <c-5 e-3 g-1>1 | <c e g>1 | <h,-5 f-2 g-1>1 | <c e g>1 |
A: C:1 | C:1 | G7:1 | C:1 |
R: e'4 d' c' d' | e' e' e' e' | d' d' e' d' | c'1 |
L: <c e g>1 | <c e g>1 | <h, f g>1 | <c e g>1 |
A: C:1 | C:1 | G7:1 | C:1`);

S('u6-akkord-viertel', 'Akkorde im Puls', 'begleiten', 'uebung', { tempo: 72 }, `
R: e'2-3 g'2-5 | f'2-4 d'2-2 | e'4 d' c' e' | d'2 c'2 |
L: <c-5 e-3 g-1>4 r <c e g> r | <h,-5 f-2 g-1>4 r <h, f g> r | <c e g>4 r <c e g> r | <h, f g>2 <c e g>2 |
A: C:1 | G7:1 | C:1 | G7:2 C:2`);

S('u6-largo-akkorde', 'Largo (Thema) mit Akkorden', 'begleiten', 'stueck', { tempo: 66, composer: 'Antonín Dvořák', license: LARGO }, `
R: e'4-3 g'-5 g'2 | e'4-3 d' c'2 | d'4-2 e' g' e' | d'1 |
L: <c-5 e-3 g-1>1 | <c e g>1 | <h,-5 f-2 g-1>1 | <h, f g>1 |
A: C:1 | C:1 | G7:1 | G7:1 |
R: e'4 g' g'2 | e'4 d' c'2 | d'4 e' d' c' | c'1 |
L: <c e g>1 | <c e g>1 | <h, f g>1 | <c e g>1 |
A: C:1 | C:1 | G7:1 | C:1`);

S('u6-c-f-g7', 'Drei Griffe: C – F – G7', 'begleiten', 'uebung', { tempo: 60 }, `
L: <c-5 e-3 g-1>1 | <c-5 f-2 a-1>1 | <c e g>1 | <h,-5 f-2 g-1>1 | <c e g>2 <c f a>2 | <c e g>2 <h, f g>2 | <c e g>1 |
A: C:1 | F:1 | C:1 | G7:1 | C:2 F:2 | C:2 G7:2 | C:1`);

S('u6-weihnachtsmann-akkorde', 'Ah! vous dirai-je, maman mit Akkorden', 'begleiten', 'stueck', { tempo: 76, license: VOUS }, `
R: c'4-1 c' g'-4 g' | a'-5 a' g'2-4 | f'4-4 f' e'-3 e' | d'-2 d' c'2-1 |
L: <c-5 e-3 g-1>1 | <c-5 f-2 a-1>2 <c e g>2 | <c f a>2 <c e g>2 | <h,-5 f-2 g-1>2 <c e g>2 |
A: C:1 | F:2 C:2 | F:2 C:2 | G7:2 C:2 |
R: g'4-5 g' f' f' | e' e' d'2 | g'4 g' f' f' | e' e' d'2 |
L: <c e g>2 <c f a>2 | <c e g>2 <h, f g>2 | <c e g>2 <c f a>2 | <c e g>2 <h, f g>2 |
A: C:2 F:2 | C:2 G7:2 | C:2 F:2 | C:2 G7:2 |
R: c'4-1 c' g'-4 g' | a'-5 a' g'2-4 | f'4-4 f' e' e' | d' d' c'2 |
L: <c e g>1 | <c f a>2 <c e g>2 | <c f a>2 <c e g>2 | <h, f g>2 <c e g>2 |
A: C:1 | F:2 C:2 | F:2 C:2 | G7:2 C:2`);

S('u6-lese-10', 'Lesestück 10: Lied ohne Namen', 'begleiten', 'lesestueck', { tempo: 76 }, `
R: e'4-3 g' g' e' | f'4 f' e'2 | d'4 f' f' d' | e'2 c'2 |
L: <c-5 e-3 g-1>1 | <c-5 f-2 a-1>2 <c e g>2 | <h,-5 f-2 g-1>1 | <c e g>1 |
A: C:1 | F:2 C:2 | G7:1 | C:1 |
R: e'4 g' g' e' | f'4 e' d'2 | e'4 g' f' d' | c'1 |
L: <c e g>1 | <c f a>2 <h, f g>2 | <c e g>2 <h, f g>2 | <c e g>1 |
A: C:1 | F:2 G7:2 | C:2 G7:2 | C:1`);

S('u6-moll-akkorde', 'Dur und Moll: C – Am – F – G7', 'begleiten', 'uebung', { tempo: 60 }, `
L: <c-5 e-3 g-1>1 | <a,-5 c-3 e-1>1 | <c-5 f-2 a-1>1 | <h,-5 f-2 g-1>1 | <c e g>2 <a, c e>2 | <c f a>2 <h, f g>2 | <c e g>1 |
A: C:1 | Am:1 | F:1 | G7:1 | C:2 Am:2 | F:2 G7:2 | C:1`);

// ------------------------------------------------------------------ unit 7: dotted rhythm, upbeat, expression

S('u7-punktiert', 'Punktierte Viertel', 'rhythmus', 'uebung', { tempo: 76 }, `
R: c'4.-1 d'8 e'4 e' | e'4.-3 f'8 g'2 | g'4.-5 f'8 e'4 d' | c'1 |`);

S('u7-freude-original', 'Freude, schöner Götterfunken (1. Teil, mit Punktierung)', 'begleiten', 'stueck',
  { tempo: 96, composer: 'Ludwig van Beethoven', license: 'Beethoven, 9. Sinfonie (1824), gemeinfrei; eingerichtet' }, `
R: e'4-3 e' f' g' | g' f' e' d' | c' c' d' e' | e'4. d'8 d'2 |
L: <c-5 e-3 g-1>1 | <h,-5 f-2 g-1>1 | <c e g>1 | <c e g>2 <h, f g>2 |
A: C:1 | G7:1 | C:1 | C:2 G7:2 |
R: e'4 e' f' g' | g' f' e' d' | c' c' d' e' | d'4. c'8 c'2 |
L: <c e g>1 | <h, f g>1 | <c e g>1 | <h, f g>2 <c e g>2 |
A: C:1 | G7:1 | C:1 | G7:2 C:2`);

// melody checked against the notation in the German, French and Dutch Wikipedia articles and the
// Wikibooks songbook: "... when the saints go marching in" ends e f | g e | c d | c
S('u7-saints', 'When the Saints Go Marching In', 'lesen', 'stueck', { tempo: 104, pickup: 3, license: 'Spiritual (USA, um 1900), gemeinfrei; eingerichtet' }, `
R: c'4-1 e'-3 f'-4 | g'1-5 | r4 c' e' f' | g'1 | r4 c' e' f' | g'2 e'2 | c'2 e'2 | d'1 |
L: r2. | c1-5 | c1 | c1 | c1 | c1 | c1 | g1-1 |
R: r4 e'-3 e' d' | c'1 | e'2 g'2 | g'4 f'2. | r2 e'4 f' | g'2 e'2 | c'2 d'2 | c'1~ | c'4 |
L: g1 | c1 | c1 | f1-2 | c1 | c1 | c2 g2 | c1~ | c4 |`);

S('u7-susanna', 'Oh! Susanna', 'lesen', 'stueck', { tempo: 88, pickup: 1, composer: 'Stephen Foster', license: 'Foster (1848), gemeinfrei; eingerichtet' }, `
R: c'8-1 d'-2 | e'4-3 g'-4 g'4. a'8-5 | g'4-4 e'-3 c'4.-1 d'8-2 | e'4-3 e' d' c' | d'2.-2 c'8-1 d' |
L: r4 | <c-5 e-3 g-1>1 | <c e g>1 | <c e g>1 | <h,-5 f-2 g-1>1 |
A: _:4 | C:1 | C:1 | C:1 | G7:1 |
R: e'4-3 g'-4 g'4. a'8-5 | g'4-4 e' c'4. d'8 | e'4 e' d' d' | c'2. |
L: <c e g>1 | <c e g>1 | <c e g>2 <h, f g>2 | <c e g>2. |
A: C:1 | C:1 | C:2 G7:2 | C:2.`);

S('u7-wellen', 'Wellen: lauter und leiser werden', 'technik', 'technik', { tempo: 80 }, `
R: c'4-1 d' e' f' | g'2 e'2 | g'4-5 f' e' d' | c'1 | e'4-3 f' g' f' | e'2 g'2 | f'4 e' d' e' | c'1 |
D: p:4 cresc:2. | f:1 | dim:1 | p:1 | mf:1 | cresc:1 | f:2 dim:2 | p:1`);

S('u7-lese-11', 'Lesestück 11: Mit Schwung', 'lesen', 'lesestueck', { tempo: 88, pickup: 1 }, `
R: g'4-5 | e'4.-3 f'8 g'4 e' | d'4.-2 e'8 f'4 d' | e'4. d'8 c'4 d' | e'2. g'4 |
L: r4 | c1-5 | g1-1 | c1 | c2. r4 |
R: e'4. f'8 g'4 e' | f'4. e'8 d'4 g' | e'4 d' c' d' | c'2. |
L: c1 | g1 | c2 g2 | c2. |`);

// the black-key piece of week 1 again: the pedal lets each bar ring and is lifted before the next
S('u7-glocken', 'Glocken (mit Pedal)', 'technik', 'stueck', { tempo: 72 }, `
R: ais'4-4 gis'-3 fis'2-2 | r1 | fis'4 gis' ais'2 | r1 | ais'4 fis' gis' fis' | r1 | gis'4-3 ais' gis'2 | fis'1-2 |
L: r1 | dis2-2 cis2-3 | r1 | cis2 dis2 | r1 | dis4-2 cis dis2 | r1 | r1 |
P: ped:2. _:4 | ped:2. _:4 | ped:2. _:4 | ped:2. _:4 | ped:2. _:4 | ped:2. _:4 | ped:2. _:4 | ped:1`);

// ------------------------------------------------------------------ unit 8: C major scale, ledger lines, A minor

S('u8-untersatz', 'Daumenuntersatz vorbereiten', 'technik', 'technik', { tempo: 60 }, `
R: e'4-3 f'-1 e'-3 f'-1 | e'-3 d'-2 c'2-1 | c'4-1 d'-2 e'-3 f'-1 | g'2-2 r2 |`);

S('u8-c-dur-rechts', 'C-Dur-Tonleiter rechts', 'technik', 'technik', { tempo: 72 }, `
R: c'4-1 d'-2 e'-3 f'-1 | g'-2 a'-3 h'-4 c''-5 | h'-4 a'-3 g'-2 f'-1 | e'-3 d'-2 c'2-1 |`);

S('u8-c-dur-links', 'C-Dur-Tonleiter links', 'technik', 'technik', { tempo: 72 }, `
L: c4-5 d-4 e-3 f-2 | g-1 a-3 h-2 c'-1 | h-2 a-3 g-1 f-2 | e-3 d-4 c2-5 |`);

// both thumbs belong to middle C; the key is written (and struck) once, by the right hand
S('u8-c-dur-gegen', 'C-Dur in Gegenbewegung', 'technik', 'technik', { tempo: 60 }, `
R: c'4-1 d'-2 e'-3 f'-1 | g'-2 a'-3 h'-4 c''-5 | h'-4 a'-3 g'-2 f'-1 | e'-3 d'-2 c'2-1 |
L: r4 h-2 a-3 g-1 | f-2 e-3 d-4 c-5 | d-4 e-3 f-2 g-1 | a-3 h-2 r2 |`);

S('u8-c-dur-zusammen', 'C-Dur-Tonleiter, beide Hände', 'technik', 'technik', { tempo: 66 }, `
R: c'4-1 d'-2 e'-3 f'-1 | g'-2 a'-3 h'-4 c''-5 | h'-4 a'-3 g'-2 f'-1 | e'-3 d'-2 c'2-1 |
L: c4-5 d-4 e-3 f-2 | g-1 a-3 h-2 c'-1 | h-2 a-3 g-1 f-2 | e-3 d-4 c2-5 |`);

S('u8-hilfslinien-mitte', 'Rund um das mittlere C', 'lesen', 'uebung', { tempo: 66 }, `
R: e'4-5 d' c' h | a2-1 c'2-3 | h4-2 c' d' e' | c'1-3 | r1 | r1 | r1 | r1 |
L: r1 | r1 | r1 | r1 | a4-5 h c' d' | e'2-1 c'2-3 | d'4-2 c' h a | c'1-3 |`);

S('u8-hilfslinien-aussen', 'Weit oben, weit unten', 'lesen', 'uebung', { tempo: 66 }, `
R: e''4-1 f'' g'' a'' | h''2-5 g''2 | a''4-4 g'' f'' g'' | e''1-1 | r1 | r1 | r1 | r1 |
L: r1 | r1 | r1 | r1 | g,4-1 f, e, d, | c,2-5 e,2 | d,4-4 e, f, e, | c,1-5 |`);

S('u8-a-moll-rechts', 'a-Moll-Fünftonraum rechts', 'technik', 'technik', { tempo: 76 }, `
R: a'4-1 h' c'' d'' | e''2-5 e'' | e''4 d'' c'' h' | a'1 |`);

S('u8-a-moll-links', 'a-Moll-Fünftonraum links', 'technik', 'technik', { tempo: 76 }, `
L: a,4-5 h, c d | e2-1 e | e4 d c h, | a,1 |`);

S('u8-moll-dur', 'Moll und Dur: ein Ton macht den Unterschied', 'theorie', 'uebung', { tempo: 66 }, `
R: a'4-1 h' c''-3 r | a'4-1 h' cis''-3 r | <a'-1 c''-3 e''-5>2 <a' cis'' e''>2 | <a' c'' e''>1 |`);

S('u8-abendlied', 'Abendlied in a-Moll', 'lesen', 'stueck', { tempo: 80 }, `
R: a'4-1 c''-3 e''2-5 | d''4-4 c'' h'2 | c''4-3 h' a' h' | c''2 e''2 |
L: a,1-5 | e1-1 | a,1 | a,2 e2 |
R: e''4-5 d'' c'' h' | a'2 c''2 | h'4-2 a' h' c'' | a'1 |
L: a,1 | d2-2 a,2 | e1 | a,1 |`);

S('u8-lese-12', 'Lesestück 12: Moll-Melodie', 'lesen', 'lesestueck', { tempo: 76 }, `
R: a'4-1 h' c''2 | h'4 a' h'2 | c''4 d'' e'' d'' | c''2 h'2 |
L: a,1-5 | e1-1 | a,1 | e1 |
R: a'4 c'' e''2-5 | d''4 c'' h' a' | h'4 c'' h'2 | a'1 |
L: a,1 | d2-2 a,2 | e1 | a,1 |`);

S('u8-lese-13', 'Lesestück 13: Tonleiter-Lied', 'lesen', 'lesestueck', { tempo: 76 }, `
R: c'4-1 d'-2 e'-3 f'-1 | g'2-2 a'2-3 | g'4 f'-1 e'-3 d' | c'1 |
L: c1-5 | c1 | g1-1 | c1 |
R: e'4-3 f'-1 g' a' | h'2-4 c''2-5 | h'4 a' g' f'-1 | e'2-3 c'2-1 |
L: c1 | g1 | g1 | c1 |`);
