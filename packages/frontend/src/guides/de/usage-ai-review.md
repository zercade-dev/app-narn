# KI-Review

## Übersicht

Über die automatischen LQA-Prüfungen hinaus kann die App ein KI-Modell zum Prüfen der Inhalte einsetzen. Es gibt zwei KI-Review-Tabs und eine manuelle Prüfwarteschlange. Jedes KI-Review braucht einen entsperrten Zugangsdaten-Tresor und einen KI-Anbieter, der Reviews durchführen kann (DeepL kann das nicht). Im **einfachen Modus** wird er beim Einrichten des Anbieters aktiviert, im **erweiterten Modus** in der **Globalen Konfiguration**.

## Übersetzungs-KI-Review

Im Tab **Übersetzungs-KI-Review** bewertet ein KI-Richter abgeschlossene Übersetzungen nach **Genauigkeit, Sprachfluss, Terminologie und Tonfall**.

* Auf **Letzten Durchlauf bewerten** klicken, um den zuletzt abgeschlossenen Übersetzungsdurchlauf zu bewerten (oder ein Review aus einem bestimmten Durchlauf im Tab **Aktivität** starten).
* Die markierten Ergebnisse durchgehen; jedes Urteil zeigt den Quelltext, die Übersetzung, eine **Punktzahl** und oft einen **Vorschlag**.
* Einen Vorschlag **anwenden**, um die Übersetzung zu ersetzen, oder mit **Alle Vorschläge anwenden** alle auf einmal übernehmen. Eine Warnung erscheint, wenn ein Vorschlag Tags, Platzhalter oder Zeilenumbrüche verlieren würde.

## Warnungen mit KI prüfen

Auch eine richtige Übersetzung kann eine Warnung bekommen, zum Beispiel wenn sie eine Zahl als Wort schreibt. Klickst du unter den Warnungen einer Übersetzung auf **Mit KI prüfen**, sagt dir eine KI, ob sie stimmen.

* **Nur dieser Text** prüft einen einzelnen Text. **Gesamte Übersetzung** bewertet jede Übersetzung und prüft dabei auch alle Warnungen.
* Das Modul auswählen, und bei einem eigenen KI-Anbieter auch das Modell. Dann auf **Prüfen** klicken. Vorher wird nichts gesendet. Genutzt wird dein eigener KI-Anbieter oder NARN Freeway, und die Prüfung zählt wie jedes KI-Review zu dessen Limits.
* Die Antwort steht im Tab **Übersetzungs-KI-Review**: **Fehlalarm** oder **Berechtigte Warnung**, mit Begründung. Findet die KI einen Fehler, schlägt sie eine Korrektur vor. Auch ohne Fehler kann sie eine Version anbieten, die keine Warnung auslöst.
* Die KI gibt nur ihre Meinung ab. Sie ignoriert nie selbst eine Warnung und ändert nie selbst einen Text, das machst du mit **Ignorieren** oder **Vorschlag anwenden**.
* Eine Antwort gilt nur für den Text, den die KI gesehen hat. Wird der Text geändert, bleibt die alte Antwort lesbar.

Nur der Projektinhaber sieht den Button, und nicht auf dem Handy. Bei Fehlern, die eine Übersetzung blockieren, und beim Pseudo Test gibt es ihn nicht. Hat der Text ungespeicherte Änderungen, zuerst speichern.

## Quelltext-KI-Review

Der Tab **Quelltext-KI-Review** prüft den **Quelltext selbst** — er ist rein berichtend und ändert nie Übersetzungen.

1. Die auszuführenden Prüfungen wählen: **Tippfehler**, **Grammatik**, **Terminologie**, **Klarheit** und **bedenkliche** Inhalte.
2. **Modul** und **Modell** wählen, optional die **Antwortsprache** für die Befunde.
3. Auf **Review starten** klicken. Es läuft im Hintergrund — den Fortschritt im Tab **Aktivität** verfolgen.
4. Jeden Befund prüfen und **bestätigen** oder **ignorieren**; ein vorgeschlagener Quelltext lässt sich kopieren.

## Manuelles Review

Der Tab **Manuelles Review** ist eine menschliche Prüfwarteschlange. Übersetzungen, die als **zu prüfen** (oder **zurückgestellt**) markiert sind, erscheinen hier; dort lassen sie sich **freigeben**, **bearbeiten**, **zurückstellen**, **neu übersetzen** oder als Referenz eine **Rückübersetzung** in den Quelltext anfordern. Tastenkürzel beschleunigen die Arbeit: `↑`/`↓` zum Navigieren, `a` zum Freigeben, `e` zum Bearbeiten. Drei Ansichten schalten die Warteschlange um: **Zu prüfen**, **Aus Waisen** (Übersetzungen, die aus dem Tab **Waisen** stammen; sie stehen auch unter **Zu prüfen**) und **Zurückgestellt**.
