# Agent verbinden

## Übersicht

Wenn du mit einem KI-Agenten wie Claude Code oder Codex arbeitest, kannst du ihn mit NARN verbinden. Er übersetzt dann Texte, pflegt dein Glossar und erstellt Projekte für dich, und du prüfst seine Arbeit hier wie gewohnt.

Der Agent arbeitet mit seinem eigenen KI-Modell. Die Anbieter-Schlüssel in deinem [Tresor](guide:usage-vault) werden nicht verwendet, der Tresor kann also gesperrt bleiben.

## Den Agenten verbinden

1. In der Seitenleiste **Agent verbinden** öffnen und auf **Schlüssel erstellen** klicken.
2. Dem Schlüssel einen Namen geben und festlegen, was der Agent darf, in welchen Projekten und wie lange der Schlüssel gilt.
3. Auf **Schlüssel erstellen** klicken. NARN zeigt den Schlüssel nur dieses eine Mal an.
4. Dein Programm auswählen und die Schritte dafür ausführen. Der Schlüssel ist schon eingetragen.
5. Den Agenten nach deinen NARN-Projekten fragen. Sobald die erste Anfrage angekommen ist, steht im Fenster **Verbunden**.

Am besten bekommt jedes Programm einen eigenen Schlüssel, dann lassen sie sich einzeln löschen.

## Worum du ihn bitten kannst

Verwende deine eigenen Worte, zum Beispiel:

* „Zeig mir meine NARN-Projekte und was dort noch übersetzt werden muss.“
* „Übersetze in meinem Projekt Island Quest alles, was auf Französisch noch fehlt.“
* „Prüfe die deutschen Übersetzungen in Island Quest und korrigiere die Fehler.“
* „Nimm die Namen meiner Figuren in das Glossar von Island Quest auf.“

Zu jedem Text bekommt dein Agent den Kontext, den du notiert hast, und die passenden Begriffe aus den aktivierten [Glossaren](guide:usage-glossary). Je mehr du dort eingetragen hast, desto besser werden seine Übersetzungen.

## Was der Agent darf

Lesen darf er immer. Alles andere legst du fest, wenn du den Schlüssel erstellst:

* **Texte übersetzen** — Übersetzungen schreiben und korrigieren.
* **Glossar und Kontext bearbeiten** — Begriffe hinzufügen und festhalten, was man über einen Text wissen sollte.
* **Projekte erstellen und Texte importieren** — auch die Einstellungen eines Projekts ändern.
* **Übersetzungen freigeben** — Übersetzungen anderer Personen als geprüft markieren. Texte, die ein Agent geschrieben hat, warten immer darauf, dass ein Mensch sie prüft.

In einem Projekt, das jemand mit dir teilt, darf dein Agent nicht mehr als du selbst.

## Seine Arbeit prüfen

* **Aktivität** zeigt, was jeder Agent gespeichert hat, mit dem Namen seines Schlüssels. **Zurücksetzen** stellt die vorherigen Texte wieder her, außer dort, wo sie seitdem jemand geändert oder freigegeben hat.
* Alles, was er geschrieben hat, wartet unter **Manuelles Review** auf dich.
* Im Tab [Backup](guide:usage-backup) liegt eine Kopie des Projekts aus der Zeit, bevor der Agent Texte importiert oder Glossar, Kontext oder Einstellungen geändert hat.

## Einen Schlüssel verlängern und löschen

Wenn seine Zeit um ist, funktioniert ein Schlüssel nicht mehr. **Verlängern** gibt ihm mehr Zeit, und dein Agent arbeitet mit demselben Schlüssel weiter. **Löschen** macht ihn sofort ungültig.

## Was dein Agent sieht

Dein Agent liest die Texte aller Projekte, auf die sein Schlüssel Zugriff hat, und schickt sie an das Unternehmen, das sein Modell betreibt. Dazu gehören auch Texte, die andere in geteilten Projekten schreiben.

<!-- local-only -->

## Auf dem eigenen Computer

Nur Programme auf demselben Computer können die lokale Version erreichen, dein Agent muss also auch dort laufen. Der Schlüssel schützt hier nichts, denn jedes Programm auf diesem Computer kann NARN auch ohne Schlüssel verwenden.

<!-- /local-only -->
