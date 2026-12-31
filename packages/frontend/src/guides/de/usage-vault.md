# Zugangsdaten-Tresor

## Übersicht

API-Schlüssel von Anbietern werden nie in einfachen Konfigurationsdateien oder Umgebungsvariablen aufbewahrt. Sie liegen im **Zugangsdaten-Tresor** — einem verschlüsselten Speicher, der entsperrt werden muss, bevor eine Übersetzung oder ein KI-Review eine Zugangsdaten verwenden kann. Der Tresor wird einmal pro Browsersitzung entsperrt; Zugangsdaten werden nur im Arbeitsspeicher entschlüsselt.

<!-- local-only -->
## Passwort-Tresor (selbst gehostet)

Bei einer selbst gehosteten Installation ist der Tresor eine verschlüsselte lokale Datei. Das erste Entsperren legt sie an: Das gewählte Passwort wird zum Tresor-Passwort, und jede gespeicherte Zugangsdaten verschlüsselt die Datei neu. Das Passwort muss mindestens 12 Zeichen lang sein und einen Großbuchstaben, einen Kleinbuchstaben, eine Ziffer und ein Sonderzeichen enthalten. Das Passwort selbst wird nirgends gespeichert — ohne es lässt sich die Datei nicht entschlüsseln. Entsperren über **Globale Konfiguration** oder über jede Karte mit *Tresor gesperrt*.
<!-- /local-only -->

## Gerätegebundener Tresor (Cloud)

In der Cloud-Version ist der Tresor **verschlüsselt auf dem Server** gespeichert, und das Entschlüsseln braucht zwei Faktoren:

- Das eigene **Passwort** — nirgends gespeichert, weder auf dem Server noch auf dem Gerät.
- Einen **zweiten Schlüssel** — im Browser erzeugt, wenn der Tresor dort eingerichtet wird, und nur in diesem Browser aufbewahrt.

Beim Entsperren reisen beide Faktoren über die verschlüsselte Verbindung und werden serverseitig kombiniert, um den Entschlüsselungsschlüssel **nur im Arbeitsspeicher, nur für diese Sitzung** abzuleiten. Weder die Faktoren noch der abgeleitete Schlüssel werden je in den Serverspeicher geschrieben — gespeichert wird nur der verschlüsselte Tresor selbst. Serverseitig gespeicherte Daten allein können die eigenen Zugangsdaten also nicht preisgeben, und ein durchgesickertes Passwort allein reicht ebenfalls nicht: Zum Entsperren wird außerdem der Browser gebraucht, der den zweiten Schlüssel hat.

Zeigt NARN einen Button **Zur Tresor-Seite wechseln** statt einer Passwortabfrage, läuft der gerätegebundene Tresor. Auf der Tresor-Seite lässt er sich einrichten und entsperren. Dort werden auch Schlüssel hinzugefügt, geändert und entfernt, und dort wird das Tresor-Passwort geändert.

## Einfach und Erweitert

Es gibt zwei Ansichten der Schlüssel. Der Tresor öffnet sich in dem Modus, den du in NARN nutzt. Im Tresor kannst du jederzeit zwischen **Einfach** und **Erweitert** wechseln.

- **Einfach** zeigt einen Schlüssel pro Anbieter. Für Gemini und Groq lässt sich außerdem ein kostenloser Schlüssel hinzufügen, den nur [NARN Freeway](guide:usage-freeway) nutzt. Das reicht für die meisten.
- **Erweitert** zeigt alle Schlüssel jedes Anbieters mit Namen und Markierung, und welche Instanzen sie nutzen. Das brauchst du, wenn du mehrere Schlüssel für einen Anbieter willst, zum Beispiel einen pro Konto.

<!-- local-only -->

GitHub Copilot und Generic AI erscheinen nur in **Erweitert**.

<!-- /local-only -->

Füge so viele Schlüssel hinzu, wie du willst, ändere oder entferne sie. Gib dann das **Tresor-Passwort** ein und klicke auf **Speichern**. Vorher wird nichts gespeichert.

## Welchen Schlüssel eine Instanz nutzt

**Default** ist der Schlüssel, den alle Instanzen eines Anbieters nutzen, solange du keinen anderen für sie wählst. Er heißt **Default**, bis du ihm einen anderen Namen gibst. Hast du nur einen Schlüssel für einen Anbieter, musst du nichts wählen.

Den Schlüssel einer Instanz wählst du in **Globale Konfiguration** im Feld **Schlüssel**. Es steht im Formular, das sich mit **Instanz hinzufügen** öffnet, und später in den Einstellungen der Instanz. Ist der Schlüssel noch nicht im Tresor, wähle **Neuen Schlüssel hinzufügen**. Dafür muss der Tresor entsperrt sein.

Entfernst du einen Schlüssel, den eine Instanz nutzt, hat diese Instanz keinen Schlüssel, bis du ihren Schlüssel wieder hinzufügst oder einen anderen wählst. Sie wechselt nie von selbst zu **Default**.

Instanzen aus früheren Versionen behalten ihren Schlüssel. Hatte eine Instanz einen eigenen Schlüssel, wähle ihn einmal im Feld **Schlüssel** aus, auch wenn er schon ausgewählt ist. Ab dann nutzt die Instanz nur diesen Schlüssel. Sonst kann sie **Default** nutzen, wo ihr eigener Schlüssel nicht gespeichert ist, zum Beispiel auf einem anderen Gerät. Ist **Default** kostenpflichtig, fallen dafür Kosten an.

## Namen und Markierungen

Jeder Schlüssel kann einen Namen bekommen, zum Beispiel um zwei Schlüssel desselben Anbieters auseinanderzuhalten. Die Markierung ist entweder **Gratis-Tarif** oder **Kostenpflichtig**. Du wählst sie, wenn du einen Schlüssel hinzufügst. Hat ein Anbieter keinen Gratis-Tarif, ist **Kostenpflichtig** schon ausgewählt. Name und Markierung lassen sich später ändern, ohne den Schlüssel noch einmal einzugeben. DeepL-Schlüssel brauchen keine Markierung: Die kostenlosen enden auf „:fx“, und danach richtet sich NARN.

[NARN Freeway](guide:usage-freeway) rührt Schlüssel mit der Markierung **Kostenpflichtig** nicht an. OpenRouter ist die Ausnahme, weil Freeway dort nur die kostenlosen Modelle nutzt, und die kosten mit keinem Schlüssel etwas. Die Markierung hält nur Freeway ab: Ist der Anbieter selbst ausgewählt, wird sein Schlüssel genutzt, und wenn dieser kostenpflichtig ist, fallen Kosten an.

Schlüssel aus früheren Versionen haben vielleicht keine Markierung. Freeway kann auch sie nutzen, und wenn so ein Schlüssel kostenpflichtig ist, fallen Kosten an. Markiere deshalb jeden Schlüssel.

## Mehrere Geräte (Cloud)

In der Cloud-Version hat jeder Browser und jedes Gerät einen eigenen Tresor mit eigenem Passwort. Ein Schlüssel ist nur auf dem Gerät gespeichert, auf dem du ihn hinzugefügt hast. Auf einem neuen Gerät fängst du mit einem leeren Tresor an und fügst deine Schlüssel dort noch einmal hinzu. Deine Instanzen und deine Auswahl für NARN Freeway sind auf allen Geräten gleich.

Der Schlüssel einer Instanz kann also auf einem Gerät gespeichert sein und auf einem anderen nicht. Im Feld **Schlüssel** steht dann **Fehlt auf diesem Gerät** oder **Noch nicht hinzugefügt**. In **Erweitert** nennt die Tresor-Seite die Instanzen, deren eigener Schlüssel fehlt. Klicke auf **Schlüssel hinzufügen** und gib den Schlüssel dort ein.

Entfernst du den eigenen Schlüssel einer Instanz auf einem Gerät, hat die Instanz auch auf deinen anderen Geräten keinen Schlüssel, außer er ist dort gespeichert. Sie nutzt dort nicht mehr **Default**, auch wenn sie es vorher getan hat.

Fehlt der Schlüssel von NARN Freeway, lässt Freeway den Anbieter auf diesem Gerät aus. Die Tresor-Seite sagt es dir und zeigt **Kostenlosen Schlüssel hinzufügen**. Auf **Automatisch** lässt Freeway den Anbieter auch dann aus, wenn du für die Standardinstanz einen Schlüssel gewählt hast und er auf diesem Gerät fehlt.

Hast du das Passwort eines Geräts vergessen oder hat sein Browser den zweiten Schlüssel verloren, kannst du auf diesem Gerät neu anfangen:

- Alle Schlüssel, die für dieses Gerät gespeichert sind, werden gelöscht, und du wählst ein neues Tresor-Passwort.
- Deine anderen Geräte behalten ihre Schlüssel und Passwörter.
- Deine Projekte und Instanzen bleiben.
- Instanzen aus früheren Versionen, die einen eigenen Schlüssel hatten, nutzen danach vielleicht **Default**. Prüfe ihr Feld **Schlüssel**, bevor du übersetzt. Ist **Default** kostenpflichtig, fallen Kosten an.

Der Button **Alle Schlüssel löschen** auf der Tresor-Seite ist etwas anderes: Er löscht deine Schlüssel für alle deine Geräte.

## Gut zu wissen

- Ein verlorenes Tresor-Passwort kann niemand wiederherstellen. Der Tresor muss dann neu eingerichtet und die Schlüssel müssen neu hinzugefügt werden. In der Cloud-Version betrifft das nur das Gerät, dessen Passwort verloren ist.
- Alles, was die App protokolliert, durchläuft eine Schwärzung, sodass Zugangsdaten-Werte nie in Logs erscheinen.
