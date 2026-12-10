// Units 5–8 (weeks 9–17): new positions and accidentals, articulation, chords, dotted rhythm and
// expression, the C major scale and A minor.

import { lesson, noten, tastatur, unit } from './build.js';
import type { Unit } from './types.js';

export const UNITS_B: Unit[] = [
  unit(5, 'Neue Lagen, Vorzeichen, Artikulation', 'Woche 9–11', 'Die Hand verlässt die C-Lage: G-, D- und F-Lage, Kreuz, Be und Auflösungszeichen, größere Intervalle – und Töne werden kurz oder gebunden.', [
    lesson('u5-g-lage', 'lesen', 'Die G-Lage', ['Fünf Töne ab g¹ (rechts) und ab g (links) lesen', 'Nicht Finger = Note denken, sondern Lage + Abstand', 'Die Noten über dem c² und unter dem kleinen c kennenlernen'], `
Die G-Lage der rechten Hand kennst du schon vom versetzten „Kleinen Lamm“. Jetzt bekommt sie ihren festen Platz – und die linke Hand zieht nach:

- **Rechts:** Daumen auf **g¹** → g¹ a¹ h¹ c² d².
- **Links:** kleiner Finger auf **g** → g a h c¹ d¹.

${tastatur(`
von: c
bis: e''
links: g=5 a=4 h=3 c'=2 d'=1
rechts: g'=1 a'=2 h'=3 c''=4 d''=5
text: Die G-Lage in beiden Händen: links liegt der kleine Finger auf g, rechts der Daumen auf g¹. Der linke Zeigefinger liegt jetzt auf dem mittleren C.
`)}

${noten('namen=oktave ohne-finger', `
titel: Die G-Lage in beiden Händen. Neuer Ankerpunkt rechts: c² im dritten Zwischenraum von unten.
R: g'4 a' h' c'' | d''1 | r1 | r1 |
L: r1 | r1 | g4 a h c' | d'1 |
`)}

Die Leitnote g¹ kennst du. Neu ist das **c²** im dritten Zwischenraum von unten – ein guter weiterer Ankerpunkt. In der linken Hand liegen die oberen Töne am Rand des Systems: das h hängt über der obersten Linie, das **c¹** hat seine Hilfslinie, das **d¹** sitzt darüber.

Das Leseprinzip bleibt: Startton finden, dann Richtung und Abstand.

**So geht es weiter nach oben und unten** – diese Noten fragt der Notenlese-Trainer als Nächstes:

${noten('namen=oktave ohne-takt ohne-finger', `
titel: Rechts bis zum g² über der obersten Linie, links hinunter bis zum großen G auf der untersten
R: d''2 e'' | f'' g'' | r1 | r1 |
L: r1 | r1 | h,2 a, | g,2 f, |
`)}

**„Aura Lee“** (1861) ist dein erstes Stück in der G-Lage. Die linke Hand bleibt dabei in der C-Lage und spielt die Grundtöne c, d und g.`,
      ['u5-g-lage-rechts', 'u5-g-lage-links', 'u5-aura-lee'], { drills: ['noten'] }),
    lesson('u5-quarte-quinte', 'lesen', 'Quarte und Quinte', ['Quarte (zwei Finger aus) und Quinte (Daumen bis kleiner Finger) erkennen', 'Intervalle am Notenbild unterscheiden'], `
Zwei größere Sprünge innerhalb der Fünftonlage:

${noten('ohne-takt', `
titel: Sekunde und Quarte sehen „ungleich“ aus, Terz und Quinte „gleich“
R: c'2-1 d'-2 | c'-1 e'-3 | c'-1 f'-4 | c'-1 g'-5 |
T: Sekunde:1 | Terz:1 | Quarte:1 | Quinte:1 |
`)}

- **Quarte:** Sie umfasst vier Töne (c d e f). Im Notenbild: Linie → Zwischenraum, aber mit Lücke. In der Hand bleiben zwei Finger aus (1–4 oder 2–5).
- **Quinte:** fünf Töne (c d e f g). Linie → übernächste Linie. In der Hand: Daumen und kleiner Finger.

Merkbild: Sekunde und Quarte sehen „ungleich“ aus (Linie/Zwischenraum), Terz und Quinte „gleich“ (Linie/Linie oder Zwischenraum/Zwischenraum).

Die Quinte c–g ist das Gerüst des C-Dur-Dreiklangs, der in Einheit 6 kommt.`,
      ['u5-quarten-quinten', 'u5-lese-7'], { drills: ['intervalle'] }),
    lesson('u5-fis', 'theorie', 'Kreuz, Be und Auflösungszeichen', ['Verstehen, was ein Kreuz und ein Be bewirken', 'Wissen, wie lange ein Vorzeichen gilt', 'Das Auflösungszeichen lesen'], `
Ein **Kreuz (♯)** erhöht einen Ton um einen Halbton – auf die nächste Taste rechts, meist eine schwarze. Aus f wird **fis**, aus c wird cis. In der ersten Woche hast du Kreuze schon gesehen; jetzt liest du sie.

${tastatur(`
von: c'
bis: c''
tasten: f'=F g'=G
tasten2: fis'=Fis
text: Fis liegt zwischen F und G: die schwarze Taste rechts vom F
`)}

Das Gegenstück ist das **Be (♭)**: Es erniedrigt um einen Halbton, auf die nächste Taste links. Aus h wird **b**, aus e wird es, aus a wird as. (Daher die deutsche Besonderheit: „B“ ist das erniedrigte H.) Gespielt wird das Be in der Lektion zur F-Lage.

**Wie lange gilt ein Vorzeichen?** Für diesen Ton **in dieser Oktave bis zum nächsten Taktstrich**. Im selben Takt steht es deshalb nur einmal; im nächsten Takt ist alles wieder wie vorher.

Soll der Ton schon vorher wieder normal klingen, steht ein **Auflösungszeichen (♮)** davor. Es hebt das Vorzeichen auf – ebenfalls bis zum Taktstrich.

${noten('namen', `
titel: Das Kreuz gilt im Takt weiter. Das Auflösungszeichen macht aus dem Fis wieder ein F.
R: g'4-3 fis'-2 g'-3 fis'-2 | g'4-3 fis'-2 f'-1 fis'-2 |
`)}`,
      ['u5-fis-vorzeichen', 'u5-aufloesung'], { drills: ['noten'], introduces: ['kreuz', 'aufloesung'] }),
    lesson('u5-d-lage', 'lesen', 'Die D-Lage und die Vorzeichnung', ['Fünf Töne ab d mit fis spielen', 'Eine Vorzeichnung am Zeilenanfang lesen und im Kopf behalten'], `
Lege den Daumen der rechten Hand auf das **d¹** und greife dieselbe Form wie in der C-Lage. Damit sie auch gleich *klingt*, muss der dritte Finger auf die schwarze Taste: **fis** statt f.

${tastatur(`
von: c'
bis: c''
tasten: d'=1 e'=2 g'=4 a'=5
tasten2: fis'=3
text: Die D-Lage: Der dritte Finger liegt auf Fis
`)}

Weil das für das ganze Stück gilt, schreibt man die Kreuze nicht vor jede Note, sondern einmal an den Zeilenanfang. Das ist die **Vorzeichnung**. Sie gilt für alle Takte und **alle Oktaven**.

${noten('namen', `
tonart: D
titel: Zwei Kreuze am Anfang: Jedes f wird fis, jedes c wird cis. Das ist die Vorzeichnung von D-Dur.
R: d'4-1 e' fis' g' | a'1-5 |
`)}

In der D-Lage brauchst du nur das fis; das cis steht trotzdem vorn, weil es zur Tonart gehört. **Denk selbst daran** – an der Note steht kein Zeichen mehr.

„Kleines Lamm“ kennst du aus der C- und der G-Lage. In der D-Lage beginnt es auf dem fis.`,
      ['u5-d-lage', 'u5-lamm-d'], { introduces: ['vorzeichnung:2'] }),
    lesson('u5-f-lage', 'lesen', 'Die F-Lage und das Be', ['Fünf Töne ab f mit b spielen', 'Das Be als Vorzeichen und als Vorzeichnung lesen'], `
In der **F-Lage** liegt der Daumen der rechten Hand auf dem f¹. Hier muss der **vierte** Finger auf eine schwarze Taste: das **b**, die schwarze Taste links vom h.

${tastatur(`
von: c'
bis: c''
tasten: f'=1 g'=2 a'=3 c''=5
tasten2: b'=4
text: Die F-Lage: Der vierte Finger liegt auf B
`)}

${noten('namen ohne-takt ohne-finger', `
titel: Das Be vor der Note erniedrigt das h zum b
R: h'2 b'2 |
`)}

Als Vorzeichnung steht das Be auf der mittleren Linie: **Jedes h wird zum b.** Ein Be am Zeilenanfang ist die Vorzeichnung von F-Dur.

${noten('namen', `
tonart: F
titel: Die F-Lage mit Vorzeichnung
R: f'4-1 g' a' b' | c''1-5 |
`)}

Die linke Hand greift die F-Lage vom kleinen f aus; ihr Daumen landet auf dem mittleren C. Auch sie braucht das b – mit dem zweiten Finger.

${tastatur(`
von: c
bis: e''
links: f=5 g=4 a=3 b=2 c'=1
rechts: f'=1 g'=2 a'=3 b'=4 c''=5
text: Die F-Lage in beiden Händen. Links: kleiner Finger auf f, Daumen auf c¹. Rechts: Daumen auf f¹. Beide Hände haben ein B.
`)}

„Freude, schöner Götterfunken“ in der F-Lage braucht das b gleich im ersten Takt.`,
      ['u5-f-lage', 'u5-freude-f'], { introduces: ['be', 'vorzeichnung:-1'] }),
    lesson('u5-lagenwechsel', 'technik', 'Lagenwechsel', ['Die Hand ruhig von einer Lage in die nächste versetzen', 'Den Blick vorausschicken'], `
Bei einem Lagenwechsel bewegt sich der ganze Arm, nicht nur die Finger. Nutze die Pause davor: Die Hand hebt sich leicht, der Arm trägt sie zur neuen Lage, sie landet locker.

${noten('', `
titel: In der Pause wandert der Daumen vom c¹ zum g¹. Die „1“ an der Note zeigt die neue Lage.
R: c'4-1 d' e' f' | g'2-5 r2 | g'4-1 a' h' c'' | d''1-5 |
`)}

- Schau **vor** dem Wechsel auf die Zieltaste, nicht währenddessen.
- Der Fingersatz an der ersten Note nach dem Wechsel sagt dir die neue Lage.
- Nicht „hinspringen“: Die Bewegung ist ruhig und beginnt rechtzeitig.`,
      ['u5-lagenwechsel']),
    lesson('u5-stuecke', 'lesen', 'Sechs Töne: die Hand öffnet sich', ['Melodien spielen, die über die Fünftonlage hinausgehen', 'Eine Dehnung der Hand vom Lagenwechsel unterscheiden'], `
Manche Melodien brauchen einen Ton mehr, als die Hand Finger hat. **„Ah! vous dirai-je, maman“** – das französische Lied, über das Mozart seine berühmten Variationen schrieb und das du als „Morgen kommt der Weihnachtsmann“ kennst – reicht vom c¹ bis zum a¹.

${noten('', `
titel: Die Hand dehnt sich: c¹ mit dem Daumen, g¹ mit dem 4. Finger, damit der 5. das a¹ erreicht
R: c'4-1 c' g'-4 g' | a'-5 a' g'2-4 |
`)}

Das ist **kein Lagenwechsel**, sondern eine **Dehnung**: Der Daumen bleibt auf dem c¹, die Hand öffnet sich zwischen Daumen und viertem Finger. Halte die Hand dabei weich – wenn es spannt, lass den Daumen los und rücke nach.

Links kommt ein dritter Grundton dazu: das **f**, gespielt mit dem 2. Finger. c, f und g sind die Grundtöne der drei wichtigsten Akkorde in C-Dur. In der nächsten Einheit werden aus den einzelnen Tönen ganze Akkorde.`,
      ['u5-weihnachtsmann', 'u5-lese-8']),
    lesson('u5-artikulation', 'technik', 'Staccato und Bindebogen', ['Kurz abgesetzt (staccato) und gebunden (legato) bewusst unterscheiden', 'Den Bindebogen vom Haltebogen unterscheiden'], `
**Artikulation** sagt, wie Töne miteinander verbunden sind. Zwei Zeichen:

${noten('', `
titel: Unter dem Bogen gebunden – mit Punkt kurz
R: c'4-1( d' e' f') | g'4-5-. g'-. g'-. g'-. |
`)}

- **Bindebogen:** Ein Bogen über **verschiedenen** Noten heißt *legato* – alle Töne darunter fließen ineinander, so wie du es seit Einheit 2 übst. Am Ende des Bogens hebt sich die Hand leicht, wie beim Atemholen. (Zur Erinnerung: Verbindet ein Bogen zwei *gleiche* Noten, ist es ein Haltebogen.)
- **Staccato:** Ein Punkt über oder unter dem Notenkopf heißt *kurz*. Der Ton klingt nur etwa halb so lang, wie er geschrieben ist. Der Finger federt von der Taste zurück, als wäre sie heiß. Der Puls ändert sich nicht – der nächste Ton kommt genauso pünktlich.

In beiden Technik-Übungen dieser Lektion zählt die **Dauer** für einen sauberen Durchlauf: Staccato-Töne, die liegen bleiben, und gebundene Töne mit Loch dazwischen fallen auf. Nach dem Durchlauf zeigt die App, wie viele Töne zu kurz oder zu lang waren.

Tipp: Staccato kommt aus einem lockeren Handgelenk, nicht aus einem steifen Finger.`,
      ['u5-staccato', 'u5-bindebogen', 'u5-lese-9'], { checklist: ['Beim Staccato bleibt das Handgelenk locker', 'Am Bogenende hebt sich die Hand leicht'], introduces: ['staccato', 'bindebogen'] }),
  ]),

  unit(6, 'Begleiten mit Akkorden', 'Woche 12–13', 'C, G7, F und a-Moll greifen, Akkordsymbole lesen und Lieder damit begleiten – und zum ersten Mal selbst eine Melodie erfinden.', [
    lesson('u6-c-dur', 'begleiten', 'Der C-Dur-Dreiklang', ['Drei Töne gleichzeitig und gleichmäßig anschlagen', 'Das Akkordsymbol „C“ lesen'], `
Ein **Dreiklang** besteht aus drei Tönen im Terzabstand. **C-Dur:** c – e – g. In der linken Hand: Finger 5 – 3 – 1.

${tastatur(`
von: c
bis: c''
tasten: c=5 e=3 g=1
text: C-Dur in der linken Hand: jede zweite Taste der C-Lage
`)}

${noten('', `
titel: Drei Noten übereinander, alle in Zwischenräumen: das „Schneemann“-Bild. Darüber das Akkordsymbol.
L: <c-5 e-3 g-1>1 | <c e g>2 <c e g>2 |
A: C:1 | C:1 |
`)}

Noten, die **übereinander** stehen, werden gleichzeitig angeschlagen. Über dem System steht das **Akkordsymbol**: ein Buchstabe für den Grundton. „C“ heißt C-Dur.

Technisch kommt es darauf an, dass alle drei Töne **genau gleichzeitig** und gleich laut erklingen. Lass die Finger auf den Tasten liegen und drücke aus dem Arm, nicht aus einzelnen Fingern. Die Auswertung zeigt, wie gleichmäßig dein Anschlag war.`,
      ['u6-c-akkord'], { introduces: ['zusammenklang', 'akkordsymbole'] }),
    lesson('u6-g7', 'begleiten', 'G7 – der Nachbargriff', ['Verstehen, was eine Umkehrung ist', 'G7 in enger Lage greifen (H–f–g)', 'Zwischen C und G7 wechseln, ohne die Hand zu versetzen'], `
Ein Akkord bleibt derselbe, egal welcher seiner Töne unten liegt. c–e–g, e–g–c und g–c–e sind alle C-Dur. Liegt nicht der Grundton unten, nennt man das eine **Umkehrung**.

${noten('ohne-takt ohne-finger', `
titel: Dreimal C-Dur: Grundstellung und zwei Umkehrungen – dieselben Töne, anders gestapelt
R: <c' e' g'>1 | <e' g' c''>1 | <g' c'' e''>1 |
`)}

Umkehrungen sind praktisch: Man wählt die, bei der die Hand am wenigsten wandern muss.

Der zweite Akkord, **G7**, besteht eigentlich aus vier Tönen: g – h – d – f. Wir greifen einen **vereinfachten Griff ohne das d**, direkt neben dem C-Dur-Griff: **H – f – g** (Finger 5 – 2 – 1).

${tastatur(`
von: g,
bis: c'
tasten: h,=5 f=2 g=1
tasten2: c e
text: G7 neben C-Dur: Der Daumen bleibt auf g, der kleine Finger rutscht vom c aufs H
`)}

Der Wechsel C → G7:

- Der Daumen **bleibt** auf g liegen.
- Finger 3 (e) macht Platz, Finger 2 nimmt das f.
- Der kleine Finger rutscht einen Halbton nach links aufs H.

Übe den Wechsel erst stumm (nur greifen), dann langsam mit Klang. G7 klingt gespannt und „will“ zurück nach C – mit diesen zwei Akkorden lassen sich schon Hunderte Lieder begleiten.

**Symbole lesen:** Eine „7“ hinter dem Buchstaben bedeutet einen Vierklang mit kleiner Septime. In Pop-Leadsheets steht meist die internationale Schreibweise – dort ist „B“ das deutsche H, und „Bb“ das deutsche B.`,
      ['u6-c-g7']),
    lesson('u6-lieder', 'begleiten', 'Melodie rechts, Akkorde links', ['Ein Lied mit Akkordbegleitung spielen', 'Akkordwechsel vorausdenken', 'Akkorde im Puls statt als lange Klänge spielen'], `
Jetzt kommt beides zusammen: Die rechte Hand spielt die Melodie, die linke wechselt die Akkorde – meist am Taktanfang.

Der Akkordwechsel muss **fertig sein, bevor** die „1“ kommt. Deshalb: Schau einen Takt voraus auf das nächste Symbol und bereite den Griff vor.

In „Akkorde im Puls“ schlägt die linke Hand auf 1 und 3 an und lässt dazwischen los. So bekommt die Begleitung Bewegung:

${noten('zaehlen', `
titel: Akkord auf 1 und 3, Pause auf 2 und 4
R: e'2-3 g'2-5 |
L: <c-5 e-3 g-1>4 r <c e g> r |
A: C:1 |
`)}

Wenn die Wechsel bei 60 % nicht sauber klappen, übe im Üben-Bildschirm nur die linke Hand mit Metronom. Das ist keine Strafe, sondern der schnellste Weg.

Das **Largo** von Dvořák kennst du aus Einheit 4 mit einzelnen Grundtönen. Mit vollen Akkorden klingt es wie ein Choral.`,
      ['u6-lamm-akkorde', 'u6-akkord-viertel', 'u6-largo-akkorde']),
    lesson('u6-f-dur', 'begleiten', 'F-Dur dazu: die drei Hauptakkorde', ['F-Dur in enger Lage greifen (c–f–a)', 'C, F und G7 flüssig wechseln'], `
Der dritte Hauptakkord ist **F-Dur** (f – a – c). Auch hier greifen wir eine Umkehrung in der Nähe: **c – f – a** (Finger 5 – 2 – 1).

${tastatur(`
von: g,
bis: c'
tasten: c=5 f=2 a=1
tasten2: e g
text: F-Dur neben C-Dur: Der kleine Finger bleibt auf c, der Daumen geht vom g aufs a
`)}

Der Wechsel C → F:

- Der kleine Finger **bleibt** auf c.
- Finger 2 nimmt das f, der Daumen geht einen Ton höher aufs a.

${noten('', `
titel: Die drei Griffe nebeneinander: Ein Finger bleibt immer liegen
L: <c-5 e-3 g-1>1 | <c-5 f-2 a-1>1 | <h,-5 f-2 g-1>1 | <c e g>1 |
A: C:1 | F:1 | G7:1 | C:1 |
`)}

C, F und G7 heißen **Hauptakkorde** oder Stufen **I, IV und V** der Tonart C-Dur. Die meisten Volks-, Kinder- und Popsongs kommen damit aus. Mit „Ah! vous dirai-je, maman“ spielst du das erste Lied mit allen dreien.`,
      ['u6-c-f-g7', 'u6-weihnachtsmann-akkorde', 'u6-lese-10'], { drills: ['intervalle'] }),
    lesson('u6-symbole', 'theorie', 'Akkordsymbole lesen – und der erste Moll-Akkord', ['Dur, Moll und Septakkord am Symbol unterscheiden', 'a-Moll greifen', 'Die B/H-Falle sicher umgehen'], `
Akkordsymbole sind eine Kurzschrift für die Begleitung:

| Symbol | Bedeutung | Töne (Grundstellung) |
|---|---|---|
| C | C-Dur | c e g |
| F | F-Dur | f a c |
| G | G-Dur | g h d |
| G7 | G-Dur mit kleiner Septime | g h d f |
| Am | a-Moll | a c e |
| Dm | d-Moll | d f a |

- Großbuchstabe allein = **Dur**.
- Kleines **m** dahinter = **Moll**.
- **7** = kleine Septime dazu.

Welche *Umkehrung* du greifst, überlässt das Symbol dir. Faustregel: die, bei der sich die Hand am wenigsten bewegt.

**a-Moll greifen:** Vom C-Dur-Griff aus rutscht die ganze Hand zwei Tasten nach links: **A – c – e**, wieder mit 5 – 3 – 1. Zwei der drei Töne (c und e) hat a-Moll mit C-Dur gemeinsam – deshalb klingen die beiden verwandt, a-Moll nur dunkler.

${noten('', `
titel: C-Dur und a-Moll: zwei gemeinsame Töne, eine andere Farbe
L: <c-5 e-3 g-1>1 | <a,-5 c-3 e-1>1 |
A: C:1 | Am:1 |
`)}

Die Folge C – Am – F – G7 in der Übung steckt in zahllosen Songs der Fünfziger- und Sechzigerjahre.

**B oder H?** International: B = deutsches H, B♭ = deutsches B. Die App zeigt Symbole in der Schreibweise, die du in den Einstellungen gewählt hast.`,
      ['u6-moll-akkorde'], { drills: ['intervalle'] }),
    lesson('u6-improvisieren', 'begleiten', 'Selbst erfinden: Melodie über zwei Akkorden', ['Über C und G7 eine eigene Melodie spielen', 'Hören, welche Töne zu welchem Akkord passen'], `
Diese Lektion hat keine Noten zum Abspielen und keine Wertung. Du brauchst nur die C-Lage rechts und die zwei Griffe C und G7 links.

**So geht es:**

1. Die linke Hand spielt vier Takte: C – C – G7 – C, jeden Akkord einen ganzen Takt lang.
2. Die rechte Hand spielt dazu irgendetwas aus den fünf Tönen c¹ bis g¹. Beginne mit wenigen, langen Tönen.
3. Wiederhole die vier Takte mehrmals. Verändere jedes Mal nur eine Kleinigkeit.

${noten('', `
titel: Das Gerüst: Töne, die zum Akkord gehören, klingen auf der Eins besonders stabil
R: e'1 | g'1 | d'1 | c'1 |
L: <c e g>1 | <c e g>1 | <h, f g>1 | <c e g>1 |
A: C:1 | C:1 | G7:1 | C:1 |
`)}

**Was du dabei hörst:** Über C klingen c, e und g ruhig; d und f wollen weiter. Über G7 ist es umgekehrt – d und f passen, e und c reiben. Am Schluss führt fast jede Melodie von selbst zum c zurück.

Das ist keine Spielerei: Wer über Akkorden improvisiert, lernt Harmonien mit dem Ohr statt mit dem Kopf. Zwei, drei Minuten am Ende einer Übezeit genügen.`,
      [], { checklist: ['Vier Takte C – C – G7 – C links durchgehalten, während rechts frei gespielt hat', 'Eine Melodie gefunden, die mir gefällt, und sie zweimal gleich gespielt'] }),
  ]),

  unit(7, 'Punktierung, Auftakt, Ausdruck', 'Woche 14–15', 'Der Rhythmus wird lebendiger, Lieder beginnen vor der Eins, die Lautstärke wächst und schwindet – und das Pedal bringt Farbe.', [
    lesson('u7-punktiert', 'rhythmus', 'Punktierte Viertel', ['Punktierte Viertel + Achtel sicher zählen', 'Die bekannte Stelle in „Freude, schöner Götterfunken“ original spielen'], `
Den Punkt kennst du von der punktierten Halben: Er verlängert eine Note um die Hälfte. Die **punktierte Viertel** dauert also 1½ Schläge. Fast immer folgt eine einzelne Achtel, die den zweiten Schlag vollmacht.

${noten('zaehlen ohne-finger', `
titel: Die punktierte Viertel klingt über die 2 hinweg; die Achtel kommt auf dem „und“ danach
R: g'4. g'8 g'4 g' | g'4. g'8 g'2 |
`)}

Zähle „**1** (2) **und** 3 4“: Die punktierte Viertel beginnt auf 1 und klingt über die 2 hinweg; die Achtel kommt auf dem „und“ nach der 2.

Der häufigste Fehler: Die Achtel kommt zu früh – auf der 2 statt danach. Zähle die 2 innerlich mit, ohne zu spielen.

Mit der Punktierung klingt Beethovens Thema endlich so, wie du es kennst.`,
      ['u7-punktiert', 'u7-freude-original'],
      { drills: ['rhythmus'], checklist: ['Den Rhythmus geklatscht und „1 – 2 und 3 – 4“ laut gezählt', 'Die 2 mitgezählt, ohne sie zu spielen'], introduces: ['note:punktierte-viertel'] }),
    lesson('u7-auftakt', 'rhythmus', 'Auftakt', ['Einen unvollständigen ersten Takt erkennen', 'Mit dem Einzähler richtig einsetzen'], `
Viele Lieder beginnen nicht auf der Eins, sondern mit einem **Auftakt**: ein paar Noten *vor* dem ersten vollen Takt. Der erste Takt ist dann unvollständig; der letzte Takt des Stücks ist entsprechend kürzer, sodass beide zusammen einen ganzen Takt ergeben.

${noten('zaehlen', `
auftakt: 3
titel: Drei Viertel Auftakt: Der erste Ton kommt auf der Zwei. Die linke Hand hat so lange Pause.
R: c'4-1 e'-3 f'-4 | g'1-5 |
L: r2. | c1-5 |
`)}

**„When the Saints Go Marching In“** beginnt mit drei Vierteln Auftakt. Die App zählt einen vollen Takt vor; dein Einsatz kommt dann auf Schlag 2 des unvollständigen Takts: „1 – 2 – 3 – 4 – (1) – **Oh – when – the** – Saints“. Die Pause der linken Hand im Auftakt ist so lang wie der Auftakt selbst – eine Halbe Pause mit Punkt.

Der Schlusston ist mit einem Haltebogen in den letzten, kurzen Takt hinübergebunden: Halte ihn aus, bis er wirklich zu Ende ist.

**„Oh! Susanna“** (Stephen Foster, 1848) hat einen kürzeren Auftakt: zwei Achtel, also einen Schlag. Zähle „1 – 2 – 3 – **4 und**“ und setze auf der Vier ein. Hier begegnen sich Auftakt, punktierte Viertel und Akkordbegleitung in einem Stück.`,
      ['u7-saints', 'u7-susanna'], { introduces: ['auftakt', 'pause:punktierte-halbe'] }),
    lesson('u7-ausdruck', 'technik', 'Lauter und leiser werden', ['mf (mezzoforte) lesen', 'crescendo und decrescendo über mehrere Töne gestalten'], `
Zwischen p und f liegt **mf** (*mezzoforte*, mittellaut) – die normale Sprechstimme der Musik.

Lautstärke kann sich auch allmählich ändern. Dafür stehen **Gabeln** unter den Noten:

${noten('', `
titel: Die Gabel öffnet sich: lauter werden (crescendo). Sie schließt sich: leiser werden (decrescendo).
R: c'4-1 d' e' f' | g'2 e'2 | g'4-5 f' e' d' | c'1 |
D: p:4 cresc:2. | f:1 | dim:1 | p:1 |
`)}

- **crescendo:** Jeder Ton ein wenig stärker als der vorige. Fang leiser an, als du denkst – sonst ist nach zwei Tönen kein Platz mehr nach oben.
- **decrescendo** (auch *diminuendo*): jeder Ton ein wenig schwächer. Bleib nah an den Tasten, damit die leisen Töne nicht wegbleiben.

Melodien atmen fast immer so: Sie steigen zu einem Höhepunkt und fallen wieder ab. Wenn in einem Stück keine Zeichen stehen, probiere genau das.

Die Auswertung zeigt dir nach dem Durchlauf, wie laut du in den einzelnen Abschnitten gespielt hast.`,
      ['u7-wellen', 'u7-lese-11'], { introduces: ['dynamik:mf', 'gabeln'] }),
    lesson('u7-pedal-klang', 'technik', 'Das Pedal als Klangfarbe', ['Das rechte Pedal treten und hören, was es tut', 'Das Pedalzeichen lesen'], `
Das **rechte Pedal** hebt alle Dämpfer von den Saiten: Töne klingen weiter, auch wenn die Finger loslassen, und der ganze Klang wird größer und weicher. Bei den meisten Digitalpianos ist es ein Fußschalter oder Pedal, das hinten am Instrument eingesteckt wird (Buchse „Sustain“ oder „Pedal“); schau, wo es bei deinem Instrument angeschlossen ist. Hat dein Keyboard keinen Pedalanschluss, lies diese Lektion trotzdem und überspringe die Pedalzeichen in den Stücken – die Töne und der Rhythmus zählen genauso.

**Ausprobieren:** Tritt das Pedal, spiele einen Ton, lass die Taste los – er klingt weiter. Heb den Fuß: Stille. Die Ferse bleibt am Boden, nur der Vorderfuß bewegt sich.

${noten('', `
titel: Die Klammer unter den Noten zeigt, wie lange das Pedal unten bleibt
R: ais'4-4 gis'-3 fis'2-2 | r1 |
L: r1 | dis2-2 cis2-3 |
P: ped:2. _:4 | ped:2. _:4 |
`)}

**„Glocken“** ist ein Wiedersehen: die schwarzen Tasten aus der ersten Woche, jetzt mit Pedal. In jedem Takt trittst du das Pedal auf der Eins und hebst den Fuß auf der Vier – so hat jeder Takt seinen eigenen Nachklang und nichts verschwimmt.

Auf den schwarzen Tasten darf alles ineinanderklingen. Bei den meisten anderen Stücken würde ein durchgetretenes Pedal alles zu Brei machen. Wie man es **wechselt**, während man spielt, kommt später – hier geht es nur um die Farbe und um die Freude am großen Klang.

Die App hört das Pedal mit und rechnet die klingenden Dauern damit. Sobald sie in einem Durchlauf ein Pedal hört, prüft sie im Spielmodus auch die Klammern: getreten am Anfang, gehoben am Ende. Ohne Pedal zählen nur Töne und Rhythmus. Ob es schön klingt, entscheidet dein Ohr.`,
      ['u7-glocken'], { checklist: ['Die Ferse bleibt am Boden', 'Pedal bewusst gehoben und die Stille gehört', 'Ein eigenes kleines Stück auf den schwarzen Tasten mit Pedal gespielt'], introduces: ['pedal'] }),
  ]),

  unit(8, 'C-Dur-Tonleiter und a-Moll', 'Woche 16–17', 'Der Daumenuntersatz öffnet die ganze Oktave, Hilfslinien erweitern den Lesebereich, und mit a-Moll kommt die zweite Klangfarbe.', [
    lesson('u8-untersatz', 'technik', 'Der Daumenuntersatz', ['Den Daumen unter dem 3. Finger hindurchführen, ohne das Handgelenk zu verdrehen', 'Die Bewegung vorbereiten statt nachholen'], `
Eine Tonleiter hat acht Töne, die Hand nur fünf Finger. Die Lösung: Nach dem 3. Finger wandert der **Daumen unter der Hand hindurch** und spielt den vierten Ton. Danach liegt die Hand in einer neuen Fünftonlage.

${noten('', `
titel: Nach dem dritten Finger kommt wieder der Daumen
R: c'4-1 d'-2 e'-3 f'-1 | g'1-2 |
`)}

Worauf es ankommt:

- Der Daumen beginnt seine Reise, **sobald er losgelassen hat** – nicht erst, wenn er gebraucht wird.
- Das **Handgelenk bleibt ruhig** und auf einer Höhe; der Ellbogen schwingt nicht aus.
- Der Arm führt die Hand gleichmäßig seitwärts.

Die Vorübung wechselt nur zwischen e (3) und f (1). Spiele sie langsam und beobachte dein Handgelenk.`,
      ['u8-untersatz'], { checklist: ['Handgelenk bleibt beim Untersatz ruhig', 'Ellbogen schwingt nicht nach außen', 'Kein Akzent auf dem Daumen nach dem Untersatz'] }),
    lesson('u8-c-dur', 'technik', 'Die C-Dur-Tonleiter', ['C-Dur über eine Oktave mit richtigem Fingersatz spielen', 'Erst einzeln, dann in Gegenbewegung, dann parallel', 'Sexte und Oktave als Intervalle erkennen'], `
**Fingersatz rechts aufwärts:** 1 2 3 – 1 2 3 4 5. Abwärts dasselbe rückwärts; dabei greift der 3. Finger *über* den Daumen.

**Fingersatz links aufwärts:** 5 4 3 2 1 – 3 2 1. Hier greift aufwärts der 3. Finger über, abwärts setzt der Daumen unter.

${noten('', `
titel: Oben nur einmal anschlagen und gleich umkehren
R: c'4-1 d'-2 e'-3 f'-1 | g'-2 a'-3 h'-4 c''-5 | h'-4 a'-3 g'-2 f'-1 | e'-3 d'-2 c'2-1 |
`)}

**Zusammen zuerst in Gegenbewegung:** Beide Daumen liegen auf dem mittleren C, die Hände laufen auseinander. Eine Taste kann nur einmal klingen: Das mittlere C schlägt der rechte Daumen an, der linke liegt daneben bereit – deshalb steht links dort eine Pause. Dann haben beide Hände *denselben* Fingersatz zur selben Zeit, und die Daumen setzen gemeinsam unter. Lies dabei die Fingernummern, nicht die Noten.

**Dann parallel:** Jetzt liegen die Wechsel in beiden Händen an verschiedenen Stellen – das ist deutlich schwerer. Nimm dir dafür mehrere Tage. Ziel ist ein gleichmäßiger Lauf ohne hörbare Lücke an den Wechselstellen.

Tonleitern sind ab jetzt dein Aufwärmprogramm: täglich zwei Minuten, langsam, sauber.

**Zwei neue Intervalle** stecken in der Tonleiter:

${noten('ohne-takt ohne-finger', `
titel: Sexte: sechs Töne, Linie ↔ Zwischenraum. Oktave: acht Töne, derselbe Name eine Lage höher.
R: c'2 a' | c' c'' |
T: Sexte:1 | Oktave:1 |
`)}`,
      ['u8-c-dur-rechts', 'u8-c-dur-links', 'u8-c-dur-gegen', 'u8-c-dur-zusammen'], { drills: ['intervalle'] }),
    lesson('u8-dur-aufbau', 'theorie', 'Ganzton, Halbton und der Bau der Dur-Tonleiter', ['Halbton- und Ganztonschritte auf der Tastatur zeigen', 'Das Muster Ganz–Ganz–Halb–Ganz–Ganz–Ganz–Halb kennen'], `
Der kleinste Abstand auf dem Klavier ist der **Halbtonschritt**: von einer Taste zur unmittelbar nächsten, schwarz oder weiß. Zwei Halbtöne ergeben einen **Ganztonschritt**.

${tastatur(`
von: c'
bis: c''
tasten: e'=E f'=F h'=H c''=C
namen: alle
text: Zwischen E und F und zwischen H und C liegt keine schwarze Taste: Das sind die beiden Halbtonschritte.
`)}

Zwischen den weißen Tasten liegt meist eine schwarze (Ganzton) – außer zwischen **e–f** und **h–c** (Halbton).

Jede **Dur-Tonleiter** folgt demselben Muster:

**Ganz – Ganz – Halb – Ganz – Ganz – Ganz – Halb**

Von C aus ergibt das genau die weißen Tasten. Von G aus braucht man ein fis, damit der letzte Schritt ein Halbton wird – deshalb hat G-Dur ein Kreuz. Von D aus braucht man fis und cis – die zwei Kreuze, die du aus der D-Lage kennst. Von F aus braucht man ein b – deshalb hat F-Dur ein Be.

**Zum Ausprobieren:** Spiele das Muster einmal von G und einmal von F aus, mit einem Finger, und sprich „ganz, ganz, halb …“ mit. Du findest die schwarzen Tasten von allein.

Die Töne einer Tonleiter nennt man **Stufen** und schreibt sie mit römischen Zahlen. Die Akkorde auf Stufe I, IV und V kennst du schon: C, F und G.

Das **Lesestück „Tonleiter-Lied“** benutzt die ganze Oktave. Achte auf die kleinen Einsen: Dort setzt der Daumen unter.`,
      ['u8-lese-13']),
    lesson('u8-hilfslinien', 'lesen', 'Hilfslinien lesen', ['Noten über und unter dem System über ihre Hilfslinien bestimmen', 'Von einem bekannten Ton aus abzählen statt raten'], `
Reichen die fünf Linien nicht, wird das System mit kurzen **Hilfslinien** nach oben oder unten verlängert. Eine kennst du längst: das mittlere C. Das Prinzip ist immer gleich – Linie, Zwischenraum, Linie, Zwischenraum, in Schritten weiter.

${noten('namen=oktave ohne-takt ohne-finger', `
titel: Um das mittlere C: rechts hinunter bis zum a, links hinauf bis zum e¹
R: c'2 h | a2 r2 | r1 | r1 |
L: r1 | r1 | c'2 d' | e'2 r2 |
`)}

Die Töne um das mittlere C lassen sich in beiden Systemen schreiben. Welche Hand sie spielt, entscheidet, wo sie stehen: Das a unter dem c¹ steht im Violinschlüssel auf der **zweiten Hilfslinie**, wenn die rechte Hand es spielt.

${noten('namen=oktave ohne-takt ohne-finger', `
titel: Außen: rechts das a² auf der ersten Hilfslinie über dem System, links hinunter bis zum großen C
R: g''2 a'' | h''2 r2 | r1 | r1 |
L: r1 | r1 | f,2 e, | d,2 c, |
`)}

**So liest du Hilfslinien:** Geh vom nächsten sicheren Ton aus. Über dem Violinsystem ist das das g² (es sitzt auf der obersten Linie), unter dem Basssystem das F (es hängt unter der untersten). Von dort zählst du in Schritten. Mit der Zeit erkennst du die häufigsten – a², C – auf einen Blick.

Der Notenlese-Trainer nimmt diese Töne jetzt in seine Karten auf.`,
      ['u8-hilfslinien-mitte', 'u8-hilfslinien-aussen'],
      { drills: ['noten'], introduces: ['hl:violin:unten:2', 'hl:violin:oben:1', 'hl:bass:oben:2', 'hl:bass:unten:1', 'hl:bass:unten:2'] }),
    lesson('u8-a-moll', 'technik', 'a-Moll: der erste Moll-Klang', ['Den a-Moll-Fünftonraum in beiden Händen spielen', 'Dur und Moll hörend unterscheiden'], `
Spielst du fünf weiße Tasten ab **a**, klingt es dunkler als von c aus: Das ist **Moll**. Der Unterschied liegt im dritten Ton – in Moll ist die Terz einen Halbton kleiner.

${noten('namen', `
titel: Ein Ton macht den Unterschied: c² ergibt a-Moll, cis² ergibt A-Dur
R: a'4-1 h' c''2-3 | a'4-1 h' cis''2-3 |
`)}

Die Übung „Moll und Dur“ lässt dich genau das hören: erst als Melodie, dann als Akkord. Sing die beiden dritten Töne nach, wenn du magst – was man singen kann, erkennt man wieder. Der Gehör-Trainer fragt ab jetzt „Dur oder Moll?“.

a-Moll ist die **Paralleltonart** von C-Dur: dieselben Tasten, anderer Grundton, andere Stimmung. Den Akkord dazu (A – c – e) greifst du seit Einheit 6.

Das „Abendlied“ steht in a-Moll und liegt für die rechte Hand eine Lage höher als gewohnt (a¹ bis e²). Lies vom c² aus, das du aus der G-Lage kennst. Die linke Hand spielt tiefer als bisher: Das **A** liegt im untersten Zwischenraum, eine Terz unter dem kleinen c; das H auf der Linie dazwischen.

${tastatur(`
von: a,
bis: f''
links: a,=5 h,=4 c=3 d=2 e=1
rechts: a'=1 h'=2 c''=3 d''=4 e''=5
text: Die a-Moll-Lage in beiden Händen: links kleiner Finger auf A, rechts Daumen auf a¹. Alles weiße Tasten.
`)}

${noten('namen=oktave', `
titel: Die a-Moll-Lage der linken Hand
L: a,4-5 h, c d | e1-1 |
`)}`,
      ['u8-a-moll-rechts', 'u8-a-moll-links', 'u8-moll-dur', 'u8-abendlied', 'u8-lese-12'], { drills: ['gehoer'] }),
  ]),
];
