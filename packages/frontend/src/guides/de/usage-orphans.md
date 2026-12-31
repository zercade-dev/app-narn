# Tab Waisen

## Übersicht

Im Tab **Waisen** gehst du die Einträge durch, die bei deinem letzten Import weggefallen sind. Sie tauchen meist nach einem erneuten Import auf, bei dem eine Zeile entfernt wurde oder sich ihr Quelltext geändert hat: Geänderter Text kommt als neuer Eintrag an, und der alte wartet hier mit seinen Übersetzungen, damit keine Arbeit verloren geht.

Jede Waise wird dem Eintrag zugeordnet, zu dem sie wahrscheinlich geworden ist, und die Warteschlange links gruppiert die Waisen nach der Art der Änderung:

* **Nur Zahlen geändert**: Es haben sich nur Zahlen geändert, und die Zeile zeigt die Änderung, etwa **25 → 30**. Text, der sich nur in Satzzeichen, Leerzeichen oder Groß- und Kleinschreibung unterscheidet, steht ebenfalls hier.
* **Text geändert**: Die Formulierung hat sich geändert. Die Waise wird dem ähnlichsten Eintrag zugeordnet, und die Zeile zeigt, wie ähnlich er ist.
* **Kein Treffer**: Kein Eintrag ist ähnlich genug.
* **Noch nicht zugeordnet**: Erscheint nur, wenn sich manche Waisen nicht zuordnen ließen, weil es zu viele auf einmal waren oder die Textähnlichkeit in dieser Datenbank nicht verfügbar ist. Den passenden Eintrag von Hand wählen oder zurückkommen, sobald die anderen erledigt sind.

Client-Skript-Text wird zuerst über seine Text Mapping ID zugeordnet; diese Zeilen sind mit **gleicher Schlüssel** gekennzeichnet.

Der Import selbst ändert hier nichts: Jede Zuordnung und jede vorgeschlagene Übersetzung wartet, bis du sie annimmst.

## Was sich damit tun lässt

Wähle eine Waise aus, um ihre Zuordnung zu sehen: die Quelltextänderung, den Zieleintrag (mit **ändern** wählst du einen anderen) und pro Sprache eine Zeile. Jede Zeile zeigt den Text, den die Sprache nach dem Annehmen hat, gegenüber der Übersetzung der Waise so markiert wie die Quelltextänderung. Die Farbe des Sprachkürzels zeigt, was mit der Übersetzung geschieht; fährst du mit der Maus darüber, steht es dort in Worten, wo vorhanden mit dem Grund:

* **angepasst** (grün): Die neue Zahl wird in die vorhandene Übersetzung geschrieben, und zwar so, wie diese Übersetzung Zahlen bereits schreibt.
* **braucht KI** (blau): Die Übersetzung braucht die KI, weil sich die Formulierung geändert hat oder ein einfacher Zahlentausch falsch sein könnte, etwa weil die Zahl als Wort ausgeschrieben ist oder die neue Zahl eine andere Pluralform braucht. **Mit KI erstellen** schreibt dafür einen Entwurf; ohne Entwurf wird die alte Übersetzung beim Annehmen übernommen und als zu prüfen markiert. Während ein Entwurf entsteht, zeigt die Zeile ein Ladesymbol, und schlägt er fehl, sagt das Info-Symbol, warum.
* **KI-Entwurf** (blau): Die KI hat die aktualisierte Übersetzung entworfen, gegen die alte markiert wie die anderen Zeilen. Fährst du mit der Maus über das Abzeichen, siehst du, welches Modul und Modell ihn geschrieben hat. Beim Annehmen wird er als KI-Übersetzung gespeichert und, solange **Angenommene KI-Entwürfe ins manuelle Review schicken** nicht ausgeschaltet ist, ins **Manuelle Review** geschickt; ein Entwurf, der weit mehr umgeschrieben hat, als die Quelländerung erfordert, trägt eine Warnung und kommt auch dann dorthin, wenn diese Einstellung aus ist. Änderst du ihn mit dem Stift, wird er stattdessen als deine manuelle Übersetzung gespeichert. Eine angehakte Zeile zeigt ihren Entwurf, egal welche Farbe sie vorher hatte; der Pfeil neben dem Stift legt den Entwurf beiseite und kehrt zum eigenen Vorschlag der Zeile zurück.
* **übernommen** (grau): Die Übersetzung wird unverändert übernommen.
* **aus Import beibehalten** (umrandet): Der Zieleintrag hat bereits eine eigene, abweichende Übersetzung, und die bleibt. Fährst du mit der Maus über den Text, siehst du, dass er aus dem Import stammt. Die Uhr-Schaltfläche neben dem Stift stellt die Zeile auf die Übersetzung der Waise um, mit den neuen Zahlen aktualisiert wie die anderen Zeilen, oder für einen KI-Entwurf offengelassen, wenn das falsch sein könnte.
* **zu prüfen** (gelb): Für diese Sprache kann keine KI laufen (kein KI-Modul ist aktiviert, oder der Eintrag ist als nicht übersetzungsbedürftig markiert), daher wird die Übersetzung der Waise übernommen und als zu prüfen markiert. Ist nur die Pluralform unsicher, steht die neue Zahl schon im Text, und du passt nur die Wörter drumherum an. Das Info-Symbol neben dem Kürzel nennt den Grund, warum eine Zeile geprüft werden sollte.
* **im Import bereits aktualisiert** (umrandet): Der Zieleintrag hat die aktualisierte Übersetzung schon.
* **bearbeitet**: Du hast den Text selbst geändert.

Mit dem Stift in jeder Zeile kannst du den Text vor dem Annehmen ändern, auch eine aus dem Import beibehaltene Übersetzung; `Esc` bricht die Bearbeitung ab, und deine Änderung zählt als manuelle Übersetzung. Angepasster und übernommener Text behält die Kennzeichnung dessen, der ihn geschrieben hat: Eine manuelle Übersetzung bleibt manuell, eine KI-Übersetzung bleibt eine KI-Übersetzung, und eine geprüfte bleibt geprüft. Der Umschalter neben **Übersetzungen** zeigt jede Änderung im Text oder setzt die alte Übersetzung in eine eigene Zeile über die neue; dieser Browser merkt sich deine Wahl. Ist kein KI-Modul aktiviert, sagt ein Hinweis über den Übersetzungen das und verlinkt zur **Globalen Konfiguration**.

* **Zuordnung annehmen** (`Enter`) übernimmt die Vorschläge und entfernt die Waise. Kategorien, Tonfall und weitere Angaben der Waise werden auf den Zieleintrag kopiert, wo dieser keine eigenen hat, und der alte Text bleibt im Verlauf des Zieleintrags, wo du ihn wiederherstellen kannst.
* **Mit KI erstellen** (`R`) macht aus den Zeilen eine Auswahlliste, in der die Zeilen, die KI brauchen, schon angehakt sind. Hake jede andere Zeile mit einer alten Übersetzung an, damit die KI auch sie neu entwirft, selbst eine angepasste oder bearbeitete, und drücke dann **Erstellen** (`R`), um die angehakten Zeilen zu entwerfen, oder **Abbrechen** (`Esc`). **Zuordnung annehmen** wartet so lange. Gespeichert wird erst beim Annehmen, und ein Entwurf verfällt, sobald sich die Waise oder die Texte ändern, aus denen er entstand.
* **Überspringen** (`S`) stellt die Waise zurück. Mit `J` und `K` oder den Pfeiltasten bewegst du dich durch die Warteschlange.
* **Waise löschen** (`Entf`) entfernt die Waise und ihre Übersetzungen nach einer Bestätigung endgültig.
* **Alle Zahlenänderungen annehmen** nimmt die ganze Gruppe „Nur Zahlen geändert“ auf einmal an. Sein Tooltip sagt, wie viele Übersetzungen angepasst werden, wie viele KI-Entwürfe gespeichert werden und wie viele Sprachen zur Prüfung übernommen werden.
* **KI-Entwürfe erstellen** entwirft die Zeilen, die KI brauchen und noch keinen Entwurf haben, für alle Waisen oder nur die angekreuzten.
* **Alle ohne Treffer löschen** löscht nach einer Bestätigung die Gruppe „Kein Treffer“. Noch nicht zugeordnete Waisen sind nie dabei.
* Waisen ankreuzen, um **Auswahl löschen** zu nutzen, oder die Warteschlange **aktualisieren**. Die Schaltflächen oben zeigen nur Symbole; fährst du mit der Maus darüber, erscheint ihr Name.
* **KI-Optionen** legt Modul, Modell und Reasoning-Aufwand für die KI-Entwürfe und KI-Reviews fest, die hier starten. Die Schaltfläche nennt Modul und Modell, die gerade verwendet werden, und deine Wahl bleibt für das Projekt gespeichert. Solange du keine triffst, wird das günstigste KI-Modul verwendet; NARN Freeway wird angeboten, wenn ein kostenloses Modell bereitsteht, und wählt dann für jeden Lauf eines. Das Zahnrad enthält drei Einstellungen: **KI-Review für angepasste Übersetzungen** startet bei jedem Annehmen ein KI-Review der angepassten Übersetzungen, **Text der Waise hat standardmäßig Vorrang** lässt jede aus dem Import beibehaltene Zeile stattdessen mit der Übersetzung der Waise beginnen, und **Angenommene KI-Entwürfe ins manuelle Review schicken** schickt die angenommenen KI-Entwürfe ins **Manuelle Review**. Diese Einstellung ist standardmäßig an und wird pro Projekt in diesem Browser gespeichert.

Die KI behält Formulierung und Tonfall der vorhandenen Übersetzung bei und ändert nur, was der neue Quelltext verlangt. Entwürfe laufen im Hintergrund, erscheinen im Tab **Aktivität** und stehen in ihren Zeilen, sobald sie fertig sind. Sie werden mit der Waise gespeichert, überstehen also ein Neuladen, und nichts erreicht den Zieleintrag, bevor du annimmst. **Entwurf stoppen** beendet die Entwürfe der aktuellen Waise und aller Waisen, die zusammen mit ihr erstellt werden (die Schaltfläche nennt dann ihre Anzahl), und setzt ihre Zeilen zurück; schlagen Entwürfe fehl, sagt eine Meldung, warum.

## Ablauf

1. Die eigene Quell-CSV im Tab **Daten** erneut importieren. Das Importergebnis nennt die Zahl der verwaisten Einträge mit einer kurzen Aufschlüsselung, und **Waisen durchsehen** öffnet diesen Tab. Solange Waisen warten, zeigt der Tab Waisen in der Seitenleiste ihre Anzahl.
2. Mit **Nur Zahlen geändert** beginnen: ein, zwei Zuordnungen ansehen und dann **Alle Zahlenänderungen annehmen** verwenden.
3. **Text geändert** durchgehen: prüfen, ob jede Waise dem richtigen Eintrag zugeordnet ist, falls nicht mit **ändern** korrigieren, dann **Mit KI erstellen**, die Entwürfe prüfen und **Zuordnung annehmen**.
4. Unter **Kein Treffer** mit **ändern** einen Eintrag wählen, wenn es den Text in anderer Form noch gibt, und den Rest mit **Alle ohne Treffer löschen** entfernen.
5. Die angenommenen KI-Entwürfe und die übernommenen Übersetzungen, die als zu prüfen markiert sind, im **Manuellen Review** unter **Aus Waisen** prüfen.

Ist die Warteschlange leer, stimmt jeder importierte Eintrag mit dem aktuellen Projekt überein — nichts ist verwaist.
