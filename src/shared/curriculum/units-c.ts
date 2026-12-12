// Units 9–16 (months 5–12): minor positions and transposing, inversions and minor chords, scales,
// independent hands, lead sheets and pedal, rhythm II, first original pieces, the target piece.
// Every unit has its piece of theory, its technique and something to play for its own sake.

import { lesson, noten, tastatur, unit } from './build.js';
import type { Unit } from './types.js';

export const UNITS_C: Unit[] = [
  unit(9, 'Moll-Lagen und Transponieren', 'Monat 5', 'Dieselbe Handform von jedem Ton aus: d-Moll, e-Moll, und ein Stück in drei Tonarten. Dazu: Vorzeichnungen lesen.', [
    lesson('u9-moll-lagen', 'lesen', 'd-Moll und e-Moll', ['Die Moll-Fünftonlagen ab d und ab e greifen', 'Die Vorzeichnung mit einem Kreuz lesen'], `
Die a-Moll-Lage kennst du. Zwei weitere Moll-Lagen liegen fast nur auf weißen Tasten:

- **d-Moll:** d e f g a – alles weiß. Vergleiche mit der D-Lage aus Einheit 5: Dort lag der dritte Finger auf fis, hier auf f. Dieser eine Halbton macht aus Dur Moll.
- **e-Moll:** e fis g a h – der zweite Finger liegt auf fis.

${tastatur(`
von: c'
bis: c''
tasten: e'=1 g'=3 a'=4 h'=5
tasten2: fis'=2
text: Die e-Moll-Lage: Der zweite Finger liegt auf Fis
`)}

e-Moll hat dieselbe Vorzeichnung wie G-Dur: **ein Kreuz** auf der obersten Linie. Jedes f wird fis.

${noten('namen', `
tonart: e-Moll
titel: Ein Kreuz am Anfang: die Vorzeichnung von G-Dur und e-Moll
R: e'4-1 fis' g' a' | h'1-5 |
`)}

**Moll-Regel für die Hand:** In jeder Moll-Lage ist der Schritt vom zweiten zum dritten Finger ein Halbton, in jeder Dur-Lage der vom dritten zum vierten. Fühle das einmal in a, d und e nach.

Das „Abendlied“ erscheint hier in d-Moll – dieselbe Melodie, eine Quarte höher. In der rechten Hand taucht dabei das a² auf seiner Hilfslinie auf.`,
      ['u9-d-moll-lage', 'u9-e-moll-lage', 'u9-abendlied-d'], { introduces: ['vorzeichnung:1'] }),
    lesson('u9-transponieren', 'lesen', 'Transponieren: ein Stück, drei Tonarten', ['Ein bekanntes Stück in zwei weiteren Lagen lesen und spielen', 'Ein kurzes Lied ohne Noten in eine andere Lage versetzen'], `
**Transponieren** heißt: ein Stück von einem anderen Ton aus spielen. Alle Abstände bleiben gleich, nur die Tasten ändern sich. Du hast das mit dem „Kleinen Lamm“ schon getan.

Das Largo von Dvořák kennst du in C. Hier steht es in G und in F:

${noten('', `
tonart: G
titel: Largo in G: dieselben Abstände, Startton h¹ statt e¹
R: h'4-3 d''-5 d''2 | h'4-3 a' g'2 |
L: g1-5 | g1 |
`)}

Lies nicht Ton für Ton neu. Sag dir: „Es beginnt auf dem dritten Ton der Lage, springt zum fünften, …“ – dann spielt die Hand das Muster, das sie schon kennt.

**Ohne Noten:** Spiele „Kleines Lamm“ oder „Freude, schöner Götterfunken“ nach Gehör in der a-Moll-Lage. Es klingt plötzlich traurig – dieselbe Melodie, eine andere Farbe. Dann in e-Moll. Das dauert fünf Minuten und schult Ohr und Hand zugleich.

Warum das wichtig ist: Sängerinnen und Sänger brauchen Lieder oft höher oder tiefer. Und wer transponieren kann, hat verstanden, dass Musik aus Abständen besteht, nicht aus Tastennamen.`,
      ['u9-largo-g', 'u9-largo-f'], { checklist: ['Ein Lied nach Gehör in a-Moll gespielt', 'Dasselbe Lied in einer dritten Lage gespielt'] }),
    lesson('u9-tonarten', 'theorie', 'Vorzeichnungen lesen', ['Aus der Vorzeichnung die Tonart bestimmen', 'Wissen, welche Töne in G-, D- und F-Dur erhöht oder erniedrigt sind'], `
Die Vorzeichnung am Zeilenanfang verrät die Tonart. Bisher sind dir vier begegnet:

| Vorzeichnung | Dur-Tonart | Moll-Tonart | veränderte Töne |
|---|---|---|---|
| nichts | C-Dur | a-Moll | – |
| 1 Kreuz | G-Dur | e-Moll | fis |
| 2 Kreuze | D-Dur | h-Moll | fis, cis |
| 1 Be | F-Dur | d-Moll | b |

${noten('ohne-finger', `
tonart: G
titel: G-Dur: ein Kreuz. Das fis wird nicht mehr an der Note markiert.
R: g'4 a' h' c'' | d'' e'' fis'' g'' |
`)}

**Zwei Faustregeln:**

- **Kreuze:** Die Dur-Tonart liegt einen Halbton über dem letzten Kreuz. Letztes Kreuz fis → G-Dur. Letztes Kreuz cis → D-Dur.
- **Be:** Ein Be ist F-Dur. Bei mehreren ist das *vorletzte* Be der Name der Tonart.

Jede Vorzeichnung gehört zu **einer Dur- und einer Moll-Tonart**, die dieselben Töne benutzen – den Paralleltonarten. Welche von beiden gemeint ist, verraten Anfang und Schluss: Ein Stück endet fast immer auf seinem Grundton.

**Vor jedem neuen Stück:** erst die Vorzeichnung ansehen, die veränderten Tasten einmal anschlagen, dann erst lesen.`,
      []),
  ]),

  unit(10, 'Umkehrungen und Moll-Akkorde', 'Monat 5–6', 'Akkorde in allen Stellungen, die Kadenz in drei Tonarten, Moll-Akkorde – und ein Seemannslied mit nur zwei Griffen.', [
    lesson('u10-umkehrungen', 'begleiten', 'Umkehrungen', ['C-Dur in Grundstellung, erster und zweiter Umkehrung greifen', 'Umkehrungen am Notenbild erkennen'], `
In Einheit 6 hast du gesehen: Ein Akkord bleibt derselbe, egal welcher Ton unten liegt. Jetzt greifst du alle drei Stellungen bewusst.

${noten('ohne-takt', `
titel: Grundstellung, 1. Umkehrung, 2. Umkehrung: Der unterste Ton wandert nach oben
R: <c'-1 e'-3 g'-5>1 | <e'-1 g'-2 c''-5>1 | <g'-1 c''-3 e''-5>1 |
T: Grundstellung:1 | 1._Umkehrung:1 | 2._Umkehrung:1 |
`)}

**Am Notenbild erkennen:** In der Grundstellung stehen die Noten gleichmäßig übereinander (Terz + Terz, der „Schneemann“). In den Umkehrungen ist eine Lücke größer – eine Quarte. Der Grundton ist immer **der obere Ton dieser Quarte**.

**Fingersatz rechts:** 1–3–5, dann 1–2–5, dann 1–3–5. Links gespiegelt: 5–3–1, 5–3–1, 5–2–1.

Die Griffe aus Einheit 6 waren genau solche Umkehrungen: c–f–a ist F-Dur in der zweiten Umkehrung. Jetzt weißt du, warum sie so bequem neben C-Dur liegen.`,
      ['u10-umkehrungen', 'u10-umkehrungen-links']),
    lesson('u10-stufen', 'theorie', 'Stufen: I, IV und V in jeder Tonart', ['Die Hauptdreiklänge einer Dur-Tonart aus der Tonleiter ableiten', 'Die Kadenz I–IV–V7–I in C, G und F greifen'], `
Baut man auf jedem Ton einer Tonleiter einen Dreiklang, bekommt man sieben Akkorde. Drei davon tragen fast jedes Lied: die auf der **ersten, vierten und fünften Stufe**.

| Tonart | I | IV | V7 |
|---|---|---|---|
| C-Dur | C | F | G7 |
| G-Dur | G | C | D7 |
| F-Dur | F | B (international: B♭) | C7 |

Die Folge **I – IV – V7 – I** heißt **Kadenz**. Sie ist die Grundformel der tonalen Musik: Aufbruch, Entfernung, Spannung, Heimkehr.

${noten('', `
titel: Die Kadenz in C-Dur: rechts die Akkorde in enger Lage, links die Grundtöne
R: <c'-1 e'-3 g'-5>2 <c'-1 f'-3 a'-5>2 | <h-1 f'-4 g'-5>2 <c'-1 e'-3 g'-5>2 |
L: c2-5 f2-2 | g2-1 c2-5 |
A: C:2 F:2 | G7:2 C:2 |
`)}

Wer in Stufen denkt, kann ein Lied in jede Tonart mitnehmen: „Kleines Lamm“ ist I – I – V7 – I, egal ob in C, G oder F.

In G-Dur und F-Dur fühlen sich die Griffe genauso an wie in C-Dur – dieselben Handformen, nur an einer anderen Stelle. In F-Dur begegnet dir im Akkordsymbol die **B/H-Falle**: „Bb“ ist der Akkord auf dem deutschen B.`,
      ['u10-kadenz-c', 'u10-kadenz-g', 'u10-kadenz-f']),
    lesson('u10-moll-akkorde', 'begleiten', 'Moll-Akkorde und die Kadenz in a-Moll', ['Am, Dm und E7 greifen', 'Hören, wie die Dominante in Moll klingt'], `
Auch Moll hat seine drei Hauptakkorde. In a-Moll: **Am** (I), **Dm** (IV) und **E7** (V).

${tastatur(`
von: g,
bis: c'
tasten: a,=5 c=3 e=1
tasten2: d f
text: a-Moll (A–c–e) und d-Moll als Nachbargriff (A–d–f): Der kleine Finger bleibt liegen
`)}

Die Griffe verhalten sich wie die in C-Dur:

- **Am → Dm:** Der kleine Finger bleibt auf A, die oberen beiden rücken einen Ton höher (A – d – f).
- **Am → E7:** Der Daumen bleibt auf e, der kleine Finger rutscht einen Halbton tiefer auf **Gis** (Gis – d – e). Das ist derselbe Wechsel wie von C nach G7.

Das **gis** gehört eigentlich nicht zu den Tönen von a-Moll. Man erhöht das g, damit die Dominante so zwingend zurückführt wie in Dur. Spiele E7 einmal mit g statt gis – du hörst sofort, warum.

**Em** (e – g – h) ist der dritte weiße Moll-Dreiklang. Er kommt oft zwischen C und Am vor; greife ihn in der Grundstellung mit 5–3–1.`,
      ['u10-kadenz-a-moll'], { drills: ['intervalle'] }),
    lesson('u10-moll-lied', 'begleiten', 'Ein Lied in Moll begleiten', ['Ein Lied mit zwei Akkorden in Grundstellung begleiten', 'Die Hand als Ganzes zwischen zwei Lagen versetzen'], `
**„What Shall We Do with the Drunken Sailor“** ist ein Shanty aus dem 19. Jahrhundert – ein Arbeitslied, zu dem Matrosen gemeinsam am Tau zogen. Es kommt mit zwei Akkorden aus: **Dm** und **C**.

Hier greifst du beide in der **Grundstellung** (5–3–1) und versetzt die ganze Hand um eine Taste: d–f–a wird zu c–e–g. Die Form der Hand ändert sich nicht.

${noten('', `
titel: Die Melodie zeichnet die Akkorde nach: erst d–f–a, zwei Takte später c–e–g
R: a'4-5 d'-1 f'-3 a'-5 | g'4-5 c'-1 e'-3 g'-5 |
L: <d-5 f-3 a-1>1 | <c-5 e-3 g-1>1 |
A: Dm:1 | C:1 |
`)}

Die Melodie steht ohne Vorzeichen und klingt trotzdem nach Moll: Sie benutzt die weißen Tasten von d aus. Diese alte Tonleiter heißt **dorisch** – du hörst sie in vielen Volksliedern.

In der rechten Hand wechselt mehrmals die Lage. Achte auf die Fingerzahlen am Taktanfang; sie zeigen dir jede neue Position.

Wenn das Lied sitzt: Spiele die linke Hand im Puls (Akkord auf 1 und 3), wie in Einheit 6.`,
      ['u10-sailor']),
  ]),

  unit(11, 'Tonleitern und gebrochene Dreiklänge', 'Monat 6–7', 'G-Dur, F-Dur und a-Moll, C-Dur über zwei Oktaven – und Akkorde, die sich in einzelne Töne auflösen.', [
    lesson('u11-g-f-dur', 'technik', 'G-Dur und F-Dur', ['G-Dur und F-Dur mit richtigem Fingersatz spielen, jede Hand einzeln', 'Die Vorzeichnung beim Spielen im Kopf behalten'], `
**G-Dur** hat denselben Fingersatz wie C-Dur – rechts 1 2 3 – 1 2 3 4 5, links 5 4 3 2 1 – 3 2 1 –, mit fis statt f.

**F-Dur** ist rechts anders: **1 2 3 4 – 1 2 3 4**. Der Daumen setzt erst nach dem vierten Finger unter, weil er nicht auf die schwarze Taste b soll. Links bleibt es beim gewohnten 5 4 3 2 1 – 3 2 1.

${noten('', `
tonart: F
titel: F-Dur rechts: Der vierte Finger nimmt das b, erst dann setzt der Daumen unter
R: f'4-1 g'-2 a'-3 b'-4 | c''-1 d''-2 e''-3 f''-4 |
`)}

**Grundregel für alle Tonleitern:** Der Daumen spielt nie eine schwarze Taste, wenn es sich vermeiden lässt. Daraus ergeben sich fast alle Fingersätze.

Übe jede Hand einzeln. **Zielmarke für das Ende des ersten Jahres:** C-, G- und F-Dur über zwei Oktaven, jede Hand einzeln, in Achteln bei ♩ ≈ 72–80. Das ist ein Tempo, das sich in Ruhe erreichen lässt – Gleichmäßigkeit zählt mehr als Geschwindigkeit.`,
      ['u11-g-dur-rechts', 'u11-g-dur-links', 'u11-f-dur-rechts', 'u11-f-dur-links']),
    lesson('u11-moll-tonleitern', 'theorie', 'Wie Moll gebaut ist', ['Die natürliche und die harmonische a-Moll-Tonleiter spielen', 'Verstehen, warum es in Moll einen erhöhten siebten Ton gibt'], `
Die **natürliche Moll-Tonleiter** benutzt dieselben Töne wie ihre Dur-Parallele, beginnt aber auf deren sechstem Ton. a-Moll: alle weißen Tasten von a bis a. Das Muster heißt:

**Ganz – Halb – Ganz – Ganz – Halb – Ganz – Ganz**

Die Halbtöne liegen jetzt zwischen dem 2. und 3. und zwischen dem 5. und 6. Ton.

Der natürlichen Form fehlt etwas: der Halbtonschritt zum Grundton hinauf, der in Dur so zielstrebig klingt. Deshalb erhöht man oft den siebten Ton – aus g wird **gis**. Das ist die **harmonische Moll-Tonleiter**.

${noten('namen', `
titel: Harmonisches a-Moll: Zwischen f und gis liegt ein auffällig großer Schritt
R: e''4-2 f''-3 gis''-4 a''-5 | gis''-4 f''-3 e''2-2 |
`)}

Zwischen f und gis liegen drei Halbtöne. Dieser Schritt gibt harmonischem Moll seinen leicht orientalischen Klang – und er ist der Grund für den E7-Akkord mit gis, den du in Einheit 10 gegriffen hast.

**Fingersatz:** wie C-Dur. Rechts 1 2 3 – 1 2 3 4 5, links 5 4 3 2 1 – 3 2 1. Der vierte Finger rechts muss sich für das gis etwas strecken.

d-Moll und e-Moll funktionieren genauso: In d-Moll wird das c zum cis, in e-Moll das d zum dis.`,
      ['u11-a-moll-natuerlich', 'u11-a-moll-harmonisch', 'u11-a-moll-links']),
    lesson('u11-zwei-oktaven', 'technik', 'C-Dur über zwei Oktaven', ['Die Tonleiter in Achteln spielen', 'Das Fingersatz-Muster über zwei Oktaven fortsetzen', 'Das c³ auf seinen zwei Hilfslinien lesen'], `
Zuerst das Tempo, dann die Strecke: Spiele die bekannte Oktave in **Achteln** – zwei Töne pro Schlag, ohne dass die Daumenwechsel lauter werden.

Über zwei Oktaven wiederholt sich das Muster **1 2 3 – 1 2 3 4**. Der fünfte Finger kommt nur ganz oben, auf dem letzten Ton.

${noten('namen=oktave', `
titel: Der Weg nach oben endet auf dem c³ – zwei Hilfslinien über dem System
R: f''8-1 g''-2 a''-3 h''-4 c'''2-5 |
`)}

Das **c³** liegt auf der zweiten Hilfslinie über dem Violinsystem. Zähle vom a² (erste Hilfslinie) aus: a², h² darüber, c³ auf der nächsten Linie.

**So übst du lange Läufe:**

- Erst nur die Wechselstellen: 3–1 und 4–1, jeweils zwei Töne davor und danach.
- Dann mit Akzent auf jedem Schlag (jedem zweiten Ton), um die Achtel paarweise zu bündeln.
- Der Arm gleitet gleichmäßig mit; der Oberkörper darf sich leicht zur Seite neigen.`,
      ['u11-c-dur-achtel', 'u11-c-dur-2-oktaven'], { introduces: ['hl:violin:oben:2'] }),
    lesson('u11-arpeggien', 'technik', 'Gebrochene Dreiklänge', ['Dreiklänge als gebrochenen Akkord über eine Oktave spielen', 'Die Hand öffnen, ohne sie zu verspannen'], `
Ein **gebrochener Dreiklang** – auch *Arpeggio* – spielt die Töne eines Akkords nacheinander statt gleichzeitig: c – e – g – c und zurück. Die Hand öffnet sich dabei über eine ganze Oktave.

${noten('', `
titel: C-Dur gebrochen: rechts 1–2–3–5, links 5–4–2–1
R: c'8-1 e'-2 g'-3 c''-5 g'-3 e'-2 c'4-1 | r1 |
L: r1 | c8-5 e-4 g-2 c'-1 g-2 e-4 c4-5 |
`)}

Die Hand soll **weich** bleiben. Spanne die Finger nicht wie einen Fächer auf, sondern lass das Handgelenk den Fingern folgen: Es wandert mit nach rechts und wieder zurück.

Der Fingersatz links (5–4–2–1) wirkt zunächst ungewohnt. Er ist der Standard, auf dem später alle Arpeggien aufbauen.

Dasselbe in a-Moll zeigt dir wieder den Unterschied: eine kleine Terz unten, eine große darüber – in Dur ist es umgekehrt.`,
      ['u11-arpeggio-c', 'u11-arpeggio-am']),
  ]),

  unit(12, 'Unabhängige Hände', 'Monat 7–8', 'Zwei Stimmen, die Verschiedenes tun: Kanon, zweistimmiges Spiel, gebunden gegen kurz, Melodie über einer fließenden Begleitung.', [
    lesson('u12-zweistimmig', 'lesen', 'Zwei Stimmen', ['Einen Kanon spielen: Die linke Hand folgt der rechten', 'Ein zweistimmiges Stück mit eigenständiger linker Hand spielen'], `
Bisher hat eine Hand geführt und die andere gestützt. Jetzt werden beide gleichberechtigt.

Im **Kanon** spielt die linke Hand dasselbe wie die rechte – einen Takt später und eine Oktave tiefer. Jede Hand für sich ist leicht; die Schwierigkeit liegt darin, zwei Melodien gleichzeitig im Kopf zu behalten.

${noten('', `
titel: Der Kanon beginnt: Die linke Hand setzt einen Takt später mit derselben Melodie ein
R: c'4-1 d' e' c' | e'4 f' g'2 |
L: r1 | c4-5 d e c |
`)}

**So übst du Zweistimmiges:**

1. Jede Hand allein, bis sie ohne Nachdenken läuft.
2. Zusammen, sehr langsam. Bleib an jeder Stelle stehen, an der es hakt, und sieh nach, *was genau* zusammenfällt.
3. Spiele eine Hand und **singe oder summe** die andere. Das ist schwer – und das Wirksamste, was du für die Unabhängigkeit tun kannst.

Im **Andantino** hat die linke Hand eine eigene Linie in Vierteln, während die rechte in ruhigen Halben singt. Hier gilt: links leiser als rechts. Die Melodie soll oben liegen.`,
      ['u12-kanon', 'u12-andantino']),
    lesson('u12-artikulation', 'technik', 'Rechts gebunden, links kurz', ['In jeder Hand eine andere Artikulation spielen', 'Eine Melodie über einer leisen Begleitung hervorheben'], `
Die nächste Stufe der Unabhängigkeit: Beide Hände spielen gleichzeitig, aber **verschieden** – die eine legato, die andere staccato.

${noten('', `
titel: Rechts ein Bogen, links Punkte
R: c'4-1( d' e' f') |
L: c4-5-. g-1-. c-. g-. |
`)}

Das Gehirn will beide Hände gleich behandeln. Am Anfang wird entweder alles kurz oder alles gebunden. Hilfen:

- Spiele es zuerst auf der Tischplatte: rechts streichen, links tippen.
- Dann am Klavier in halbem Tempo, mit Blick auf die linke Hand.
- Übertreibe: rechts besonders dicht, links besonders kurz.

In dieser Übung zählt die **Dauer** für einen sauberen Durchlauf – nur so siehst du, ob jede Hand wirklich ihre Artikulation gespielt hat.

Die gleiche Trennung brauchst du für die **Lautstärke**: Melodie etwas kräftiger, Begleitung zurückgenommen. Die Auswertung zeigt dir den Unterschied zwischen den Händen als „Balance“.`,
      ['u12-legato-staccato']),
    lesson('u12-alberti', 'begleiten', 'Die Alberti-Begleitung', ['Einen Akkord in der Figur unten – oben – Mitte – oben brechen', 'Eine Melodie über einer gleichmäßig laufenden Begleitung spielen'], `
Die **Alberti-Figur** – benannt nach Domenico Alberti, der sie im 18. Jahrhundert ständig benutzte – macht aus drei Akkordtönen eine fließende Bewegung: **unten – oben – Mitte – oben**. Sie ist das Standardmuster der Wiener Klassik; Mozarts Sonaten sind voll davon.

${noten('', `
titel: C-Dur und G7 als Alberti-Figur: Der Daumen kehrt immer wieder zum g zurück
L: c8-5 g-1 e-3 g-1 c g e g | h,8-5 g-1 f-2 g-1 h, g f g |
A: C:1 | G7:1 |
`)}

Die Hand dreht sich dabei leicht hin und her, wie beim Aufschließen einer Tür. Der Daumen spielt jeden zweiten Ton und drängt sich gern vor – halte ihn **leicht**.

Das Stück dazu legt eine ruhige Melodie über die Figur. Übe die linke Hand, bis sie von allein läuft und du ihr nicht mehr zuhören musst. Erst dann kommt die rechte dazu.`,
      ['u12-alberti', 'u12-alberti-stueck']),
    lesson('u12-form', 'theorie', 'Phrase und Form', ['Phrasen von vier Takten erkennen', 'Frage und Antwort, Wiederholung und Kontrast in einem Stück benennen'], `
Musik gliedert sich wie Sprache in Sätze. Ein musikalischer Satz heißt **Phrase** und ist meistens **vier Takte** lang.

Oft gehören zwei Phrasen zusammen wie Frage und Antwort: Die erste endet offen (nicht auf dem Grundton), die zweite schließt.

${noten('ohne-finger', `
titel: „Freude, schöner Götterfunken“: Die Frage endet auf d¹, die Antwort auf c¹
R: e'4 e' f' g' | g' f' e' d' | c' c' d' e' | e'2 d'2 |
R: e'4 e' f' g' | g' f' e' d' | c' c' d' e' | d'2 c'2 |
T: Frage:1 | _:1 | _:1 | offen:1 | Antwort:1 | _:1 | _:1 | Schluss:1 |
`)}

Größere Abschnitte bezeichnet man mit Buchstaben. Kehrt ein Teil wieder, bekommt er denselben Buchstaben:

- **A A′** – zweimal dasselbe, mit verändertem Schluss (wie oben).
- **A B A** – ein Mittelteil mit etwas Neuem, dann die Rückkehr. So ist „Ah! vous dirai-je, maman“ gebaut, und auch „Kuckuck, Kuckuck“.

**Warum das beim Üben hilft:** Wer die Form sieht, übt weniger. In einem A-B-A-Stück ist ein Drittel der Arbeit schon getan, wenn der A-Teil sitzt. Und wer in Phrasen denkt, spielt musikalischer: zu einem Ziel hin und am Ende ein wenig zurück.

**Aufgabe:** Sieh dir das Largo aus Einheit 4 an. Wo endet die Frage, wo die Antwort? Was ist in der zweiten Zeile anders?`,
      []),
  ]),

  unit(13, 'Lead-Sheets und Pedal', 'Monat 8–9', 'Aus Melodie und Akkordsymbolen eine eigene Begleitung bauen – und mit dem Pedal Klänge verbinden, ohne dass sie verschwimmen.', [
    lesson('u13-begleitmuster', 'begleiten', 'Begleitmuster', ['Grundton–Quinte im 4/4-Takt spielen', 'Bass–Akkord–Akkord im 3/4-Takt spielen'], `
Ein Akkordsymbol sagt, *welche* Töne passen – nicht, *wie* du sie spielst. Dafür gibt es **Begleitmuster**. Zwei, die fast überall funktionieren:

**Grundton – Quinte** (4/4): Die linke Hand wechselt zwischen dem tiefsten und dem höchsten Ton des Akkords. Das klingt nach Marsch, Country oder Volkslied.

**Bass – Akkord – Akkord** (3/4): Der Grundton auf der Eins, der Rest des Akkords auf Zwei und Drei. Das ist die Walzer-Begleitung.

${noten('zaehlen', `
takt: 3/4
titel: Walzer: der Bass auf der Eins, darüber zweimal der Griff
L: c4-5 <e-3 g-1> <e g> | h,-5 <f-2 g-1> <f g> |
A: C:2. | G7:2. |
`)}

Beim Walzer ist die Eins schwer und die Zwei und Drei leicht – wie ein Schritt und zwei Nachstellschritte. Der kleine Finger darf klingen, die beiden Akkorde tupfen nur.`,
      ['u13-grundton-quinte', 'u13-walzer']),
    lesson('u13-leadsheet', 'begleiten', 'Nach Lead-Sheet spielen', ['Ein Lied nur aus Melodie und Akkordsymbolen begleiten', 'Symbole mit Septime und B♭ sicher lesen'], `
Ein **Lead-Sheet** notiert nur die Melodie und die Akkordsymbole darüber. Die Begleitung gestaltest du selbst. So werden Pop, Jazz und Volkslieder meistens aufgeschrieben.

${noten('', `
takt: 3/4
tonart: F
auftakt: 1
titel: So sieht ein Lead-Sheet aus: „Amazing Grace“, die ersten Takte
R: c'4 | f'2 a'8 f' | a'2 g'4 | f'2 d'4 | c'2 c'4 |
A: _:4 | F:2. | F:2. | Bb:2. | F:2. |
`)}

**„Amazing Grace“** steht hier in F-Dur. Das Symbol **B♭** (international „Bb“) ist der Akkord auf dem deutschen B: b – d – f. In der Nähe von F-Dur greifst du ihn als f – b – d.

Das Stück in der App zeigt dir **eine mögliche Begleitung**: Bass und Griff im Walzer-Rhythmus. Lerne sie – und dann löse dich davon:

1. Spiele nur die Grundtöne als punktierte Halbe.
2. Spiele volle Akkorde, einen pro Takt.
3. Spiele das Walzer-Muster.
4. Wechsle innerhalb des Liedes zwischen diesen Möglichkeiten.

Für dieses freie Begleiten gibt es keine Wertung; die App kann nicht wissen, was du dir ausgedacht hast. Nimm die Melodie aus dem Bild oben oder schreibe sie dir ab.`,
      ['u13-amazing-grace'], { checklist: ['„Amazing Grace“ nur nach Melodie und Symbolen begleitet', 'Zwei verschiedene Begleitmuster im selben Lied ausprobiert'] }),
    lesson('u13-symbole', 'theorie', 'Akkordsymbole II: Septime und Bass', ['Symbole mit 7 und mit Schrägstrich lesen', 'Aus einem Symbol die Töne ableiten'], `
In Lead-Sheets stehen mehr Symbole als die sechs aus Einheit 6. Drei Bauarten decken fast alles ab, was dir in Volksliedern und einfachen Popsongs begegnet:

| Symbol | gelesen | Töne |
|---|---|---|
| C7 | C sieben | c e g b – Dur-Dreiklang mit kleiner Septime |
| Am7 | a-Moll sieben | a c e g – Moll-Dreiklang mit kleiner Septime |
| C/E | C über E | c e g, aber mit **e als tiefstem Ton** |

${noten('ohne-takt ohne-finger', `
titel: C, C7, Am7 und C/E in Noten
R: <c' e' g'>1 | <c' e' g' b'>1 | <a' c'' e'' g''>1 | <e' g' c''>1 |
A: C:1 | C7:1 | Am7:1 | C/E:1 |
`)}

**Die kleine Septime** liegt einen Ganzton unter dem Grundton, eine Oktave höher gedacht: bei C das b, bei G das f, bei D das c. Akkorde mit 7 klingen gespannt und führen weiter – G7 nach C, C7 nach F.

**Der Schrägstrich** nennt nach dem Akkord den **Basston**. C/E ist nichts anderes als C-Dur in der ersten Umkehrung – aufgeschrieben für jemanden, der nur Symbole liest. So entstehen Basslinien, die in Schritten gehen: C – C/E – F.

**Vier Töne, drei Finger?** Bei Septakkorden darfst du einen Ton weglassen, am ehesten die Quinte. Genau das tust du seit Einheit 6 beim G7-Griff H – f – g: Grundton, Terz und Septime, ohne das d.

**Zum Ausprobieren:** Greife C, dann C7 (nimm das b dazu), dann F. Hörst du, wie das b nach unten zum a zieht?`,
      []),
    lesson('u13-bindepedal', 'technik', 'Bindepedal', ['Das Pedal kurz nach dem neuen Akkord wechseln', 'Hören, wann der Klang verschwimmt'], `
In Einheit 7 hast du das Pedal als Klangfarbe benutzt. Jetzt soll es Akkorde **verbinden**, die die Hände allein nicht lückenlos schaffen.

Der Trick heißt **Bindepedal** (oder synkopiertes Pedal): Der Fuß wechselt nicht *mit* dem neuen Akkord, sondern **kurz danach**.

${noten('', `
titel: Jede Klammer ist ein Pedal. An der Nahtstelle: Hände spielen – Fuß hoch – Fuß gleich wieder runter.
R: e'2-2 g'2-4 | f'2-3 a'2-5 |
L: <c-5 e-3 g-1>1 | <c-5 f-2 a-1>1 |
A: C:1 | F:1 |
P: ped:1 | ped:1 |
`)}

**In Zeitlupe:**

1. Akkord anschlagen, Pedal treten.
2. Nächsten Akkord anschlagen – das Pedal ist **noch unten**.
3. Sofort danach: Fuß hoch und gleich wieder runter. Die Finger halten den neuen Akkord währenddessen fest.

Sprich dazu: „Spie-len – **hoch-runter**“. Wechselst du zu früh, entsteht ein Loch. Wechselst du zu spät oder gar nicht, klingen zwei Akkorde ineinander.

Die App hört das Pedal mit: Nach einem Durchlauf im Spielmodus zeigt sie, welche Wechsel gesessen haben, welche zu spät oder zu früh kamen und wo einer fehlte. Ob es verschwimmt, entscheidet trotzdem dein Ohr – nimm dich auf und höre nach.

Die **„Abendstimmung“** legt eine Melodie über gebrochene Akkorde. Das Pedal wechselt mit jeder Harmonie.`,
      ['u13-pedal', 'u13-abendstimmung'], { checklist: ['Ferse am Boden, nur der Vorderfuß bewegt sich', 'Kein Loch und kein Verschwimmen an den Wechselstellen gehört', 'Eine Aufnahme angehört'] }),
    lesson('u13-eigene-begleitung', 'begleiten', 'Selbst erfinden: dein eigenes Begleitmuster', ['Zu einer Akkordfolge ein eigenes Muster finden', 'Ein bekanntes Lied auf drei Arten begleiten'], `
Diese Lektion hat keine Noten zum Abspielen und keine Wertung.

Nimm die Folge **C – Am – F – G7**, die du aus Einheit 6 kennst, je ein Takt. Die linke Hand spielt sie viermal hintereinander, jedes Mal anders:

1. als liegende Akkorde,
2. als Grundton – Quinte,
3. gebrochen: unten – Mitte – oben – Mitte,
4. mit einem Rhythmus, den du dir selbst ausdenkst.

${noten('', `
titel: Ein Beispiel für Runde 3: jeder Akkord als gebrochener Dreiklang in Achteln
L: c8-5 e-3 g-1 e c e g e | a,8-5 c-3 e-1 c a, c e c |
A: C:1 | Am:1 |
`)}

Wenn ein Muster läuft, lass die rechte Hand dazukommen: lange Töne aus dem jeweiligen Akkord, dann kleine Verbindungen dazwischen.

Mit Pedal (ein Wechsel pro Takt) klingt das schon nach einem richtigen Stück. Viele Songs sind genau so entstanden: eine Akkordfolge, ein Muster, eine Melodie, die sich darüber findet.`,
      [], { checklist: ['Die Akkordfolge mit vier verschiedenen Mustern gespielt', 'Mit der rechten Hand eine Melodie dazu gefunden'] }),
  ]),

  unit(14, 'Rhythmus II und Ausdruck', 'Monat 9–10', 'Sechzehntel, Synkopen, der Sechsachteltakt – und die Zeichen, die sagen, wohin es geht: Wiederholung, Klammern, Fermate.', [
    lesson('u14-sechzehntel', 'rhythmus', 'Sechzehntel', ['Sechzehntel zählen – vier auf jeden Schlag: „1 e und e“', 'Viertel, Achtel und Sechzehntel im selben Puls spielen'], `
Eine **Sechzehntel** dauert ein Viertel eines Schlags: Vier Sechzehntel füllen einen Schlag, also eine Viertelnote. Sie hat zwei Fähnchen oder – in Gruppen – einen **Doppelbalken**.

${noten('zaehlen ohne-finger', `
titel: Ein Schlag, geteilt in zwei Achtel und in vier Sechzehntel
R: g'4 g'8 g' g'16 g' g' g' g'4 |
`)}

Zähle „**1 e und e 2 e und e**“. Die Zahl fällt auf den Klick, das „und“ in die Mitte, die beiden „e“ dazwischen.

Sechzehntel sind nicht „schnell“ – sie sind vier pro Schlag. Stell das Metronom so langsam, dass sie bequem gleichmäßig werden. Der häufigste Fehler: Die Gruppe wird gehetzt, und nach ihr entsteht ein Loch.

**Übung ohne Klavier:** Geh im Zimmer im Puls und klatsche dazu abwechselnd Viertel, Achtel und Sechzehntel. Die Füße halten das Tempo, die Hände teilen es.`,
      ['u14-sechzehntel-klopfen', 'u14-sechzehntel-lauf'],
      { drills: ['rhythmus'], checklist: ['„1 e und e“ laut gezählt', 'Viertel, Achtel und Sechzehntel im Gehen geklatscht'], introduces: ['note:sechzehntel'] }),
    lesson('u14-synkopen', 'rhythmus', 'Synkope und Nachschlag', ['Einen Ton zwischen den Schlägen beginnen und über den nächsten Schlag halten', 'Die Achtelpause lesen'], `
Normalerweise fallen die wichtigen Töne auf die Schläge. Bei einer **Synkope** beginnt ein Ton *zwischen* zwei Schlägen und klingt über den nächsten Schlag hinweg. Der Schlag selbst bleibt stumm – das gibt der Musik ihren Schwung.

${noten('zaehlen ohne-finger', `
titel: Kurz – lang – kurz: Der lange Ton beginnt auf dem „und“ und klingt über die Zwei hinweg
R: g'8 g'4 g'8 g'2 |
`)}

Der lange Ton ist hier als zwei gebundene Achtel geschrieben: So siehst du, wo der zweite Schlag liegt, auch wenn du ihn nicht spielst. Zähle „**1 und** (2) **und** 3“ und klatsche die Zwei innerlich mit.

Verwandt ist der **Nachschlag**: Auf dem Schlag steht eine **Achtelpause** – das Zeichen mit dem einen Fähnchen –, der Ton kommt erst auf dem „und“.

${noten('zaehlen ohne-finger', `
titel: Achtelpause auf dem Schlag, Ton auf dem „und“
R: r8 g' r g' g'2 |
`)}

Synkopen spielt man nicht mit dem Kopf, sondern mit dem Körper. Wippe mit dem Fuß die Schläge und spiele „dagegen“. Wenn der Fuß aus dem Tritt kommt, war es zu schnell.

Mit dieser Lektion öffnet sich die letzte Stufe des Rhythmus-Trainers.`,
      ['u14-synkope'], { drills: ['rhythmus'], checklist: ['Mit dem Fuß die Schläge gewippt, während die Hände die Synkope spielen'], introduces: ['pause:achtel'] }),
    lesson('u14-sechsachtel', 'rhythmus', 'Der 6/8-Takt', ['Sechs Achtel als zwei Dreiergruppen zählen', 'Den wiegenden Charakter des 6/8-Takts spielen'], `
Im **6/8-Takt** hat ein Takt sechs Achtel. Sie werden aber nicht als drei Paare gefühlt, sondern als **zwei Dreiergruppen**: „**1** 2 3 **4** 5 6“. Der Puls, zu dem man wippt, ist die **punktierte Viertel** – zwei Schläge pro Takt, jeder in drei geteilt.

${noten('zaehlen ohne-finger', `
takt: 6/8
titel: Zwei Dreiergruppen pro Takt; die punktierte Viertel ist der Schlag
R: g'8 g' g' g' g' g' | g'4. g'4. | g'4 g'8 g'4 g'8 | g'2. |
`)}

Daher kommt das Wiegende: Wiegenlieder, Barkarolen (die Lieder der venezianischen Gondolieri) und viele irische Tänze stehen im 6/8-Takt.

Der Rhythmus **lang – kurz** (Viertel + Achtel) ist die typische Figur. Die punktierte Halbe füllt einen ganzen Takt.

Das Metronom klickt hier in Achteln. Stell es so langsam, dass du die Sechs bequem zählen kannst, und betone die Eins und die Vier.`,
      ['u14-sechsachtel-zaehlen', 'u14-barkarole'], { checklist: ['Laut „1 2 3 4 5 6“ gezählt und die Eins und die Vier betont'], introduces: ['takt:6/8'] }),
    lesson('u14-zeichen', 'theorie', 'Wegweiser: Wiederholung, Klammern, Fermate', ['Wiederholungszeichen und Klammern 1 und 2 lesen', 'Die Fermate und die wichtigsten Tempowörter kennen'], `
Nicht alles, was gespielt wird, steht zweimal da. Einige Zeichen sagen dir, wie du durch das Stück gehst.

${noten('', `
titel: Beim ersten Mal Klammer 1 und zurück zum Anfang; beim zweiten Mal Klammer 1 überspringen und Klammer 2 spielen
R: |: e'4-3 g' f' e' | d'4 f' e' d' | [1 c'4 e' g'2 :| [2 c'4 d' c'2-^ |
L: |: c1-5 | g1-1 | [1 c1 :| [2 c1-^ |
`)}

- **Wiederholungszeichen:** Ein Doppelstrich mit zwei Punkten. Was zwischen den beiden Zeichen steht, wird zweimal gespielt. Fehlt das öffnende Zeichen, geht es zurück zum Anfang.
- **Klammern 1 und 2:** verschiedene Schlüsse für die beiden Durchgänge.
- **Fermate:** Der Bogen mit Punkt über einer Note heißt *aushalten* – länger, als der Notenwert sagt. Wie lange, entscheidest du.

**Tempowörter** stehen am Anfang eines Stücks, meist auf Italienisch:

| Wort | Bedeutung |
|---|---|
| Largo, Adagio | sehr langsam, ruhig |
| Andante | gehend |
| Moderato | mäßig |
| Allegro | schnell, lebhaft |
| ritardando (rit.) | langsamer werden |
| a tempo | wieder im ursprünglichen Tempo |

Die App zeigt dir beim Üben immer, welcher Takt gerade dran ist; die Taktnummern zählen so, wie sie gedruckt sind. Im Spielmodus wartet das Metronom an einer Fermate: Halte den Ton etwa anderthalb- bis zweimal so lang, wie er geschrieben ist; mit deinem nächsten Ton läuft es weiter. In dieser Übung zählt die Fermate mit – ist sie zu kurz, gilt der Durchlauf noch nicht als sauber.`,
      ['u14-wiederholung'], { introduces: ['wiederholung', 'klammern', 'fermate'] }),
  ]),

  unit(15, 'Erste Originalstücke', 'Monat 10–11', 'Musik, die nicht für ein Lehrwerk geschrieben wurde: ein Menuett aus dem Notenbüchlein, der Anfang eines Bach-Präludiums, eine Etüde.', [
    lesson('u15-analyse', 'theorie', 'Ein Stück lesen, bevor du es spielst', ['Vor dem ersten Ton Tonart, Takt, Form und schwierige Stellen bestimmen', 'Ein Stück in sinnvolle Übe-Abschnitte teilen'], `
Je länger die Stücke werden, desto mehr lohnt sich eine Minute Vorbereitung **ohne Klavier**. Geh jedes neue Stück in dieser Reihenfolge durch:

1. **Vorzeichnung und Taktart:** Welche Tonart? Welche Tasten sind verändert? Was ist der Schlag?
2. **Form:** Was wiederholt sich? Wo beginnen und enden die Phrasen?
3. **Hände:** Wo liegt die Melodie? Was tut die andere Hand – halten, begleiten, mitsingen?
4. **Stolperstellen:** Wo wechselt die Lage? Wo stehen Vorzeichen? Wo ist der Rhythmus ungewohnt?
5. **Fingersatz:** An den Stolperstellen festlegen und eintragen. Nicht jedes Mal neu erfinden.

${noten('', `
takt: 3/4
tonart: G
titel: Menuett G-Dur, Takt 1–2: ein Kreuz (G-Dur), Dreiertakt, die Melodie fällt eine Quinte und läuft in Achteln zurück
R: d''4-5 g'8-1 a' h' c'' | d''4-5 g'-1 g' |
L: g2-5 a4-4 | h2.-3 |
`)}

Dann teile das Stück in **Abschnitte von zwei bis vier Takten**. Übe jeden mit der Schleife: jede Hand einzeln, dann zusammen, langsam. Verbinde zwei Abschnitte erst, wenn beide einzeln sitzen – und übe die **Nahtstelle** eigens.

Beginne nicht immer vorn. Wer jedes Mal bei Takt 1 anfängt, kann den Anfang am besten und den Schluss am schlechtesten.`,
      []),
    lesson('u15-etuede', 'technik', 'Eine Etüde', ['Eine kurze Etüde gleichmäßig und locker spielen', 'Verstehen, wozu Etüden da sind'], `
Eine **Etüde** ist ein Stück mit einer technischen Aufgabe. Hier: Terzen im Wechsel – die Finger 1–3, 2–4, 3–5 lösen sich ab, während die linke Hand ruhig die Akkorde hält.

${noten('', `
titel: Die Figur der Etüde: Terz hinauf, Sekunde zurück
R: c'8-1 e'-3 d'-2 f'-4 e'-3 g'-5 f'-4 d'-2 |
L: <c-5 g-1>1 |
`)}

Worauf es ankommt: Alle Achtel **gleich laut und gleich lang**. Der vierte und fünfte Finger sind schwächer und werden leicht übertönt – oder sie stolpern. Hör auf die Töne, die sie spielen.

Bleib mit den Fingern nah an den Tasten. Die Bewegung kommt aus den Fingern, das Handgelenk bleibt beweglich, der Arm trägt.

Etüden dieser Art findest du zu Hunderten in gemeinfreien Sammlungen, die genau auf dieses Niveau passen: **Czerny, op. 599** (die ersten Nummern), **Gurlitt, op. 117**, **Beyer, op. 101**. Sie sind frei im Netz erhältlich (IMSLP). Eigene Stücke kannst du unter „Stücke“ im Textformat anlegen.`,
      ['u15-etuede']),
    lesson('u15-original', 'lesen', 'Ein Menuett', ['Ein Menuett mit selbstständiger linker Hand erarbeiten', 'Abschnittsweise mit Schleife und Tempo-Leiter üben'], `
Das **Menuett in G-Dur** steht im „Notenbüchlein für Anna Magdalena Bach“ von 1725. Lange galt es als Werk von Johann Sebastian Bach; komponiert hat es der Dresdner Organist **Christian Petzold**. Es ist eines der meistgespielten Anfängerstücke überhaupt – und es ist echte Musik des Barock, kein Übungsstück.

Ein Menuett ist ein höfischer Tanz im Dreiertakt: gemessen, elegant, mit einem deutlichen Schwerpunkt auf der Eins.

**Was neu ist:**

- Die **linke Hand** hat eine eigene Stimme. Sie begleitet nicht mit Akkorden, sondern geht in ruhigen Schritten gegen die Melodie.
- Die rechte Hand springt mehrmals in eine neue Lage. Der Fingersatz ist notiert – halte dich daran.
- **G-Dur:** Jedes f ist ein fis, auch das hohe in Takt 3.

**Vorgehen:** Takte 1–4 und 5–8 getrennt. In jedem Abschnitt erst rechts, dann links, dann zusammen im Lernmodus. Die linke Hand in Takt 7 und 8 eigens üben:

${noten('', `
takt: 3/4
tonart: G
titel: Takt 7–8 links: der gebrochene G-Dur-Dreiklang abwärts, dann der Sprung zum tiefen d und die Achtelkette
L: d'4-1 h-3 g-5 | d'4-1 d8-5 c'-1 h-2 a-3 |
`)}

Im Barock wurden Töne ohne Bogen leicht abgesetzt gespielt. Probiere, die Viertel der linken Hand etwas kürzer zu nehmen als geschrieben – sofort klingt es nach Tanz.

Du spielst hier die ersten acht Takte. Das ganze Stück hat 32; die vollständigen Noten sind gemeinfrei zu finden.`,
      ['u15-menuett']),
    lesson('u15-praeludium', 'lesen', 'Bach: Präludium in C', ['Ein Akkordmuster in Sechzehnteln über beide Hände verteilen', 'Harmonien als Griffe statt als Einzeltöne lesen'], `
Das **Präludium in C-Dur** eröffnet Bachs „Wohltemperiertes Klavier“ (1722). Es hat keine Melodie im üblichen Sinn: Jeder Takt ist **ein Akkord**, in immer derselben Figur gebrochen. Die Schönheit liegt im Wechsel der Harmonien.

${noten('', `
titel: Die Figur eines halben Takts: zwei Töne links, dann rechts dreimal hinauf – und alles noch einmal
R: r8 g'16-1 c''-2 e''-4 g' c'' e'' r8 g'16 c'' e'' g' c'' e'' |
L: c'16-2 e'-1 r8 r4 c'16 e' r8 r4 |
P: ped:2 ped:2 |
`)}

**Lies Griffe, nicht Töne.** Bevor du einen Takt spielst, greife alle fünf Töne gleichzeitig als Akkord: links zwei, rechts drei. Wenn der Griff sitzt, ist das Brechen leicht.

Die vier Takte sind eine Kadenz, wie du sie kennst: **C – Dm – G7 – C**, mit jeweils anderen Tönen im Bass.

Im Original hält die linke Hand ihre beiden Töne aus. In dieser Fassung übernimmt das **Pedal** diese Aufgabe: Es wird in jedem halben Takt neu getreten. So kannst du die Hände ganz locker lassen.

Spiele gleichmäßig und ruhig, ohne Akzente. Das Tempo ist langsamer, als man denkt.

Du spielst die ersten vier Takte. Das ganze Präludium geht in derselben Figur 35 Takte lang weiter – ein lohnendes Ziel für das zweite Jahr.`,
      ['u15-praeludium']),
  ]),

  unit(16, 'Zielstück und Ausblick', 'Monat 11–12', 'Blattspiel als tägliche Gewohnheit, ein Zielstück, das du nach einem Jahr wirklich spielen kannst – und ein ehrlicher Blick auf das, was danach kommt.', [
    lesson('u16-blattspiel', 'lesen', 'Blattspiel: die Strategie', ['Ein unbekanntes Stück vorbereiten und im Tempo durchspielen, ohne anzuhalten', 'Den Unterschied zwischen Üben und Blattspiel kennen'], `
**Blattspiel** heißt: unbekannte Noten im Tempo spielen, **ohne anzuhalten**. Es ist eine eigene Fähigkeit – und sie wächst nur durch Menge. Seit Einheit 2 liefert dir der Blattspiel-Trainer dafür jeden Tag neues Material; die Lesestücke waren die längere Form davon.

Beim Üben hältst du an und verbesserst. Beim Blattspiel gilt das Gegenteil:

**Vorher (30 Sekunden, ohne zu spielen):**

1. Taktart und Vorzeichnung.
2. Erste Note und Lage jeder Hand.
3. Höchste und tiefste Note – bleibt die Hand liegen?
4. Den schwierigsten Rhythmus einmal klopfen.

**Dabei:**

- **Nicht anhalten.** Ein falscher Ton ist besser als ein verlorener Puls.
- Der Blick bleibt auf den Noten und läuft **einen Schlag voraus**.
- Lieber langsam und durchgehend als schnell und stockend.

${noten('', `
titel: Vorher ansehen: 4/4, keine Vorzeichen, beide Hände in der C-Lage, Start auf e¹ und c – und in Takt 2 bewegt sich die linke Hand
R: e'4-3 g' f' d' | e'2 c'2 |
L: c1-5 | c2 e2 |
`)}

Das Material muss deutlich leichter sein als dein Repertoire. Wer gerade das Menuett übt, liest Stücke vom Niveau der Einheiten 4 bis 6 vom Blatt.

Die Probe in dieser Lektion ist ein solches Stück: einmal vorbereiten, einmal durchspielen. Danach ist es nicht mehr „vom Blatt“ – nimm dir für das nächste Mal den Trainer.`,
      ['u16-blattspiel-1'], { drills: ['blattspiel'] }),
    lesson('u16-zielstueck', 'lesen', 'Dein Zielstück: Greensleeves', ['Ein vollständiges Stück von 32 Takten erarbeiten', 'Lagenwechsel, Vorzeichen, punktierte Rhythmen, Begleitmuster und Pedal zusammenführen'], `
**„Greensleeves“** ist eine englische Melodie aus dem 16. Jahrhundert – eines der ältesten Lieder, die bis heute jeder kennt. Diese Fassung ist dein Zielstück für das Ende des ersten Jahres: Sie braucht alles, was du gelernt hast, und nichts darüber hinaus.

${noten('', `
takt: 3/4
auftakt: 1
titel: Der Anfang: Auftakt, a-Moll, die linke Hand bricht den Akkord in Grundton – Quinte – Oktave
R: a'4-1 | c''2-2 d''4-3 | e''4.-4 fis''8-5 e''4-4 | d''2-3 h'4-2 |
L: r4 | a,4-5 e-2 a-1 | a,4 e a | g,4-5 d-2 g-1 |
A: _:4 | Am:2. | Am:2. | G:2. |
`)}

**Was darin steckt:**

- **3/4-Takt mit Auftakt** und die punktierte Viertel als wiegender Rhythmus.
- **a-Moll** mit zwei Vorzeichen, die kommen und gehen: **fis** (die alte, dorische Färbung) und **gis** (der Leitton, den du von E7 kennst).
- Die linke Hand spielt vier Griffe – **Am, G, E, C** – als gebrochenen Akkord. Die Form der Hand bleibt gleich, nur ihr Ort wechselt.
- **Pedal:** ein Wechsel pro Takt.

**Die Form** ist A A′ B B′: zwei Strophenzeilen, zwei Refrainzeilen, je acht Takte. Die Zeilen 1 und 2 unterscheiden sich nur im Schluss, die Zeilen 3 und 4 ebenso. Du lernst also zwei Zeilen und zwei Schlüsse.

**Plan für mehrere Wochen:**

1. Linke Hand allein, alle vier Griffe im Kreis: Am – G – Am – E.
2. Zeile 1 rechts, dann zusammen. Erst danach Zeile 2 – nur der Schluss ist neu.
3. Refrain ebenso. Der Sprung zum hohen g² braucht eine eigene Schleife.
4. Zuletzt das Pedal.

Nimm dir Zeit. Ein Stück dieser Länge wächst über Wochen, nicht über Tage – und das ist richtig so.`,
      ['u16-greensleeves']),
    lesson('u16-ausblick', 'theorie', 'Ausblick: das zweite Jahr und ein Langzeitziel', ['Den eigenen Stand einordnen', 'Ein Wunschstück als langfristiges Ziel wählen', 'Den 3/8-Takt und kurze Pausen lesen'], `
Nach diesen sechzehn Einheiten liest du beide Schlüssel, spielst in mehreren Tonarten, begleitest Lieder nach Symbolen und hast erste Originalmusik gespielt. Das ist ungefähr der Stoff, den die gängigen Lehrwerke für Erwachsene in ihrem ersten Band behandeln.

**Was im zweiten Jahr kommt:** mehr Originalliteratur (Türk, Gurlitt, Schumanns „Album für die Jugend“), Tonleitern beidhändig, weitere Tonarten, schnellere Lagenwechsel, feinere Pedalarbeit.

**Ein Langzeitziel:** Der Anfang von **„Für Elise“** steht hier als Herausforderung. Ehrlich gesagt: Er liegt **deutlich über dem Niveau des ersten Jahres** – Sechzehntel im schnellen Dreiertakt, weite Griffe in der linken Hand, Pedal. Du kannst ihn trotzdem jetzt schon als Herausforderung markieren; dann bekommt er einen kleinen festen Platz im Tagesplan, und du wächst über Monate hinein.

${noten('', `
takt: 3/8
auftakt: 0.5
titel: Für Elise: 3/8-Takt, Auftakt aus zwei Sechzehnteln – und ein Dis, kein Es
R: e''16-5 dis''-4 | e''-5 dis''-4 e''-5 h'-2 d''-4 c''-3 | a'8-1 r16 c'-1 e'-2 a'-3 |
L: r8 | r4. | a,16-5 e-2 a-1 r r8 |
`)}

Zum Lesen: Im **3/8-Takt** hat jeder Takt drei Achtel; man fühlt ihn als *einen* schwingenden Schlag. Die **Sechzehntelpause** hat zwei Fähnchen. Folgt ihr eine Achtelpause, schreibt man beide oft als eine Pause mit Punkt.

**Und zuletzt:** Spiele regelmäßig von gedruckten Noten, ganz ohne Bildschirm. Spiele jemandem etwas vor. Nimm dich auf und höre dir zu. Das sind die ehrlichsten Tests, ob du Klavier spielen lernst – oder nur diese App bedienen.`,
      ['u16-elise'], { introduces: ['takt:3/8', 'pause:sechzehntel', 'pause:punktierte-achtel'] }),
  ]),
];
