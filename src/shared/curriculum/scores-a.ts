// Scores of units 1–4 (weeks 1–8). Text format: ../parser.ts.
// Only self-written exercises and pieces (CC0) and public-domain melodies in own arrangements.

import { S, TRAD, V } from './registry.js';

const LAMM = 'Kinderlied (USA, 19. Jh.), gemeinfrei';
const FREUDE = 'Beethoven, 9. Sinfonie (1824), gemeinfrei; vereinfacht';

// ------------------------------------------------------------------ unit 1: keyboard and pulse

S('u1-finger-rechts', 'Fünf Finger, fünf Tasten', 'technik', 'technik', { tempo: 66 }, `
R: c'4-1 d'-2 e'-3 f'-4 | g'1-5 | g'4-5 f'-4 e'-3 d'-2 | c'1-1 |`);

// the first piece: both hands take turns on the black keys (F sharp pentatonic, nothing can sound wrong)
S('u1-schwarze-tasten', 'Zwillinge und Drillinge', 'theorie', 'stueck', { tempo: 76 }, `
R: fis'4-2 gis'-3 ais'2-4 | r1 | ais'4-4 gis'-3 fis'2-2 | r1 | fis'4-2 gis' ais' gis' | fis'2 ais'2 | r1 | fis'1-2 |
L: r1 | dis2-2 cis2-3 | r1 | cis2-3 dis2-2 | r1 | r1 | dis2-2 cis2-3 | r1 |`);

S('u1-c-finden', 'Alle C finden', 'theorie', 'uebung', { tempo: 60 }, `
R: c'2-3 c''2-3 | c'2-3 r2 | r1 | r1 |
L: r1 | r1 | c2-3 c,2-3 | c1-3 |`);

S('u1-weisse-tasten', 'C D E – F G A H', 'theorie', 'uebung', { tempo: 66 }, `
R: c'4-1 d'-2 e'-3 r | f'-1 g'-2 a'-3 h'-4 | c''2-5 r2 | c''4-5 h'-4 a'-3 g'-2 | f'-1 r e'-3 d'-2 | c'1-1 |`);

S('u1-puls-viertel', 'Puls: Viertel, Halbe, Ganze', 'rhythmus', 'uebung', { tempo: 72 }, `
R: c'4-2 c' c' c' | c'2 c'2 | c'4 c' c'2 | c'1 |`);

S('u1-puls-links', 'Puls mit der linken Hand', 'rhythmus', 'uebung', { tempo: 72 }, `
L: c4-2 c c2 | c2 c4 c | c4 c c c | c1 |`);

// ------------------------------------------------------------------ unit 2: C position, right hand

S('u2-leitnoten', 'Leitnoten c¹ und g¹', 'lesen', 'uebung', { tempo: 72 }, `
R: c'2-1 g'2-5 | c'4 c' g'2 | g'4 g' c'2 | c'1 |`);

S('u2-schritte', 'Schritte', 'lesen', 'uebung', { tempo: 76 }, `
R: c'4-1 d' e' d' | c' d' e'2 | e'4-3 f' g' f' | e' d' c'2 |`);

S('u2-treppauf', 'Treppauf, treppab', 'lesen', 'uebung', { tempo: 80 }, `
R: c'4-1 d'-2 e'-3 f'-4 | g'2-5 g' | g'4 f' e' d' | c'1 |`);

S('u2-lamm', 'Kleines Lamm', 'lesen', 'stueck', { tempo: 92, license: LAMM }, `
R: e'4-3 d' c' d' | e' e' e'2 | d'4 d' d'2 | e'4 g' g'2 |
R: e'4 d' c' d' | e' e' e' e' | d' d' e' d' | c'1 |`);

S('u2-terzen', 'Sprünge', 'lesen', 'uebung', { tempo: 76 }, `
R: c'4-1 e'-3 d'-2 f'-4 | e'-3 g'-5 e'2 | g'4-5 e'-3 f'-4 d'-2 | e'-3 c'-1 c'2 |`);

S('u2-fuenfton', 'Fünftonraum legato', 'technik', 'technik', { tempo: 80, durationCounts: true }, `
R: c'4-1 d' e' f' | g' f' e' d' | c' d' e' f' | g'2 c'2 |`);

S('u2-lese-1', 'Lesestück 1: Spaziergang', 'lesen', 'lesestueck', { tempo: 80 }, `
R: e'4-3 f' g'2 | f'4 e' d'2 | c'4 d' e' f' | e'2 d'2 |
R: e'4 f' g' g' | f' e' d'2 | e'4 d' c' d' | c'1 |`);

S('u2-freude', 'Freude, schöner Götterfunken (1. Teil, vereinfacht)', 'lesen', 'stueck',
  { tempo: 96, composer: 'Ludwig van Beethoven', license: FREUDE }, `
R: e'4-3 e' f' g' | g' f' e' d' | c' c' d' e' | e'2 d'2 |
R: e'4 e' f' g' | g' f' e' d' | c' c' d' e' | d'2 c'2 |`);

S('u2-lese-2', 'Lesestück 2: Hüpfer', 'lesen', 'lesestueck', { tempo: 80 }, `
R: c'4-1 e' d' f' | e'2 g'2 | f'4 d' e' c' | d'1 |
R: e'4-3 g' f' d' | e' c' d'2 | c'4 e' g' e' | c'1 |`);

S('u2-echo', 'Echo: laut und leise', 'technik', 'technik', { tempo: 84 }, `
R: c'4-1 d' e' f' | g'2 e'2 | c'4 d' e' f' | g'2 e'2 | g'4-5 f' e' d' | c'2 e'2 | g'4 f' e' d' | c'1 |
D: f:1 | _:1 | p:1 | _:1 | f:1 | _:1 | p:1 | _:1`);

// ------------------------------------------------------------------ unit 3: C position, left hand

S('u3-leitnoten-bass', 'Leitnoten c und f', 'lesen', 'uebung', { tempo: 72 }, `
L: f2-2 c2-5 | f4 f c2 | c4-5 g-1 f-2 g-1 | c1 |`);

S('u3-zwei-c', 'Kleines c und mittleres c¹', 'lesen', 'uebung', { tempo: 66 }, `
R: r2 c'2-1 | c'1 | r1 | r1 | r2 c'2 | r1 |
L: c2-5 r2 | r1 | c2-5 c'2-1 | c'2 c2-5 | c2 r2 | c1 |`);

S('u3-schritte-links', 'Schritte links', 'lesen', 'uebung', { tempo: 76 }, `
L: c4-5 d-4 e-3 f-2 | g2-1 g | g4 f e d | c1 |`);

S('u3-terzen-links', 'Sprünge links', 'lesen', 'uebung', { tempo: 72 }, `
L: c4-5 e-3 d-4 f-2 | e-3 g-1 e2 | g4-1 e-3 f-2 d-4 | e-3 c-5 c2 |`);

S('u3-fuenfton-links', 'Fünftonraum links', 'technik', 'technik', { tempo: 76 }, `
L: g4-1 f e d | c d e f | g f e d | c2 g2 |`);

S('u3-mondschein', 'Au clair de la lune (Anfang, linke Hand)', 'lesen', 'stueck', { tempo: 88, license: `${TRAD} (Frankreich, 18. Jh.)` }, `
L: c4-5 c c d-4 | e2-3 d2 | c4 e d d | c1 |
L: c4 c c d | e2 d2 | c4 e d d | c1 |`);

S('u3-jakob-links', 'Bruder Jakob (Anfang, linke Hand)', 'lesen', 'stueck', { tempo: 88, license: `${TRAD} (Frère Jacques)` }, `
L: c4-5 d-4 e-3 c-5 | c d e c | e-3 f-2 g2-1 | e4 f g2 |`);

S('u3-lese-3', 'Lesestück 3: Im Keller', 'lesen', 'lesestueck', { tempo: 76 }, `
L: c4-5 d e2 | e4 f g2 | g4 e f d | e2 c2 |
L: g4-1 f e d | e g e2 | f4 d e d | c1 |`);

S('u3-frage-antwort', 'Frage und Antwort', 'lesen', 'uebung', { tempo: 80 }, `
R: c'4-1 d' e'2 | r1 | e'4 f' g'2 | r1 | g'4 f' e' d' | r1 | r2 e'2 | c'1 |
L: r1 | g4-1 f e2 | r1 | e4 d c2 | r1 | c4 d e f | g2 r2 | r1 |`);

S('u3-lese-4', 'Lesestück 4: Zwiegespräch', 'lesen', 'lesestueck', { tempo: 76 }, `
R: e'4-3 d' c'2 | r1 | e'4 f' g'2 | r1 | g'4-5 e' f' d' | r1 | r1 | c'1-1 |
L: r1 | g4-1 f e2 | r1 | e4-3 d c2 | r1 | e4-3 g f d | e2 d2 | r1 |`);

// ------------------------------------------------------------------ unit 4: both hands

S('u4-gegenbewegung', 'Spiegelbild: gleiche Finger, Gegenbewegung', 'technik', 'technik', { tempo: 72 }, `
R: c'4-1 d' e' f' | g'1-5 | g'4 f' e' d' | c'1 |
L: g4-1 f e d | c1-5 | c4 d e f | g1 |`);

S('u4-parallel', 'Seite an Seite: Parallelbewegung', 'technik', 'technik', { tempo: 66 }, `
R: c'4-1 d' e' f' | g'1-5 | g'4 f' e' d' | c'1 |
L: c4-5 d e f | g1-1 | g4 f e d | c1 |`);

S('u4-lamm-beide', 'Kleines Lamm mit Grundtönen', 'lesen', 'stueck', { tempo: 88, license: LAMM }, `
R: e'4-3 d' c' d' | e' e' e'2 | d'4 d' d'2 | e'4 g' g'2 |
L: c1-5 | c1 | g1-1 | c1 |
R: e'4 d' c' d' | e' e' e' e' | d' d' e' d' | c'1 |
L: c1 | c1 | g1 | c1 |`);

S('u4-freude-beide', 'Freude, schöner Götterfunken mit Grundtönen (1. Teil)', 'lesen', 'stueck',
  { tempo: 92, composer: 'Ludwig van Beethoven', license: FREUDE }, `
R: e'4-3 e' f' g' | g' f' e' d' | c' c' d' e' | e'2 d'2 |
L: c1-5 | g1-1 | c1 | g1 |
R: e'4 e' f' g' | g' f' e' d' | c' c' d' e' | d'2 c'2 |
L: c1 | g1 | c1 | g2 c2 |`);

// the same notes a fifth higher: no F sharp occurs, so nothing is printed at the clef
V('u4-lamm-g', 'Kleines Lamm in der G-Lage', 'u2-lamm', 7, { keySig: 0, tempo: 88 });

S('u4-achtel-klopfen', 'Achtel zählen: 1 und 2 und', 'rhythmus', 'uebung', { tempo: 72 }, `
R: c'4-2 c'8 c' c'4 c'8 c' | c'8 c' c' c' c'2 | c'4 c'8 c' c'8 c' c'4 | c'1 |`);

S('u4-achtel-lauf', 'Achtel im Fünftonraum', 'rhythmus', 'uebung', { tempo: 72 }, `
R: c'8-1 d' e' f' g'4 g' | g'8-5 f' e' d' c'4 c' | c'8 d' e' f' g' f' e' d' | c'1 |`);

S('u4-pausen', 'Pausen aushalten', 'rhythmus', 'uebung', { tempo: 76, durationCounts: true }, `
R: c'4-1 r e'-3 r | g'2-5 r2 | r4 g' r e' | c'1 |`);

S('u4-lese-5', 'Lesestück 5: Mit Atempausen', 'lesen', 'lesestueck', { tempo: 72 }, `
R: e'4-3 e'8 f' g'4 r | f'4 f'8 e' d'4 r | e'8 f' g' f' e'4 d' | c'2 r2 |
L: c1-5 | g1-1 | c2 g2 | c1 |
R: g'4-5 g'8 f' e'4 r | f'4 f'8 e' d'4 r | e'8 d' c' d' e'4 d' | c'1 |
L: c1 | g1 | c2 g2 | c1 |`);

S('u4-dreiertakt', 'Im Dreiertakt', 'rhythmus', 'uebung', { tempo: 96, timeSig: [3, 4] }, `
R: c'4-1 e'-3 g'-5 | g'2. | f'4-4 d'-2 f' | e'2. | c'4 e' g' | g' f' d' | e' d' d' | c'2. |
L: c2.-5 | c2. | g2.-1 | c2. | c2. | g2. | c4 g2 | c2. |`);

// melody after the print in H. W. Stork (ed.), Großer Schulliederschatz, Gütersloh 1868, no. 579
S('u4-kuckuck', 'Kuckuck, Kuckuck, ruft’s aus dem Wald', 'lesen', 'stueck', { tempo: 104, timeSig: [3, 4], license: `${TRAD} (österreichische Volksweise, 19. Jh.)` }, `
R: g'4-5 e'-3 r | g' e' r | d'-2 c'-1 d' | c'2. | d'4-2 d' e' | f'2-4 d'4 |
L: c2.-5 | c2. | g2.-1 | c2. | g2. | g2. |
R: e'4-3 e' f' | g'2-5 e'4 | g'2 e'4 | g'2 e'4 | f'4-4 e' d' | c'2. |
L: c2. | c2. | c2. | c2. | g2. | c2. |`);

S('u4-haltebogen', 'Über den Taktstrich halten', 'rhythmus', 'uebung', { tempo: 72, durationCounts: true }, `
R: c'4-1 d' e'2~ | e'4 d' c'2 | e'4-3 f' g'2~ | g'1 |
L: c1-5 | g1-1 | c1 | c1 |`);

S('u4-lese-6', 'Lesestück 6: Wiegenschritt', 'lesen', 'lesestueck', { tempo: 92, timeSig: [3, 4] }, `
R: e'4-3 f' g' | g'2.~ | g'4 f' e' | d'2. | f'4-4 e' d' | e'2 c'4~ | c'4 d' d' | c'2. |
L: c2.-5 | c2. | g2.-1 | g2. | g2. | c2. | g2. | c2. |`);

S('u4-haenschen', 'Hänschen klein (1. Teil)', 'lesen', 'stueck', { tempo: 92, license: TRAD }, `
R: g'4-5 e'-3 e'2 | f'4-4 d'-2 d'2 | c'4-1 d' e' f' | g' g' g'2 |
L: c1-5 | g1-1 | c1 | c1 |
R: g'4 e' e'2 | f'4 d' d'2 | c'4 e' g' g' | c'1 |
L: c1 | g1 | c1 | c1 |`);

S('u4-jakob', 'Bruder Jakob', 'lesen', 'stueck', { tempo: 96, license: `${TRAD} (Frère Jacques)` }, `
R: c'4-1 d' e' c' | c' d' e' c' | e'-3 f' g'2 | e'4 f' g'2 |
L: r1 | r1 | r1 | r1 |
R: g'8-4 a'-5 g' f' e'4-2 c'-1 | g'8-4 a' g' f' e'4 c' | c'4-1 r c'2 | c'4 r c'2 |
L: r1 | r1 | r4 g-1 r2 | r4 g r2 |`);

S('u4-largo', 'Largo (Thema aus der Sinfonie „Aus der Neuen Welt“, vereinfacht)', 'lesen', 'stueck',
  { tempo: 72, composer: 'Antonín Dvořák', license: 'Dvořák, 9. Sinfonie (1893), gemeinfrei; vereinfacht' }, `
R: e'4-3 g'-5 g'2 | e'4-3 d' c'2 | d'4-2 e' g' e' | d'1 |
L: c1-5 | c1 | g1-1 | g1 |
R: e'4 g' g'2 | e'4 d' c'2 | d'4 e' d' c' | c'1 |
L: c1 | c1 | g1 | c1 |`);
