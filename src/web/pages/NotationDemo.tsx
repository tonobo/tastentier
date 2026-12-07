import { defineMessages } from '../../shared/i18n/core';
import { LessonText } from '../components/LessonText';
import { useT } from '../i18n';
import { useApp } from '../state';

// Reference page for everything the text format and the lesson figures can show. Not linked in the
// navigation; used by authors of lesson texts, by the E2E tests and for screenshots (/notation).
export const NOTATION_DEMO = `
## Abbildungen in Lektionstexten

Notenwerte mit Zählzeiten und Text unter den Noten:

\`\`\`noten zaehlen ohne-finger
titel: Viertel, Halbe und Ganze im 4/4-Takt
R: c''4 c'' c'' c'' | c''2 c'' | c''1 |
T: Viertel:1 | Halbe:1 | Ganze:1 |
\`\`\`

Eine Tastatur mit markierten Tasten und Fingersatz:

\`\`\`tastatur
von: c
bis: c''
tasten: c'=1 d'=2 e'=3 f'=4 g'=5
text: Die C-Lage der rechten Hand
\`\`\`

Zwillinge und Drillinge der schwarzen Tasten in zwei Farben, mit Namen:

\`\`\`tastatur
tasten: cis' dis'
tasten2: fis' gis' ais'
namen: markiert
\`\`\`

Leitnoten mit Oktavnamen:

\`\`\`noten namen=oktave ohne-takt
R: c'1 | g'1 |
\`\`\`

## Artikulation und Bögen

Staccato (Punkt), Akzent, Tenuto, Bindebogen und Fermate:

\`\`\`noten
takt: 4/4
R: c'4-1( d' e' f') | g'4-5-. g'-. g'-> g'-- | g'4( f' e' d') | c'1-1-^ |
\`\`\`

## Wiederholung mit Klammern

\`\`\`noten
R: |: c'4-1 d' e' f' | [1 g'2-5 e'2 :| [2 g'2 c'2 |
L: |: c1-5 | [1 g1 :| [2 <c e g>1 |
\`\`\`

## Dynamik, Gabeln und Pedal

\`\`\`noten
takt: 3/4
R: e'4-3 g' e' | d'2. | c'4 e' g' | e'2.-^ |
L: c2.-5 | g,2. | c2. | c2. |
D: p:2. | cresc:2. | f:2. | dim:2. |
P: ped:2. | ped:2. | _:2. | ped:2. |
\`\`\`

## Sechsachteltakt und Auftakt

\`\`\`noten zaehlen
takt: 6/8
tonart: G
R: g'8-1 a' h' d''4-5 h'8 | a'4. g'4 r8 | r2. | g'2. |
\`\`\`

\`\`\`noten
takt: 3/8
auftakt: 0.5
titel: Für Elise – mit Dis, nicht Es
R: e''16-5 dis''-4 | e''-5 dis''-4 e''-5 h'-2 d''-4 c''-3 | a'8-1 r16 c'-1 e'-2 a'-3 | h'8-4 r16 e'-1 gis'-3 h'-4 | c''4-5 |
\`\`\`

## Fehler bleiben sichtbar

Ein kaputter Block bringt die Seite nicht zum Absturz:

\`\`\`noten
R: c'4 d' e' | c'1 |
\`\`\`

\`\`\`tastatur
tasten: x9
\`\`\`
`;

/** The same page in English. The block keywords (`noten`, `tastatur`, `titel:` …) are the text format itself. */
export const NOTATION_DEMO_EN = `
## Figures in lesson texts

Note values with counts and text below the notes:

\`\`\`noten zaehlen ohne-finger
titel: Quarter, half and whole notes in 4/4 time
R: c''4 c'' c'' c'' | c''2 c'' | c''1 |
T: Quarter:1 | Half:1 | Whole:1 |
\`\`\`

A keyboard with highlighted keys and fingering:

\`\`\`tastatur
von: c
bis: c''
tasten: c'=1 d'=2 e'=3 f'=4 g'=5
text: The C position of the right hand
\`\`\`

Groups of two and three black keys in two colours, with names:

\`\`\`tastatur
tasten: cis' dis'
tasten2: fis' gis' ais'
namen: markiert
\`\`\`

Landmark notes with octave names:

\`\`\`noten namen=oktave ohne-takt
R: c'1 | g'1 |
\`\`\`

## Articulation and slurs

Staccato (dot), accent, tenuto, slur and fermata:

\`\`\`noten
takt: 4/4
R: c'4-1( d' e' f') | g'4-5-. g'-. g'-> g'-- | g'4( f' e' d') | c'1-1-^ |
\`\`\`

## Repeat with first and second endings

\`\`\`noten
R: |: c'4-1 d' e' f' | [1 g'2-5 e'2 :| [2 g'2 c'2 |
L: |: c1-5 | [1 g1 :| [2 <c e g>1 |
\`\`\`

## Dynamics, hairpins and pedal

\`\`\`noten
takt: 3/4
R: e'4-3 g' e' | d'2. | c'4 e' g' | e'2.-^ |
L: c2.-5 | g,2. | c2. | c2. |
D: p:2. | cresc:2. | f:2. | dim:2. |
P: ped:2. | ped:2. | _:2. | ped:2. |
\`\`\`

## Six-eight time and pickup

\`\`\`noten zaehlen
takt: 6/8
tonart: G
R: g'8-1 a' h' d''4-5 h'8 | a'4. g'4 r8 | r2. | g'2. |
\`\`\`

\`\`\`noten
takt: 3/8
auftakt: 0.5
titel: Für Elise – with D sharp, not E flat
R: e''16-5 dis''-4 | e''-5 dis''-4 e''-5 h'-2 d''-4 c''-3 | a'8-1 r16 c'-1 e'-2 a'-3 | h'8-4 r16 e'-1 gis'-3 h'-4 | c''4-5 |
\`\`\`

## Errors stay visible

A broken block does not crash the page:

\`\`\`noten
R: c'4 d' e' | c'1 |
\`\`\`

\`\`\`tastatur
tasten: x9
\`\`\`
`;


const msg = defineMessages({
  de: {
    title: 'Notenbild-Muster',
    lead: 'Alles, was das Textformat und die Abbildungen in Lektionen darstellen können.',
    demo: NOTATION_DEMO,
  },
  en: {
    title: 'Notation samples',
    lead: 'Everything the text format and the figures in lessons can show.',
    demo: NOTATION_DEMO_EN,
  },
});

export function NotationDemoPage() {
  const { state } = useApp();
  const t = useT(msg);
  return (
    <div className="page narrow lesson" data-testid="notation-demo">
      <h1>{t('title')}</h1>
      <p className="lead">{t('lead')}</p>
      <section className="card">
        <LessonText text={t('demo')} naming={state.settings.naming} />
      </section>
    </div>
  );
}
