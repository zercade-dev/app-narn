# NARN Freeway

## Überblick

**NARN Freeway** ist ein gemeinsamer Pool von KI-Modellen aus Gratis-Tarifen, an den die App Arbeit automatisch verteilt — ohne Kreditkarte. Die Anbieterschlüssel bringst weiterhin du mit; was Freeway hinzufügt, ist die Buchhaltung. Es verfolgt, wie viel kostenloses Kontingent jeder Anbieter noch hat, wählt für jeden Stapel ein Modell und wechselt weiter, sobald eines rate-limitiert oder für den Tag aufgebraucht ist.

Richte das Routing auf Freeway, und du wählst nie wieder ein Modell: Für Freeway-Arbeit gibt es weder Modell- noch Denkaufwand-Einstellung, weil die Wahl pro Stapel und pro Sprache aus dem getroffen wird, was der Pool gerade liefern kann.

## Einschalten

Ein frisches Projekt ohne Routing-Regeln bietet im Tab [Routing](guide:usage-routing) die Schaltfläche **NARN Freeway alles überlassen** — ein Klick legt eine Auffangregel an, die auf den Pool zeigt. Auch ohne diesen Klick wird ein Projekt ganz ohne Regeln über Freeway übersetzt, bis ein Anbieter gewählt ist.

Ansonsten wählst du **NARN Freeway** wie jeden anderen Anbieter: in der einfachen Auswahl des Routing-Tabs, um das ganze Projekt dorthin zu schicken, oder als Modul einer einzelnen Regel unter **Erweitert**, um es für manche Sprachen zu nutzen und einen bezahlten Anbieter für andere.

Zwei Dinge müssen vorher stimmen: Mindestens ein kostenloser Anbieter braucht im [Tresor](guide:usage-vault) einen Schlüssel, den Freeway nutzen darf, und der Tresor muss entsperrt sein — solange er gesperrt ist, erscheint jeder Freeway-Anbieter, als hätte er keinen Schlüssel.

## Welche Anbieter genutzt werden

Freeway greift auf die Gratis-Tarife der Anbieter zu, die du bereits als Module eingerichtet hast. Heute kann es nutzen:

* **Gemini** — das größte kostenlose Kontingent und die Quelle der meisten starken Modelle im Pool.
* **Groq** — schnell, mit einer großzügigen Tages-Anfragezahl.
* **OpenRouter** — die dort gehosteten kostenlosen Modelle.
* **DeepL** — das monatliche Zeichenkontingent des kostenlosen Tarifs, für klassische maschinelle Übersetzung.

<!-- local-only -->

* **GitHub Copilot** — falls du ein Copilot-Abo hast.

<!-- /local-only -->

Ein Anbieter ohne hinterlegten Schlüssel wird schlicht übersprungen. Jeder zusätzliche Schlüssel verbreitert den Pool und macht es unwahrscheinlicher, dass ein Lauf warten muss.

## Kosten vermeiden

Freeway nutzt die Gratis-Tarife der Anbieter, aber der Schlüssel entscheidet, ob Kosten anfallen. Mit einem Gemini-Schlüssel aus einem Google-Cloud-Projekt mit aktivierter Abrechnung fallen Kosten an, ebenso mit einem Groq-Schlüssel aus einem Konto mit kostenpflichtigem Tarif. Bei DeepL sind nur Schlüssel kostenlos, die auf „:fx“ enden.

Am sichersten ist ein kostenloser Schlüssel, den nur Freeway nutzt. Für Gemini und für Groq lässt sich je einer hinzufügen:

1. Den [Zugangsdaten-Tresor](guide:usage-vault) öffnen und **Einfach** wählen.
2. Unter **Schlüssel für NARN Freeway** auf **Kostenlosen Schlüssel hinzufügen** klicken.
3. Den Schlüssel einfügen und auf **Hinzufügen** klicken. Dann das **Tresor-Passwort** eingeben und auf **Speichern** klicken.

Freeway nutzt dann für den Anbieter nur diesen Schlüssel. Achte darauf, dass er wirklich kostenlos ist: NARN markiert ihn immer als **Gratis-Tarif** und kann das nicht prüfen.

* Hast du für den Anbieter im Panel **NARN Freeway** eine Instanz ausgewählt, nutzt Freeway weiter diese. Wähle dort **Automatisch**, bevor du den Schlüssel hinzufügst. Bis der neue Schlüssel gespeichert ist, kann Freeway deinen Schlüssel **Default** nutzen. Ist er kostenpflichtig, markiere ihn vorher als **Kostenpflichtig**, sonst fallen Kosten an.
* Sagt NARN, dass Freeway den Schlüssel noch nicht nutzt, klicke auf **Erneut versuchen**. Ist die Meldung weg, wähle für den Anbieter im Panel **NARN Freeway** die Instanz **NARN Freeway** aus. Gibt es sie dort nicht, füge den Schlüssel noch einmal hinzu. Bis das klappt, nutzt Freeway vielleicht einen anderen Schlüssel von dir. Ist der kostenpflichtig, aber nicht markiert, fallen Kosten an.
* Markiere auch deine anderen Schlüssel als **Gratis-Tarif** oder **Kostenpflichtig**. Kostenpflichtige Schlüssel rührt Freeway nicht an, aber einen Schlüssel ohne Markierung kann es nutzen. OpenRouter ist die Ausnahme, weil Freeway dort nur die kostenlosen Modelle nutzt, und die kosten mit keinem Schlüssel etwas.

In **Erweitert** kannst du auch eine Instanz für Freeway wählen. Klicke in **Globale Konfiguration** beim Anbieter auf **Instanz hinzufügen**, wähle im Feld **Schlüssel** den kostenlosen Schlüssel und wähle diese Instanz im Panel **NARN Freeway** in der Auswahlliste des Anbieters aus. Freeway nutzt dann nur diese Instanz. Wenn ihr Schlüssel fehlt oder abgelehnt wurde, lässt Freeway den Anbieter aus, und das Panel sagt dir, warum.

Entfernst du den Schlüssel von NARN Freeway, steht der Anbieter auf allen deinen Geräten wieder auf **Automatisch**. Freeway kann dann einen anderen deiner Schlüssel nutzen, der nicht als **Kostenpflichtig** markiert ist, meistens **Default**. Hat dieser Schlüssel keine Markierung, ist aber kostenpflichtig, fallen Kosten an. Markiere deine Schlüssel deshalb vorher. Soll Freeway den Anbieter gar nicht nutzen, wähle im Panel **Deaktiviert**.

## Den Pool im Blick behalten

Das Panel **NARN Freeway** auf dem Konfigurationsbildschirm zeigt den ganzen Pool auf einen Blick: den Schlüssel jedes Anbieters und pro Modell dessen **Zustand**, das **Verbleibend**e Kontingent, den **Nächsten Reset** und drei Bewertungen von 0 bis 100 — **Übersetzung** (Qualität), **Geschwindigkeit** und **Gesamt** —, gefolgt von der jüngsten **Bestehensquote** je Sprache. Ein Modell, das für Batch-Arbeit zu langsam ist, zeigt statt einer Geschwindigkeitsbewertung **Zu langsam**, und **Nicht gemessen** bedeutet, dass NARN dazu noch keine Daten hat.

Über der Anbieterliste stehen zwei Einstellungen. **Priorisieren** legt fest, wie der Pool Qualität und Geschwindigkeit gegeneinander abwägt: **Qualität** bevorzugt die Übersetzungsqualität und zieht die Geschwindigkeit nur bei Gleichstand heran, **Ausgewogen** (Standard) meidet langsame Modelle, solange ein gutes schnelleres verfügbar ist, und **Geschwindigkeit** bevorzugt schnellere Modelle, schützt dabei aber weiterhin die Übersetzungsqualität. **Immer mit Modellen geringerer Qualität fortfahren** steuert, was passiert, wenn nur noch schwächere Modelle übrig sind — siehe unten.

Die Zeile jedes Anbieters zeigt den Namen des Schlüssels, den Freeway nutzt, und daneben **Gratis-Tarif** oder **Kostenpflichtig**. **Default** ist der Schlüssel aller Instanzen, die keinen anderen haben. Freeway nutzt auch einen Schlüssel ohne Markierung, deshalb fragt dich die Zeile, was für einer es ist. **Tresor öffnen** bringt dich zu diesem Schlüssel.

Neben jedem Anbieter steht außerdem eine Auswahlliste, die steuert, wie Freeway ihn nutzt. Wählst du eine Instanz, nutzt Freeway diese und keine andere. **Automatisch** nimmt zuerst die Standardinstanz des Anbieters, dann die Instanzen, die den Schlüssel **Default** nutzen, und nie eine andere mit eigenem Schlüssel. Hast du für die Standardinstanz einen Schlüssel gewählt und er fehlt, lässt Freeway den Anbieter aus, bis du ihn hinzufügst. Hast du einen Schlüssel nur für Freeway hinzugefügt, ist hier die Instanz **NARN Freeway** ausgewählt. **Deaktiviert** nimmt den Anbieter ganz aus dem Pool — ohne das Modul selbst anderswo abzuschalten. Die Auswahlliste beeinflusst nur die automatische Auswahl des Pools und ist eine Einstellung des eigenen Kontos: Eine Routing-Regel, die den Anbieter direkt benennt, nutzt ihn weiterhin, und wer sonst noch mit eigenem Routing an denselben Projekten arbeitet, folgt den eigenen Freeway-Einstellungen. Ein bereits laufender Übersetzungs- oder KI-Review-Durchlauf nutzt einen neu deaktivierten Anbieter ab dem nächsten Batch nicht mehr; andere schon gestartete Durchläufe beenden ihre Arbeit möglicherweise noch mit dem Modell, mit dem sie begonnen haben. Schaltest du einen deaktivierten Anbieter wieder auf Automatisch (oder eine benannte Instanz), macht er genau dort weiter, wo er aufgehört hat.

Im **einfachen Modus** gibt es das Panel nicht. Dort zeigt die Karte **Übersetzungsanbieter** im Tab **Konfiguration**, welche Anbieter Freeway nutzt und warum es einen Schlüssel nicht nutzen kann.

Der Zustand eines Modells ist einer von:

* **Bereit** — jetzt nutzbar.
* **Cooldown** — kurz rate-limitiert; kommt von selbst zurück.
* **Für heute aufgebraucht** — das Tageskontingent ist verbraucht, und das Panel zeigt, wann es zurückgesetzt wird.
* **Modul deaktiviert** — der Schlüssel liegt vor, aber das Modul ist ausgeschaltet. Das Panel bietet an, es einzuschalten.
* **Für Freeway deaktiviert** — du hast diesen Anbieter über seine Auswahlliste für den Pool abgeschaltet; alles andere am Modul bleibt unberührt.
* **Kein Schlüssel** — hier gibt es keinen Schlüssel, den Freeway nutzen könnte.
* **Zugangsdaten ungültig** — der Schlüssel wurde abgelehnt. Ersetze ihn oder klicke auf **Erneut versuchen**.
* **Ausgelassen** — Freeway kann den Schlüssel dieses Anbieters nicht nutzen. Den Grund nennt die Zeile des Anbieters.

## Wenn das kostenlose Kontingent ausgeht

Ein Lauf, der den Pool erschöpft, schlägt nicht fehl. Er geht auf **Wartet auf kostenloses Kontingent**, behält die noch offenen Paare und setzt sich von selbst fort, sobald das Kontingent eines Anbieters zurückgesetzt wird — du kannst ihn liegen lassen und später wiederkommen.

Wenn du nicht warten möchtest, öffne den Lauf im Tab [Aktivität](guide:usage-activity) und nutze **Jetzt fortsetzen mit…**, um die restlichen Paare mit einem bezahlten Anbieter abzuschließen, oder **Kostenlosen Pool erneut versuchen**, um es sofort noch einmal mit dem Pool zu probieren.

## Wenn nur noch schwächere Modelle übrig sind

Manche Texte brauchen ein stärkeres Modell, als noch kostenlos verfügbar ist. Liegen die verbleibenden Modelle unter der Qualität, die ein Lauf braucht, **pausiert** der Lauf, und seine Karte im Tab [Aktivität](guide:usage-activity) sagt das — mit dem besten verbleibenden Modell und, wenn bekannt, ungefähr wann bessere wieder frei werden. Du kannst weiter warten, **Lauf abbrechen** oder mit **Weiter…** den Rest mit den Modellen geringerer Qualität abschließen; die Wahl gilt für den Rest dieses Laufs, und die dabei erzeugten Strings werden markiert, damit du sie später finden und prüfen kannst. Schalte **Immer mit Modellen geringerer Qualität fortfahren** im Freeway-Panel ein, um die Pause zu überspringen — Läufe enden dann ohne Nachfrage, und diese Strings werden trotzdem markiert.

## Qualitätsstufen — und nur nachbessern, was es braucht

Kostenlose Modelle sind nicht gleich gut, deshalb trägt jedes eine **Qualitätsstufe** von 1 bis 4, wobei 4 das stärkste ist. Jede Übersetzung merkt sich die Stufe des Modells, das sie erzeugt hat. Damit wird aus „erst mal alles kostenlos übersetzen“ ein brauchbarer erster Durchgang:

1. Starte eine Freeway-Übersetzung mit ausgewählten Schlüsseln für den Gratis-Tarif.
2. Filtere im Tab **Übersetzungen** nach **Unter Stufe**, um zu sehen, was ein schwächeres Modell erledigt hat.
3. Wähle diese Einträge aus und nutze **Unter Stufe neu übersetzen**, um genau sie mit einem besseren Anbieter zu wiederholen.

Eine kostenpflichtige Neuübersetzung beschränkt sich so auf die Einträge, bei denen sie nötig ist.

## Wo Freeway sonst noch wirkt

Freeway ist nicht nur fürs Übersetzen da. Es steht ebenso als Modul für **KI-Review**, **Quelltext-Review** sowie **Glossar-** und **Kategorie-Generierung** bereit — jeweils wählt es das beste kostenlose Modell für die Aufgabe und blendet Modell- und Denkaufwand-Einstellungen aus, weil es nichts zu wählen gibt. Lässt Freeway den Schlüssel aus, den es dafür bräuchte, sagt dir der Dialog, warum. Siehe [KI-Review](guide:usage-ai-review), [Glossar](guide:usage-glossary) und [Kategorie](guide:usage-category).
