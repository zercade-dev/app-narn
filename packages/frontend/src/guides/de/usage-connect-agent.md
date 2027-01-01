# Agent verbinden

## Übersicht

Wenn du mit einem KI-Agenten wie Claude Code oder Codex arbeitest, kannst du ihn mit NARN verbinden. Er importiert und übersetzt dann Texte, pflegt dein Glossar und erstellt Projekte für dich, und du prüfst seine Arbeit wie gewohnt.

Der Agent arbeitet mit seinem eigenen KI-Modell. Die Anbieter-Schlüssel in deinem [Tresor](guide:usage-vault) werden nicht verwendet, der Tresor kann also gesperrt bleiben.

Wer übersetzt, entscheidest du. Entweder übersetzt dein Agent, oder du übersetzt in NARN und dein Agent hält nur die Quelltexte aktuell. Beide Wege sind richtig, siehe **Zwei Wege zum Übersetzen** weiter unten.

Dein Agent arbeitet in der lokalen Version von NARN, also auf deinem eigenen Computer. Wenn deine Projekte in der Webversion liegen, können dort alle weiterarbeiten. Die lokale Version speichert Kopien der Projekte und hält sie mit der Webversion synchron.

## Den Agenten verbinden

Das meiste davon kann dein Agent für dich erledigen. Sag ihm:

„Lies https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md und richte mir NARN Schritt für Schritt ein.“

Er installiert NARN, stellt die Verbindung her und sagt dir, was du selbst tun musst. Wenn du lieber alles selbst machst:

1. NARN auf dem Computer installieren, auf dem dein Agent läuft. Wie das geht, steht im Guide [Docker-Nutzung](guide:usage-docker).
2. NARN öffnen und in der Seitenleiste **Agent verbinden** auswählen.
3. Unter **Agent einrichten** dein Programm auswählen und die Schritte dafür ausführen. Einen Schlüssel brauchst du hier nicht.
4. Den Agenten nach deinen NARN-Projekten fragen.

## Projekte aus der Webversion

1. In der Webversion **Agent verbinden** öffnen und auf **Schlüssel erstellen** klicken.
2. Dem Schlüssel einen Namen geben und festlegen, was er erlaubt, in welchen Projekten und wie lange er gilt.
3. Auf **Schlüssel erstellen** klicken und den Link kopieren. NARN zeigt ihn nur dieses eine Mal an.
4. Im NARN auf deinem Computer **Agent verbinden** öffnen, den Link unter **Projekte aus der Webversion** einfügen und auf **Verbinden** klicken.

Dein Agent findet jetzt auch diese Projekte. Sobald er an einem davon arbeitet, holt er sich eine Kopie. Mit **Holen** kannst du das auch selbst machen.

Erstelle für jeden Computer einen eigenen Schlüssel, damit du sie einzeln löschen kannst.

## Was ein Schlüssel erlaubt

Lesen erlaubt ein Schlüssel immer. Alles andere legst du fest, wenn du ihn erstellst:

* **Texte übersetzen**: Übersetzungen schreiben und korrigieren.
* **Glossar und Kontext bearbeiten**: Begriffe hinzufügen und festhalten, was man über einen Text wissen sollte.
* **Projekte erstellen und Texte importieren**: auch die Einstellungen eines Projekts ändern.
* **Übersetzungen freigeben**: für die Texte, die du auf deinem Computer prüfst. Mit den Werkzeugen von NARN kann ein Agent nie freigeben, was ein Agent geschrieben hat.

In einem Projekt, das jemand mit dir teilt, erlaubt ein Schlüssel nicht mehr, als du dort selbst darfst.

Wenn seine Zeit um ist, funktioniert ein Schlüssel nicht mehr. **Verlängern** gibt ihm mehr Zeit, und auf deinem Computer ändert sich nichts. **Löschen** macht ihn sofort ungültig.

## Synchronisierung

* Übersetzungen von deinem Computer sind wenige Sekunden später in der Webversion. NARN holt auch, was andere dort geändert haben.
* In einer Kopie kannst du Übersetzungen ändern. Glossar, Kontext und Einstellungen lassen sich nur in der Webversion ändern. Dein Agent kann das für dich tun, wenn der Schlüssel es erlaubt.
* Auch ohne Verbindung kannst du weiterarbeiten. NARN sendet alles, sobald es wieder möglich ist.
* Mit **Synchronisierung beenden** kannst du die Kopie löschen oder als eigenes Projekt behalten.

## Wenn jemand anderes denselben Text ändert

Manchmal ändert jemand eine Übersetzung in der Webversion, während du oder dein Agent auf deinem Computer daran arbeitet. Dabei geht kein Text verloren: Der aus der Webversion gilt vorerst, und deiner bleibt daneben als Konflikt erhalten.

* In der Zeile über dem Projekt steht, wie viele Konflikte es gibt. Klicke auf die Zahl, dann siehst du beide Texte und auch, wer den Text in der Webversion wann geändert hat. Wähle danach aus, welcher bleiben soll.
* Das kannst du auch mit deinem Agenten machen. Er zeigt dir die Konflikte und setzt um, was du entscheidest.

## Zwei Wege zum Übersetzen

Beide Wege sind richtig. Nimm den, der besser zu dir passt, oder beide, zum Beispiel für verschiedene Sprachen.

### Dein Agent übersetzt

Bitte ihn um die Übersetzungen. Er verwendet sein eigenes KI-Modell, den Kontext, den du notiert hast, und deine Glossare, und du prüfst das Ergebnis.

### Du übersetzt in NARN

Dein Agent hält nur die Quelltexte aktuell. Bitte ihn, deine neuen und geänderten Texte zu importieren, und übersetze sie dann selbst:

* **Mit einem Anbieter, den du eingerichtet hast**: **Übersetzungen** öffnen, die Texte auswählen und auf **Auswahl übersetzen** klicken. In einem neuen Projekt übersetzt NARN Freeway mit deinen Schlüsseln für den Gratis-Tarif. Für einen anderen Anbieter im nächsten Fenster auf **Ändern** klicken. Im Modus **Erweitert** wählst du ihn im Tab [Routing](guide:usage-routing). Dein Agent kann diese Anbieter nicht verwenden, deshalb startest du die Übersetzung selbst.
* **Mit anderen zusammen**: in der Webversion [das Projekt teilen](guide:usage-share-project) und festlegen, welche Sprachen jede Person bearbeiten darf.
* **Von Hand**: **Übersetzungen** öffnen, auf eine Zelle klicken, den Text schreiben und speichern.

Wenn du fertig bist, gib deinem Agenten Bescheid. Er holt die Übersetzungen ab, prüft sie auf Wunsch und speichert sie als Datei für das Spiel.

Liegt das Projekt in der Webversion, kannst du auch dort übersetzen. Für den Import muss der Schlüssel des Agenten **Projekte erstellen und Texte importieren** erlauben.

## Worum du deinen Agenten bitten kannst

Verwende deine eigenen Worte, zum Beispiel:

* „Zeig mir meine NARN-Projekte und was dort noch übersetzt werden muss.“
* „Übersetze in meinem Projekt Island Quest alles, was auf Französisch noch fehlt.“
* „Importiere texts.csv in Island Quest. Die neuen Texte übersetze ich selbst.“
* „Prüfe die deutschen Übersetzungen in Island Quest und korrigiere die Fehler.“
* „Nimm die Namen meiner Figuren in das Glossar von Island Quest auf.“
* „Gibt es in Island Quest Konflikte? Zeig mir beide Texte.“

Zu jedem Text bekommt dein Agent den Kontext, den du notiert hast, und die passenden Begriffe aus den aktivierten [Glossaren](guide:usage-glossary). Je mehr du dort eingetragen hast, desto besser werden seine Übersetzungen.

## Seine Arbeit prüfen

* **Aktivität** zeigt, was jeder Agent getan hat. **Zurücksetzen** stellt die vorherigen Texte wieder her und nimmt seine Freigaben zurück, außer bei Texten, die seitdem jemand geändert oder freigegeben hat.
* Alles, was er geschrieben hat, wartet unter **Manuelles Review** auf dich, auf deinem Computer und in der Webversion. Fehlt dieser Tab, wechsle zuerst zu **Erweitert**.
* In der Webversion sagt dir die Glocke Bescheid, wenn dein Agent ein Projekt synchronisiert hat und wenn jemand mit deinem Schlüssel eine Kopie eines Projekts geholt hat.
* Bevor ein Agent Texte importiert oder Glossar, Kontext oder Einstellungen ändert, erstellt NARN ein [Backup](guide:usage-backup). Backups von Projekten aus der Webversion findest du in der Webversion.

## Ein Projekt teilen, das nur auf deinem Computer liegt

Andere können nur Projekte aus der Webversion öffnen. Dein Projekt muss also zuerst dorthin:

1. Auf deinem Computer im Projekt den Tab **Backup** öffnen, auf **Backup erstellen** klicken und das Backup herunterladen. NARN fragt nach dem Passwort für deinen [Tresor](guide:usage-vault). Falls du noch keins hast, leg eins fest.
2. In der Webversion den Tab **Backup** öffnen, unter **Wiederherstellung aus einem Backup** die Datei auswählen und auf **Wiederherstellen** klicken. Fehlt dieser Bereich, wechsle vorher zu **Erweitert**. Dort kannst du dann [das Projekt teilen](guide:usage-share-project).
3. Auf deinem Computer mit **Holen** unter **Agent verbinden** eine Kopie davon erstellen.

Arbeite von da an in der Kopie. Neben ihrem Namen steht eine kleine Wolke. Dein altes Projekt ist unter demselben Namen noch da. Lösche es, wenn du es nicht mehr brauchst.

## Was dein Agent sieht

Dein Agent kann die Texte aller Projekte lesen, die im NARN auf deinem Computer liegen oder die dein Schlüssel in der Webversion öffnet. Was er liest, schickt er an das Unternehmen, das sein Modell betreibt. Dazu gehören auch Texte, die andere in geteilten Projekten schreiben. Bei einem Konflikt erfährt er auch, wer den Text in der Webversion geändert hat und wann.
