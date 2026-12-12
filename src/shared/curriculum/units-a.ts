// Units 1–4 (weeks 1–8): keyboard and pulse, reading in the C position with each hand, both hands together.

import { lesson, noten, tastatur, unit } from './build.js';
import type { Unit } from './types.js';

export const UNITS_A: Unit[] = [
  unit(1, 'Tastatur & Puls', 'Woche 1', 'Ankommen: locker sitzen, sich auf der Tastatur zurechtfinden, ein erstes Stück spielen und einen gleichmäßigen Puls halten.', [
    lesson('u1-haltung', 'technik', 'Sitzen und die lockere Hand', ['Sitzhöhe und Abstand einstellen', 'Handform finden, ohne zu verspannen', 'Die ersten fünf Töne spielen'], `
Bevor ein Ton klingt, lohnt sich eine Minute für die Haltung – sie entscheidet, ob Üben nach zwanzig Minuten noch angenehm ist.

- **Sitzhöhe:** Die Unterarme liegen ungefähr waagerecht, die Ellbogen leicht vor dem Körper. Sitze auf der vorderen Hälfte des Hockers.
- **Abstand:** So weit weg, dass die Ellbogen frei am Körper vorbei können.
- **Hand:** Lass den Arm hängen und schüttle ihn aus. Die Form, die die Hand dabei annimmt – leicht gerundet –, ist die Spielhaltung. Die Finger stehen auf den Kuppen, der Daumen liegt auf seiner Seitenkante.
- **Fingernummern:** Daumen = 1, Zeigefinger = 2 … kleiner Finger = 5, in beiden Händen gleich.

**Dein erster Griff:** Lege die rechte Hand so auf die weißen Tasten, dass der Daumen auf dem C in der Mitte der Tastatur liegt. Die anderen Finger liegen auf den vier Tasten rechts daneben.

${tastatur(`
von: c
bis: c''
rechts: c'=1 d'=2 e'=3 f'=4 g'=5
text: Fünf Finger auf fünf Tasten. Der Daumen liegt auf dem mittleren C – der weißen Taste direkt links von den zwei schwarzen Tasten in der Mitte.
`)}

**Was du beim Üben siehst:** Über der Tastatur stehen Noten. **Lesen musst du sie in dieser Woche noch nicht** – das beginnt in Einheit 2. Bis dahin leuchtet immer die Taste, die als Nächste dran ist, und die kleine Zahl an der Note sagt dir den Finger. Im **Lernmodus** wartet die App, bis du die richtige Taste gefunden hast. Es gibt keinen Zeitdruck.

Die App hört nur, *welche* Tasten du *wann* drückst. Ob Schultern, Handgelenk oder Daumen verspannt sind, sieht sie nicht. Dafür ist die Checkliste da – und irgendwann lohnt sich der Blick einer Lehrerin oder eines Lehrers auf deine Hände.`,
      ['u1-finger-rechts'],
      {
        checklist: ['Unterarme etwa waagerecht, Schultern hängen locker', 'Handgelenk weder durchgedrückt noch abgeknickt', 'Finger gerundet, Daumen auf der Seitenkante', 'Nach der Übung: Hände ausschütteln, nichts tut weh'],
        preview: ['system:violin', 'takt:4/4', 'note:viertel', 'note:ganze', 'hl:violin:unten:1'],
      }),
    lesson('u1-schwarze-tasten', 'theorie', 'Schwarze Tasten: dein erstes Stück', ['Zweier- und Dreiergruppen der schwarzen Tasten sehen und greifen', 'Ein kleines Stück mit beiden Händen spielen', 'Eine Minute frei spielen'], `
Die schwarzen Tasten sind dein Wegweiser. Sie kommen immer in Gruppen: **zwei** nebeneinander, dann **drei** nebeneinander, dann wieder zwei … über die ganze Tastatur. Wir nennen sie **Zwillinge** (2) und **Drillinge** (3).

${tastatur(`
von: c
bis: h'
tasten: fis gis ais fis' gis' ais'
tasten2: cis dis cis' dis'
text: Zwillinge (2 schwarze Tasten) und Drillinge (3 schwarze Tasten) wechseln sich ab.
`)}

**So legst du die Hände für dein erstes Stück:**

1. Suche das **mittlere C** (die weiße Taste direkt links von den Zwillingen in der Mitte).
2. **Rechte Hand:** Rechts vom mittleren C kommen erst Zwillinge, dann **Drillinge**. Lege Finger 2, 3 und 4 auf diese Drillinge.
3. **Linke Hand:** Links vom mittleren C kommen erst Drillinge – die lässt du frei. Dahinter liegen **Zwillinge**. Lege Finger 3 und 2 darauf.

${tastatur(`
von: c
bis: h'
links: cis=3 dis=2
rechts: fis'=2 gis'=3 ais'=4
text: Links: zwei Finger auf den Zwillingen. Rechts: drei Finger auf den Drillingen. Die Gruppen dazwischen bleiben frei.
`)}

**Die Merkhilfe beim Spielen:** Die Hände wechseln sich ab wie Frage und Antwort.

- Steht die Note im **oberen** Notensystem, spielt die **rechte** Hand – auf den **Drillingen**.
- Steht sie im **unteren** System, spielt die **linke** Hand – auf den **Zwillingen**.

Welche Taste genau, zeigt dir die leuchtende Taste. Die Noten musst du in dieser Woche noch nicht lesen.

**Was bedeutet das ♯ vor den Noten?** In diesem Stück steht vor jeder Note ein **♯ (Kreuz)**. Es heißt: Nimm die Taste **rechts daneben** – hier immer eine schwarze. Das Gegenstück, das **♭ (Be)**, heißt: die Taste **links daneben**. Es kommt erst in Einheit 5.

${tastatur(`
von: c'
bis: h'
tasten: f'=F a'=A
tasten2: fis'=Fis gis'=As
text: ♯ = eine Taste nach rechts (F → Fis). ♭ = eine Taste nach links (A → As).
`)}

**Pausen:** Der schwarze Balken, der in einem Takt hängt, ist eine **Pause**. Diese Hand wartet, die andere ist dran.

**Danach: eine Minute frei spielen.** Auf den schwarzen Tasten kann nichts falsch klingen. Spiele nur auf schwarzen Tasten, langsam oder schnell, laut oder leise. Dafür gibt es keine Wertung – hör einfach zu, was deine Hände tun.

Die App zählt einen Takt vor, sobald du in den **Spielmodus** wechselst. Für heute reicht der Lernmodus.`,
      ['u1-schwarze-tasten'],
      {
        checklist: ['Eine Minute frei auf den schwarzen Tasten gespielt', 'Einmal ganz leise, einmal kräftig gespielt'],
        preview: ['system:violin', 'system:bass', 'klaviersystem', 'takt:4/4', 'note:viertel', 'note:halbe', 'note:ganze', 'pause:ganze', 'kreuz'],
      }),
    lesson('u1-tastatur', 'theorie', 'Die weißen Tasten und ihre Namen', ['Jedes C finden', 'Die sieben Namen der weißen Tasten kennen', 'Wissen, wo das mittlere C liegt'], `
Mit den schwarzen Gruppen findest du jede weiße Taste:

- Das **C** liegt immer direkt links vor einer Zweiergruppe.
- Von dort heißen die weißen Tasten nach rechts **C D E F G A H** – dann kommt das nächste C.
- Das **F** liegt links vor einer Dreiergruppe.

${tastatur(`
von: c
bis: c''
tasten: c c' c''
tasten2: f f'
namen: alle
text: Jedes C liegt vor den Zwillingen, jedes F vor den Drillingen. Nach H beginnt die Reihe von vorn.
`)}

Das C in der Mitte der Tastatur – auf den meisten Digitalpianos ungefähr unter dem Markenschriftzug, auf einem kleineren Keyboard such dir das C, das der Mitte am nächsten liegt – heißt **mittleres C** oder **c¹**. Wenn du unsicher bist: Drück die Taste, die App zeigt dir in den Einstellungen und auf der Bildschirmtastatur, welcher Ton angekommen ist. Es ist der wichtigste Ankerpunkt für alles Weitere.

**Deutsch und Englisch:** Was im Deutschen **H** heißt, heißt international **B**. Das deutsche **B** ist die schwarze Taste links vom H. Die App schreibt deutsche Namen; in den Einstellungen lässt sich das umstellen.

**Zu den Übungen:** Sprich die Namen laut mit. In „C D E – F G A H“ steht nach drei Tönen eine **Viertelpause** (das Zeichen, das wie ein kleiner Blitz aussieht): einen Schlag lang nichts spielen. Nutze sie, um **die Hand umzusetzen** – der Daumen rückt vom C aufs F.

${tastatur(`
von: c'
bis: c''
rechts: c'=1 d'=2 e'=3 f'=1 g'=2 a'=3 h'=4 c''=5
namen: markiert
text: Erst Finger 1–2–3 auf C D E. In der Pause rückt der Daumen aufs F, dann 1–2–3–4–5 auf F G A H C.
`)}

**„Alle C finden“ – so geht's:**

- Jedes C spielst du mit dem **Mittelfinger (3)** – das ist die kleine 3 über bzw. unter der Note. Die Hand bleibt hier nicht liegen, sie **springt** von C zu C, und mit dem Mittelfinger triffst du am sichersten.
- Such beim Springen nicht das C, sondern die **Zwillinge**: Blick auf die nächste Zweiergruppe, Mittelfinger links daneben.
- Spring rechtzeitig: Halte die Halbe fast bis zum Ende und lös die Hand erst kurz vor dem nächsten Ton – dann bist du pünktlich da.
- **c** und **C** sind beide ein C, eine Oktave auseinander (sieben weiße Tasten weiter). Kleiner Buchstabe = höher.
- Links am Ende: erst eine **Halbe** (hohl, mit Hals – 2 Schläge), zuletzt eine **Ganze** (hohl, ohne Hals – 4 Schläge). Dieselbe Taste, nur länger halten. Lesen musst du das noch nicht – genauer kommt es gleich in „Puls, Viertel, Halbe, Ganze“.
- Erst im Lernmodus ohne Zeitdruck, bis jeder Sprung ohne Fehlgriff sitzt – dann mit Metronom.

Es geht nicht um Tempo, sondern darum, dass ein Blick auf die schwarzen Tasten reicht, um jede weiße zu benennen.`,
      ['u1-c-finden', 'u1-weisse-tasten'],
      { preview: ['system:violin', 'system:bass', 'klaviersystem', 'takt:4/4', 'note:viertel', 'note:halbe', 'note:ganze', 'pause:ganze', 'pause:halbe', 'pause:viertel', 'hl:violin:unten:1', 'hl:bass:unten:2'] }),
    lesson('u1-puls', 'rhythmus', 'Puls, Viertel, Halbe, Ganze', ['Einen gleichmäßigen Puls zum Metronom spielen', 'Viertel (1 Schlag), Halbe (2) und Ganze (4) unterscheiden', 'Wissen, wie Spielmodus und Tempo-Leiter funktionieren'], `
Musik läuft auf einem gleichmäßigen **Puls** – dem, wozu man mit dem Fuß wippt. Jetzt lernst du die ersten Zeichen der Notenschrift wirklich lesen: Sie sagen, wie viele Pulsschläge ein Ton dauert.

${noten('zaehlen ohne-finger', `
titel: Vier Viertel, zwei Halbe, eine Ganze – jeder Takt dauert vier Schläge
R: g'4 g' g' g' | g'2 g' | g'1 |
T: Viertel:1 | Halbe:1 | Ganze:1 |
`)}

| Name | Dauer | so sieht sie aus |
|---|---|---|
| Viertel | 1 Schlag | ausgefüllter Kopf mit Hals |
| Halbe | 2 Schläge | hohler Kopf mit Hals |
| Ganze | 4 Schläge | hohler Kopf ohne Hals |

**Takt und Taktstrich:** Die senkrechten Striche teilen die Musik in gleich lange Abschnitte, die **Takte**. Die zwei Zahlen am Anfang sind die **Taktart**. **4/4** heißt: In jeden Takt passen vier Viertel. Zähle laut „**1** – 2 – 3 – 4“. Die Eins ist leicht betont; das Metronom spielt sie mit einem höheren Klick. Eine Halbe hältst du über zwei Zahlen, eine Ganze über alle vier.

**Erst klatschen, dann spielen:** Klatsche den Rhythmus einer Übung einmal und zähle dabei laut. Das klingt nach Grundschule, ist aber der schnellste Weg – die Hände müssen dann nur noch die Taste finden.

**Lernmodus und Spielmodus:** Im Lernmodus wartet die App auf dich. Im Spielmodus läuft das Metronom, ein Takt wird vorgezählt, und die App misst, ob du mit dem Schlag triffst. Auch das **Loslassen** gehört dazu: Eine Halbe, die nur einen Schlag klingt, ist keine Halbe.

**Die Tempo-Leiter:** Jede Übung hat ein Zieltempo. Du beginnst langsam, bei 60 % davon. Nach **drei sauberen Durchläufen** hintereinander geht es eine Stufe schneller: 70, 80, 90, 100 %. „Sauber“ heißt: keine falschen oder fehlenden Töne, fast alles im Takt. Langsam und fehlerarm üben bringt dich schneller ans Ziel, als dich im vollen Tempo durchzukämpfen.

Zu früh ist bei Anfängern häufiger als zu spät. Wenn die Auswertung „eilt“ meldet: bewusst auf den Klick warten.

Die linke Hand übt den Puls auf dem nächsten C links vom mittleren C (sieben weiße Tasten tiefer), mit Finger 2. Ihr Notenbild hat einen eigenen Schlüssel am Zeilenanfang. Die Schlüssel und die Höhe der Noten musst du noch nicht lesen – das beginnt in Einheit 2 für die rechte und in Einheit 3 für die linke Hand. Bis dahin zeigt dir die markierte Taste den Ton.`,
      ['u1-puls-viertel', 'u1-puls-links'],
      {
        drills: ['rhythmus'],
        checklist: ['Den Rhythmus zuerst geklatscht und laut gezählt', 'Beim Spielen laut „1 – 2 – 3 – 4“ mitgezählt'],
        introduces: ['takt:4/4', 'note:viertel', 'note:halbe', 'note:ganze'],
        preview: ['system:violin', 'system:bass', 'hl:violin:unten:1'],
      }),
  ]),

  unit(2, 'C-Lage rechts', 'Woche 2–3', 'Die ersten fünf Noten im Violinschlüssel lesen – über Leitnoten und Abstände, nicht über Merksprüche – und die ersten Lieder nach Noten spielen.', [
    lesson('u2-violinschluessel', 'lesen', 'Violinschlüssel und Leitnoten', ['c¹ und g¹ im Notensystem sofort erkennen', 'Verstehen, wie Linien und Zwischenräume auf Tasten abgebildet werden'], `
Ab jetzt liest du. Vorher legst du die rechte Hand an ihren festen Platz: in die **C-Lage**.

**Was ist eine Lage?** Fünf Finger liegen auf fünf weißen Tasten nebeneinander, eine Taste pro Finger. Die Hand bleibt dort liegen, nur die Finger bewegen sich. Die Lage heißt nach ihrer untersten Taste – hier **C**.

**So findest du die C-Lage, ohne zu suchen:**

1. Schau auf die **Zwillinge** (die zwei schwarzen Tasten) in der Mitte der Tastatur.
2. Die weiße Taste **direkt links** davon ist das **mittlere C**, geschrieben **c¹**.
3. Lege den **rechten Daumen (1)** auf c¹. Die Finger 2, 3, 4 und 5 liegen auf den nächsten vier weißen Tasten.

${tastatur(`
von: c
bis: c''
rechts: c'=1 d'=2 e'=3 f'=4 g'=5
namen: oktave
text: Die rechte Hand in der C-Lage: Daumen auf c¹, kleiner Finger auf g¹.
`)}

**Liegt der Daumen immer auf C?** Nein. Die rechte Hand legt ihren Daumen auf die Taste, nach der die Lage heißt. In Einheit 4 und 5 lernst du zum Beispiel die **G-Lage** – dann liegt der Daumen auf G. Bei der **linken Hand** ist es gespiegelt: In ihrer C-Lage liegt der **kleine Finger (5)** auf dem C, und zwar auf dem nächsten C weiter links. Die linke Hand ist in Einheit 3 dran. So sieht es später mit beiden Händen aus:

${tastatur(`
von: c
bis: c''
links: c=5 d=4 e=3 f=2 g=1
rechts: c'=1 d'=2 e'=3 f'=4 g'=5
text: Beide Hände in der C-Lage. Links liegt der kleine Finger auf c, rechts der Daumen auf c¹. Dazwischen bleiben zwei Tasten frei.
`)}

**Jetzt das Lesen.** Noten stehen auf **fünf Linien** und in den vier **Zwischenräumen** dazwischen. Je höher eine Note steht, desto weiter rechts liegt ihre Taste. Von einer Linie zum nächsten Zwischenraum ist es genau **eine weiße Taste**.

Der **Violinschlüssel** steht am Anfang jeder Zeile für die rechte Hand. Er kringelt sich um die zweite Linie von unten. Dort liegt das **g¹**. Deshalb heißt er auch G-Schlüssel.

Statt alle Noten einzeln auswendig zu lernen, merkst du dir zwei **Leitnoten**:

${noten('namen=oktave ohne-takt ohne-finger', `
titel: Die Leitnoten: c¹ auf der kurzen Hilfslinie unter dem System, g¹ auf der zweiten Linie
R: c'1 | g'1 |
`)}

- **c¹** – das mittlere C, unter deinem Daumen. Es liegt unter den fünf Linien und bekommt deshalb einen eigenen kurzen Strich, eine **Hilfslinie**.
- **g¹** – unter deinem kleinen Finger, auf der zweiten Linie, dort, wo der Schlüssel sich einrollt.

Alle anderen Noten liest du als *Abstand* zu einer Leitnote. Das ist am Anfang etwas langsamer als ein Merkspruch. Aber so lernt die Hand, direkt zu reagieren, ohne dass du erst den Namen denkst.

**Neu ab dieser Einheit:** Die Tasten leuchten nicht mehr sofort. Die Markierung erscheint erst, wenn du zögerst oder danebengreifst – als Hilfe, nicht als Vorgabe. Den ersten Stern gibt es, wenn du sie nur selten brauchst.`,
      ['u2-leitnoten'], { drills: ['noten'], introduces: ['system:violin', 'hl:violin:unten:1'] }),
    lesson('u2-schritte', 'lesen', 'Schritte: die Sekunde', ['Linie → Zwischenraum als Schritt zur Nachbartaste lesen', 'Richtung erkennen: aufwärts, abwärts, gleich', 'Töne aneinander binden (legato)'], `
Geht eine Note von einer Linie in den nächsten Zwischenraum (oder umgekehrt), ist das ein **Schritt**. Den Abstand zwischen zwei Tönen nennt man **Intervall**; dieser kleinste heißt **Sekunde**. Auf der Tastatur: die Nachbartaste, mit dem Nachbarfinger.

${noten('namen ohne-takt', `
titel: Schritte von c¹ bis g¹: abwechselnd Linie und Zwischenraum
R: c'4-1 d'-2 e'-3 f'-4 | g'1-5 |
`)}

Lies in drei Fragen:

1. Wo fange ich an? (Leitnote)
2. Geht es rauf, runter oder bleibt es gleich?
3. Schritt oder Sprung?

Schau beim Spielen auf die Noten, nicht auf die Hände. Die Hand liegt in der C-Lage und kennt ihre fünf Tasten. Wenn du dich vergreifst, ist das eine Information – langsamer werden, nicht hinschauen.

**Legato – gebunden spielen:** Ein Finger hebt sich genau in dem Moment, in dem der nächste Ton erklingt. Kein Loch dazwischen, kein Überlappen – so, als würden die Finger von Taste zu Taste gehen statt zu hüpfen. Das ist die Grundbewegung am Klavier. In „Fünftonraum legato“ achtet die App darauf: Töne, die du zu früh loslässt, zählen dort als nicht sauber.`,
      ['u2-schritte', 'u2-treppauf', 'u2-fuenfton'], { drills: ['blattspiel'] }),
    lesson('u2-erstes-lied', 'lesen', 'Dein erstes Lied nach Noten', ['Eine bekannte Melodie in der C-Lage nach Noten spielen', 'Ein unbekanntes Stück lesen, ohne es vorher zu hören', 'Den ersten Stern verdienen'], `
Du kennst die Leitnoten und du kannst Schritte lesen – das reicht für ein ganzes Lied. **„Kleines Lamm“** beginnt auf dem e¹ (Finger 3) und bewegt sich fast nur in Schritten.

${noten('', `
titel: Der Anfang: vom e¹ zwei Schritte abwärts und wieder hinauf
R: e'4-3 d' c' d' | e' e' e'2 |
`)}

An einer Stelle macht die Melodie einen kleinen **Sprung**: vom e¹ zum g¹ wird eine Taste ausgelassen, Finger 3 → Finger 5. Im Notenbild siehst du es daran, dass beide Noten auf Linien stehen. Solche Sprünge sind das Thema der nächsten Lektion.

**So gehst du jedes Stück an:**

1. **Lernmodus:** Finde die Töne ohne Zeitdruck. Lies Leitnote, Richtung, Abstand.
2. **Spielmodus bei 60 %:** mit Metronom. Drei saubere Durchläufe öffnen die nächste Stufe.
3. Hör auf, bevor du müde wirst. Morgen geht es leichter – das Gehirn sortiert im Schlaf.

**Sterne** gibt es für musikalische Meilensteine: ★ = Töne gelernt, ★★ = sauber bei 80 % Tempo, ★★★ = sauber im Zieltempo, und zwar an zwei verschiedenen Tagen.

**Zwei Sorten Stücke:** Lieder wie dieses begleiten dich länger und gehen die ganze Tempo-Leiter hoch. Dazu kommen ab jetzt **Lesestücke** – kurze Melodien, die du nicht kennst. Dein Ohr kann dir dort nicht vorsagen, du musst wirklich lesen. Ein Lesestück ist geschafft, sobald ein Durchlauf mit Metronom bei 60 % sauber gelingt. Dann legst du es weg.

**Kannst du ein Stück schon auswendig?** Schön – dann üben die Finger, aber nicht mehr die Augen. Fürs Lesen nimm dann ein Lesestück, den Blattspiel- oder den Notenlese-Trainer.`,
      ['u2-lamm', 'u2-lese-1']),
    lesson('u2-terzen', 'lesen', 'Sprünge: die Terz', ['Linie → Linie und Zwischenraum → Zwischenraum als Terz lesen', 'Terzen mit Finger 1–3, 2–4, 3–5 greifen'], `
Von Linie zu nächster Linie oder von Zwischenraum zu nächstem Zwischenraum wird eine Taste übersprungen: Das ist eine **Terz**. In der Hand: ein Finger bleibt aus.

${noten('ohne-takt', `
titel: Links Schritte (Sekunden), rechts Sprünge (Terzen)
R: c'2-1 d'-2 | e'-3 f'-4 | c'-1 e'-3 | e'-3 g'-5 |
T: Sekunde:1 | Sekunde:1 | Terz:1 | Terz:1 |
`)}

- **Sekunde:** Linie ↔ Zwischenraum, Nachbarfinger.
- **Terz:** Linie ↔ Linie oder Zwischenraum ↔ Zwischenraum, ein Finger Abstand.

Dieses Bild – „sieht gleich aus = Terz“ – ist eines der nützlichsten Muster beim Lesen. Später erkennst du so ganze Akkorde auf einen Blick: drei Noten übereinander, alle auf Linien.

Der Intervall-Trainer fragt genau das ab.`,
      ['u2-terzen'], { drills: ['intervalle'] }),
    lesson('u2-stuecke', 'lesen', 'Beethoven in fünf Tönen', ['„Freude, schöner Götterfunken“ nach Noten spielen', 'Schritte und Terzen in einem unbekannten Stück mischen'], `
Das Thema aus Beethovens neunter Sinfonie kommt mit den fünf Tönen der C-Lage aus – eine der berühmtesten Melodien überhaupt, und du kannst sie jetzt lesen.

${noten('', `
titel: Der Anfang: zweimal e¹, dann in Schritten hinauf zum g¹ und wieder hinab
R: e'4-3 e' f' g' | g' f' e' d' |
`)}

Die Melodie besteht fast nur aus Schritten und Tonwiederholungen. Achte auf die Stellen, an denen ein Ton **zweimal** kommt: Dort bleibt der Finger auf der Taste und schlägt sie neu an.

Du spielst hier den ersten Teil in einer vereinfachten Fassung mit gleichmäßigen Vierteln. Den typischen „Schlenker“ am Ende der Zeile lernst du in Einheit 7 – dafür fehlt noch ein Notenwert.

Das **Lesestück „Hüpfer“** mischt Schritte und Terzen. Schau dir vor dem ersten Ton jeden Takt kurz an: Wo sind die Sprünge?`,
      ['u2-freude', 'u2-lese-2'], { drills: ['gehoer'] }),
    lesson('u2-dynamik', 'technik', 'Laut und leise', ['p (piano) und f (forte) lesen', 'Lautstärke über die Geschwindigkeit der Taste steuern'], `
**Dynamik** ist die Lautstärke. Zwei Zeichen stehen dafür unter den Noten:

${noten('', `
titel: f = forte, laut · p = piano, leise. Ein Zeichen gilt, bis das nächste kommt.
R: c'4-1 d' e' f' | g'2 e'2 | c'4 d' e' f' | g'2 e'2 |
D: f:1 | _:1 | p:1 | _:1 |
`)}

Am Klavier bestimmt die **Geschwindigkeit**, mit der die Taste nach unten geht, wie laut der Ton wird – nicht der Druck danach. Laut: mehr Armgewicht, schnellere Taste. Leise: nah an der Taste bleiben, langsam und kontrolliert.

Die meisten Digitalpianos und viele Keyboards messen die Anschlagstärke fein abgestuft, und die App wertet sie aus: Nach dem Durchlauf siehst du, ob die leisen Stellen wirklich leiser waren als die lauten – und wie gleichmäßig du innerhalb einer Lautstärke gespielt hast. Hat dein Instrument keine anschlagdynamischen Tasten, steht dort „nicht messbar“; der Durchlauf zählt trotzdem, und laut und leise gestaltest du dann, so gut es dein Instrument zulässt (schau in seiner Anleitung nach „Anschlagdynamik“ oder „Touch“).

Leise und trotzdem gleichmäßig zu spielen ist schwerer als laut. Wenn im Piano einzelne Töne wegbleiben: etwas mehr Gewicht, aber die Finger nah an den Tasten lassen.

Probiere es danach an „Kleines Lamm“: die erste Zeile forte, die zweite als Echo piano.`,
      ['u2-echo'], { checklist: ['Im Forte bleibt die Schulter unten', 'Im Piano bleiben die Finger an den Tasten'], introduces: ['dynamik:p', 'dynamik:f'] }),
  ]),

  unit(3, 'C-Lage links', 'Woche 4–5', 'Bassschlüssel lesen, der linken Hand eigene Melodien geben und beide Hände abwechselnd einsetzen.', [
    lesson('u3-bassschluessel', 'lesen', 'Bassschlüssel und Leitnoten', ['c, f und c¹ im Bassschlüssel erkennen', 'Das Klaviersystem aus zwei Systemen verstehen', 'Ganze und Halbe Pause unterscheiden'], `
Die linke Hand liest im **Bassschlüssel**. Seine zwei Punkte umschließen die vierte Linie von unten: Dort liegt das **f** (das F unter dem mittleren C). Darum heißt er F-Schlüssel.

${noten('namen=oktave ohne-takt ohne-finger', `
titel: Drei Leitnoten für die linke Hand
L: c1 | f1 | c'1 |
`)}

- **c** (kleines c) – im zweiten Zwischenraum von unten, eine Oktave unter dem mittleren C,
- **f** – auf der vierten Linie, zwischen den beiden Punkten,
- **c¹** – das mittlere C, auf einer Hilfslinie *über* dem Basssystem.

Violin- und Basssystem zusammen bilden das **Klaviersystem**, verbunden durch eine geschweifte Klammer. Oben liest die rechte Hand, unten die linke. Das mittlere C liegt genau dazwischen: Hilfslinie unter dem oberen System = Hilfslinie über dem unteren System = dieselbe Taste.

${noten('namen=oktave ohne-finger', `
titel: Dieselbe Taste, zweimal geschrieben – und das kleine c eine Oktave tiefer
R: r2 c'2 | r1 |
L: r1 | c'2 c2 |
`)}

**Pausen:** Hat eine Hand nichts zu tun, steht dort eine Pause. Die **Ganze Pause** hängt unter der vierten Linie und füllt einen ganzen Takt. Die **Halbe Pause** liegt auf der dritten Linie und dauert zwei Schläge. Merkhilfe: Die Ganze ist schwerer und hängt herunter.

Achtung, Falle: Dieselbe Position bedeutet in beiden Schlüsseln verschiedene Töne. Die zweite Linie ist oben ein g¹, unten ein H. Lies deshalb immer von den Leitnoten des jeweiligen Schlüssels aus.`,
      ['u3-leitnoten-bass', 'u3-zwei-c'], { drills: ['noten'], introduces: ['system:bass', 'klaviersystem', 'hl:bass:oben:1', 'pause:ganze', 'pause:halbe'] }),
    lesson('u3-c-lage-links', 'lesen', 'C-Lage links', ['Fünf Töne c–g mit der linken Hand lesen und spielen', 'Den gespiegelten Fingersatz verinnerlichen'], `
In der C-Lage links liegt der **kleine Finger (5) auf dem kleinen c**, der Daumen (1) auf dem g. Die Finger sind gespiegelt: Aufwärts spielt die linke Hand 5–4–3–2–1.

**So findest du das kleine c:** Geh vom mittleren C aus nach links bis zum nächsten C – sieben weiße Tasten tiefer. Auch dieses C liegt direkt links von Zwillingen.

${noten('namen', `
titel: Die C-Lage der linken Hand: Schritte vom c zum g
L: c4-5 d-4 e-3 f-2 | g1-1 |
`)}

${tastatur(`
von: c
bis: c''
links: c=5 d=4 e=3 f=2 g=1
namen: oktave
text: Die linke Hand in der C-Lage: kleiner Finger auf c, Daumen auf g – eine Oktave unter der rechten. Das mittlere C (c¹) bleibt frei.
`)}

Die linke Hand ist bei den meisten Menschen zunächst ungeschickter – besonders Ring- und kleiner Finger. Das gibt sich, wenn sie regelmäßig eigene Aufgaben bekommt. Deshalb haben die Übungen hier dieselben Muster wie in Einheit 2: Schritte, dann Terzen.

Achte auf den vierten Finger: Er soll die Taste selbst drücken, ohne dass das Handgelenk nachhilft.`,
      ['u3-schritte-links', 'u3-terzen-links', 'u3-fuenfton-links']),
    lesson('u3-melodie-links', 'lesen', 'Die linke Hand singt', ['Zwei Melodien mit der linken Hand nach Noten spielen', 'Im Bassschlüssel so flüssig lesen wie im Violinschlüssel'], `
Meistens begleitet die linke Hand. Lesen lernt sie aber am besten, wenn sie selbst die Melodie bekommt.

**„Au clair de la lune“** beginnt mit dreimal c – Finger 5 bleibt auf der Taste und schlägt sie neu an. **„Bruder Jakob“** kennst du; hier spielst du den Anfang. Beide Lieder bestehen aus Schritten und einer Terz.

${noten('', `
titel: Bruder Jakob, links: drei Schritte hinauf, dann die Terz zurück zum c
L: c4-5 d-4 e-3 c-5 | c d e c |
`)}

Lies genauso wie rechts: Leitnote (c im zweiten Zwischenraum), Richtung, Abstand. Wenn du merkst, dass du die Töne „von rechts herüberrechnest“, nimm das Tempo zurück – der Bassschlüssel soll sein eigenes Bild bekommen.

Das **Lesestück „Im Keller“** ist unbekannt und bleibt ganz in der linken Hand.`,
      ['u3-mondschein', 'u3-jakob-links', 'u3-lese-3']),
    lesson('u3-abwechselnd', 'lesen', 'Hände abwechselnd', ['Im Klaviersystem zwischen den Systemen wechseln', 'Pausen in einer Hand als „die andere ist dran“ lesen', 'Eine eigene Antwort erfinden'], `
Jetzt stehen beide Systeme untereinander. Was senkrecht übereinander steht, passiert gleichzeitig – noch spielt aber immer nur eine Hand, die andere hat **Pause**.

${noten('', `
titel: Frage rechts, Antwort links. Die Ganze Pause heißt: Diese Hand wartet einen Takt.
R: c'4-1 d' e'2 | r1 |
L: r1 | g4-1 f e2 |
`)}

Lass beide Hände von Anfang an in ihrer Lage liegen, auch wenn eine gerade nichts tut. Der Blick wandert zwischen den Systemen, die Hände bleiben, wo sie sind.

Mit „Hände getrennt“ kannst du im Üben-Bildschirm jede Hand einzeln vorbereiten. Den Stern gibt es für beide zusammen.

**Selbst erfinden:** Spiele mit der rechten Hand eine kurze Frage aus drei oder vier Tönen der C-Lage – und antworte mit der linken, ohne Noten. Eine Antwort klingt abgeschlossen, wenn sie auf dem c endet. Zwei Minuten reichen. Niemand bewertet das; dein Ohr lernt dabei mehr als bei jeder Übung.`,
      ['u3-frage-antwort', 'u3-lese-4'], { checklist: ['Drei eigene Fragen und Antworten gespielt', 'Eine Antwort bewusst auf dem c beendet – und eine bewusst nicht'] }),
    lesson('u3-klaviersystem', 'theorie', 'Oktavlagen und ihre Namen', ['Kleines c, c¹, c² unterscheiden', 'Die Noten rund um das mittlere C in beiden Schlüsseln finden'], `
Dieselben sieben Notennamen wiederholen sich in jeder **Oktave**. Um sie zu unterscheiden, gibt es im Deutschen Oktavnamen:

| Schreibweise | Name | Wo |
|---|---|---|
| C | großes C | zwei Oktaven unter dem mittleren C |
| c | kleines c | eine Oktave unter dem mittleren C |
| c¹ | eingestrichenes c | mittleres C |
| c² | zweigestrichenes c | eine Oktave darüber |

${tastatur(`
von: c,
bis: c''
tasten: c,=C c=c c'=c¹ c''=c²
text: Vier C, vier Namen. Zwischen zwei gleichnamigen Tasten liegt eine Oktave.
`)}

International zählt man durch: Das mittlere C ist **C4**, das kleine c ist C3. In den Einstellungen kannst du die Schreibweise umschalten.

**Rund um das mittlere C** treffen sich die beiden Systeme. Die Töne dort kannst du in beiden Schlüsseln schreiben:

${noten('namen=oktave ohne-takt ohne-finger', `
titel: Oben im Bassschlüssel: a, h und c¹. Im Violinschlüssel geht es von dort weiter.
R: r1 | r1 | c'2 a'2 | h'2 c''2 |
L: a2 h2 | c'1 | r1 | r1 |
`)}

Der Notenlese-Trainer verlangt immer die Taste in der **richtigen Oktave** – genau darum geht es beim Lesen: Position im System → eine bestimmte Taste.`,
      []),
  ]),

  unit(4, 'Beide Hände', 'Woche 6–8', 'Beide Hände spielen gleichzeitig: erst im Spiegelbild, dann Melodie mit Grundton. Dazu Achtel, Pausen, der Dreiertakt und der Haltebogen.', [
    lesson('u4-gegenbewegung', 'technik', 'Beide Hände zugleich: Spiegelbild', ['Beide Hände gleichzeitig mit denselben Fingern spielen', 'Senkrecht lesen: Was fällt zusammen?', 'Den Unterschied zwischen Gegen- und Parallelbewegung spüren'], `
Beide Hände liegen in ihrer C-Lage: rechts der Daumen auf c¹, links der kleine Finger auf dem kleinen c.

${tastatur(`
von: c
bis: c''
links: c=5 d=4 e=3 f=2 g=1
rechts: c'=1 d'=2 e'=3 f'=4 g'=5
text: Beide Hände in der C-Lage. Die zwei Daumen liegen sich gegenüber: links auf g, rechts auf c¹.
`)}

Der leichteste Weg, beide Hände gleichzeitig zu bewegen: **dieselben Finger zur selben Zeit**. Beide Daumen beginnen, beide kleinen Finger kommen zuletzt an. Die Hände laufen dabei auseinander und wieder zusammen – wie ein Spiegelbild. Das heißt **Gegenbewegung**.

${noten('', `
titel: Gegenbewegung: gleiche Fingernummern, die Hände laufen auseinander
R: c'4-1 d'-2 e'-3 f'-4 | g'1-5 |
L: g4-1 f-2 e-3 d-4 | c1-5 |
`)}

Im Notenbild stehen Töne, die zusammen erklingen, **genau übereinander**. Lies ab jetzt nicht nur von links nach rechts, sondern auch von unten nach oben.

In der zweiten Übung laufen beide Hände in dieselbe Richtung, die **Parallelbewegung**. Das fühlt sich schwerer an, weil nun verschiedene Finger gleichzeitig spielen: rechts der Daumen, links der kleine Finger. Nimm sie langsamer.

**Vorgehen:** jede Hand allein, dann zusammen im Lernmodus – die App wartet an jeder Stelle, bis beide Töne da sind –, dann erst mit Metronom.`,
      ['u4-gegenbewegung', 'u4-parallel'], { introduces: ['haende-zusammen'] }),
    lesson('u4-zusammen', 'lesen', 'Melodie und Grundton', ['Rechts eine Melodie, links lange Töne dazu spielen', 'Eine schwierige Stelle herausnehmen statt alles zu wiederholen'], `
Die einfachste Form, ein Lied zweihändig zu spielen: Die rechte Hand spielt die Melodie, die linke hält dazu einen langen Ton – den **Grundton** der Harmonie (hier c oder g).

${noten('', `
titel: Auf der Eins drücken beide Hände zusammen, dann spielt rechts weiter, während links hält
R: e'4-3 d' c' d' | e' e' e'2 |
L: c1-5 | c1 |
`)}

Neu ist die Koordination: Die linke Hand muss liegen bleiben, während die rechte sich bewegt. Anfangs will sie mitzucken – das ist normal.

**Vorgehen:**

1. Rechts allein, bis es leicht geht. Links allein (das ist schnell erledigt).
2. Zusammen im Lernmodus.
3. Dann erst mit Metronom.

Wenn es zusammen hakt: nicht schneller wiederholen, sondern die **eine Stelle** herausnehmen. Dafür gibt es die Schleife über einzelne Takte.`,
      ['u4-lamm-beide', 'u4-freude-beide'], { drills: ['blattspiel'] }),
    lesson('u4-versetzen', 'lesen', 'Dasselbe Lied, eine neue Lage', ['Eine bekannte Melodie von einem anderen Startton aus spielen', 'Abstände lesen statt „Finger 3 = e“'], `
Bisher lag dein Daumen immer auf c¹. Wer lange dort bleibt, lernt heimlich „Finger 3 = e“ – und liest dann Finger statt Noten. Dagegen hilft ein einfacher Trick: **dasselbe Lied von einem anderen Ton aus**.

Lege den Daumen der rechten Hand auf das **g¹** – deine zweite Leitnote. Die fünf Finger liegen jetzt auf g¹ a¹ h¹ c² d².

${tastatur(`
von: c'
bis: c'''
rechts: g'=1 a'=2 h'=3 c''=4 d''=5
namen: oktave
text: Die G-Lage der rechten Hand: derselbe Griff, vier weiße Tasten weiter rechts. Der Daumen liegt jetzt auf g¹.
`)}

${noten('', `
titel: „Kleines Lamm“ beginnt jetzt auf dem h¹ (Finger 3). Das Muster der Schritte ist dasselbe.
R: h'4-3 a' g' a' | h' h' h'2 |
`)}

Das Notenbild ist nach oben gerutscht, die **Abstände sind gleich geblieben**: Schritt, Schritt, Schritt – und später dieselbe Terz. Wenn du Abstände liest, ist das neue Bild sofort vertraut. Genau das ist der Sinn dieser Lektion.

Die G-Lage bekommt in Einheit 5 ihre eigene Lektion, dann auch für die linke Hand.`,
      ['u4-lamm-g']),
    lesson('u4-achtel', 'rhythmus', 'Achtel', ['Achtel als halbe Schläge zählen: „1 und 2 und“', 'Gleichmäßige Achtel zum Metronom spielen'], `
Eine **Achtel** dauert einen halben Schlag; zwei Achtel füllen ein Viertel. Sie hat ein Fähnchen am Hals. Stehen mehrere hintereinander, werden die Fähnchen zu einem **Balken** verbunden.

${noten('zaehlen ohne-finger', `
titel: Zwei Achtel teilen sich einen Schlag. Das „+“ ist das „und“.
R: g'4 g'8 g' g'4 g'8 g' | g'8 g' g' g' g'2 |
`)}

Zähle „**1 und 2 und 3 und 4 und**“. Die Zahlen fallen auf das Metronom, die „und“ genau dazwischen.

Der typische Fehler: Achtel werden gehetzt, das folgende Viertel kommt zu früh. Die Auswertung zeigt dir das als „eilt“. Abhilfe: langsamer stellen und die „und“ laut mitsprechen.

Der Rhythmus-Trainer übt solche Muster auf einer einzigen Taste – ganz ohne Tonhöhen.`,
      ['u4-achtel-klopfen', 'u4-achtel-lauf'],
      { drills: ['rhythmus'], checklist: ['Den Rhythmus zuerst geklatscht und „1 und 2 und“ laut gezählt', 'Beim Spielen laut mitgezählt'], introduces: ['note:achtel'] }),
    lesson('u4-pausen', 'rhythmus', 'Pausen', ['Viertel-, Halbe und Ganze Pause lesen', 'Pausen aktiv zählen und Töne rechtzeitig loslassen'], `
Pausen sind Musik: gezählte Stille. Jeder Notenwert hat eine Pause gleicher Länge.

${noten('zaehlen ohne-finger', `
titel: Viertelpause (1 Schlag), Halbe Pause (2 Schläge, liegt auf der Linie), Ganze Pause (hängt, füllt den Takt)
R: g'4 r g' r | g'2 r2 | r1 | g'1 |
`)}

Die **Viertelpause** – der kleine Zickzack – ist dir in der ersten Woche schon begegnet. Jetzt zählst du sie genau: einen Schlag lang klingt nichts.

Zwei Dinge sind wichtig:

- **Weiterzählen.** Der Puls läuft durch die Pause hindurch.
- **Loslassen.** Ein Ton, der in die Pause hineinklingt, ist zu lang.

In der Übung „Pausen aushalten“ zählt deshalb auch die **Dauer**: Ein Ton, der deutlich in die Pause hineinragt oder viel zu kurz bleibt, macht den Durchlauf unsauber – genau das ist hier das Thema.`,
      ['u4-pausen', 'u4-lese-5'], { introduces: ['pause:viertel'] }),
    lesson('u4-dreiertakt', 'rhythmus', 'Der 3/4-Takt', ['Im Dreiertakt zählen und betonen', 'Die punktierte Halbe (3 Schläge) lesen'], `
Im **3/4-Takt** hat jeder Takt drei Viertel: „**1** – 2 – 3“, mit Betonung auf der Eins. Das ist der Walzertakt.

${noten('zaehlen ohne-finger', `
takt: 3/4
titel: Drei Viertel pro Takt. Die punktierte Halbe füllt den ganzen Takt.
R: g'4 g' g' | g'2 g'4 | g'2. |
`)}

Neu ist die **punktierte Halbe**: Ein Punkt hinter einer Note verlängert sie um die Hälfte ihres Wertes. Halbe (2) + Punkt (1) = **3 Schläge**, also ein ganzer Takt.

Das Metronom betont die Eins. Der Einzähler im Spielmodus hat jetzt drei Schläge.

**„Kuckuck, Kuckuck“** singt man auf eine österreichische Volksweise aus dem frühen 19. Jahrhundert; den Text schrieb Hoffmann von Fallersleben 1835. Der Kuckucksruf am Anfang besteht aus zwei Vierteln und einer Viertelpause: g¹ – e¹ – Stille. Später, bei „Frühling, Frühling“, ruft er breiter: Halbe und Viertel. Die linke Hand hält den Grundton den ganzen Takt.`,
      ['u4-dreiertakt', 'u4-kuckuck'],
      { drills: ['rhythmus'], checklist: ['Laut „1 – 2 – 3“ gezählt und die Eins betont'], introduces: ['takt:3/4', 'note:punktierte-halbe'] }),
    lesson('u4-haltebogen', 'rhythmus', 'Der Haltebogen', ['Zwei Noten gleicher Höhe als einen langen Ton lesen', 'Über den Taktstrich hinweg halten und weiterzählen'], `
Ein Bogen zwischen zwei Noten **gleicher Höhe** verbindet sie zu einem einzigen Ton: nur einmal anschlagen und über beide Werte halten. So kann ein Ton über den Taktstrich hinweg klingen.

${noten('zaehlen', `
titel: Das e¹ klingt vier Schläge: zwei im ersten Takt, zwei im nächsten. Nicht neu anschlagen.
R: c'4-1 d' e'2~ | e'2 d'2 |
`)}

Zähle durch den Bogen hindurch. Der häufigste Fehler ist, den zweiten Ton doch anzuschlagen – die Hand sieht eine Note und will spielen.

In „Über den Taktstrich halten“ zählt die **Dauer** für einen sauberen Durchlauf: Wer den gebundenen Ton zu früh loslässt, hat ihn nicht gehalten.

Ein Bogen zwischen **verschiedenen** Noten sieht ähnlich aus, bedeutet aber etwas anderes. Er kommt in Einheit 5.`,
      ['u4-haltebogen', 'u4-lese-6'], { introduces: ['haltebogen'] }),
    lesson('u4-stuecke', 'lesen', 'Lieder mit beiden Händen', ['Drei Stücke zweihändig im Tempo spielen', 'Eine kleine Streckung über die Fünftonlage hinaus greifen'], `
**Hänschen klein** bleibt vollständig in der C-Lage. **Bruder Jakob** verlangt an einer Stelle das a¹ – einen Ton über der Lage. Der notierte Fingersatz löst das: Das g¹ wird dort mit dem 4. Finger genommen, dann erreicht der 5. das a¹. Die Hand dehnt sich kurz, statt zu springen. Das tiefe g am Schluss („ding, dang, dong“) übernimmt die linke Hand mit dem Daumen.

${noten('', `
titel: Bruder Jakob: g¹ mit dem 4. Finger, damit der 5. das a¹ erreicht
R: g'8-4 a'-5 g' f' e'4-2 c'-1 |
`)}

Das **Largo** stammt aus Dvořáks Sinfonie „Aus der Neuen Welt“. Es ist eine ruhige, weite Melodie – spiele sie legato und lass die Halben wirklich ausklingen.

Fingersätze sind kein Zwang, aber die notierten sind erprobt. Wichtig ist, dass du **jedes Mal denselben** nimmst – nur dann kann sich die Bewegung automatisieren.

Wenn diese Stücke zwei Sterne haben, hast du den ersten großen Meilenstein: Du spielst zweihändig nach Noten.

**Einmal ohne Bildschirm:** Schreibe dir eines der Stücke ab oder drucke es aus und spiele es vom Papier. Das ist der ehrlichste Test, ob du Klavier spielen lernst – oder nur diese App bedienen.`,
      ['u4-haenschen', 'u4-jakob', 'u4-largo']),
  ]),
];
