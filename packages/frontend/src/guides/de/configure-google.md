# Gemini-Modul

## Übersicht

Das **Gemini**-Modul übersetzt mit den Gemini-Modellen von Google. Es braucht einen Google-AI-Studio-API-Schlüssel, gespeichert im Zugangsdaten-Tresor.

## Schlüssel im Zugangsdaten-Tresor speichern

Zugangsdaten von Anbietern liegen in einem verschlüsselten **Zugangsdaten-Tresor**, nicht in einfachen Konfigurationsdateien. Der Tresor wird einmal pro Sitzung mit einem Passwort entsperrt.

1. **Globale Konfiguration** in der Seitenleiste öffnen.
2. Falls der Tresor noch nicht eingerichtet ist: einrichten — ein Tresor-Passwort wählen (das du in jeder Sitzung wiederverwendest) und entsperren.
3. Unter **Modul aktivieren** **Gemini** auswählen. Fehlt ein erforderlicher Schlüssel, öffnet sich der Tresor-Editor automatisch beim richtigen Schlüssel — andernfalls neben dem Tresor auf **Verwalten** klicken.
4. Den eigenen Schlüssel im Tresor hinzufügen: auf **Schlüssel hinzufügen** klicken, falls kein Feld offen ist, den Schlüssel einfügen, **Gratis-Tarif** oder **Kostenpflichtig** wählen, auf **Hinzufügen** klicken, das **Tresor-Passwort** eingeben und auf **Speichern** klicken.

Zeigt eine Karte später *Tresor gesperrt*, vor dem Übersetzen auf **Tresor entsperren** klicken.

## Modell auswählen

Im Tab **Konfiguration** eines Projekts ein Gemini-Modell (und optional einen Reasoning-Aufwand) auswählen, oder den globalen Standardwert übernehmen lassen. **Routing-Regeln** im Tab Routing entscheiden, welches Modul welche Sprache übernimmt. Thinking-Modelle melden im Verhältnis zu den Zeichen hohe Token-Zahlen, wodurch Kostenschätzungen hoch wirken können.

## Google-API-Schlüssel besorgen

1. [ai.google.dev](https://ai.google.dev) aufrufen und auf **Get API key** klicken, oder direkt zu [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey) gehen.
2. Auf **Create API key** klicken und das eigene Projekt auswählen.
3. Den erzeugten Schlüssel kopieren.
4. Wie oben beschrieben in den Tresor einfügen.
