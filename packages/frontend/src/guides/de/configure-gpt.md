# OpenAI-Modul

## Übersicht

Das **OpenAI**-Modul übersetzt mit den Modellen von OpenAI. Es braucht einen OpenAI-API-Schlüssel, gespeichert im Zugangsdaten-Tresor.

## Schlüssel im Zugangsdaten-Tresor speichern

Zugangsdaten von Anbietern liegen in einem verschlüsselten **Zugangsdaten-Tresor**, nicht in einfachen Konfigurationsdateien. Der Tresor wird einmal pro Sitzung mit einem Passwort entsperrt.

1. **Globale Konfiguration** in der Seitenleiste öffnen.
2. Falls der Tresor noch nicht eingerichtet ist: einrichten — ein Tresor-Passwort wählen (das du in jeder Sitzung wiederverwendest) und entsperren.
3. Unter **Modul aktivieren** **OpenAI** auswählen. Fehlt ein erforderlicher Schlüssel, öffnet sich der Tresor-Editor automatisch beim richtigen Schlüssel — andernfalls neben dem Tresor auf **Verwalten** klicken.
4. Den eigenen Schlüssel im Tresor hinzufügen: auf **Schlüssel hinzufügen** klicken, falls kein Feld offen ist, den Schlüssel einfügen, auf **Hinzufügen** klicken, das **Tresor-Passwort** eingeben und auf **Speichern** klicken.

Zeigt eine Karte später *Tresor gesperrt*, vor dem Übersetzen auf **Tresor entsperren** klicken.

## Modell auswählen

Im Tab **Konfiguration** eines Projekts ein GPT-Modell (und optional einen Reasoning-Aufwand) auswählen, oder den globalen Standardwert übernehmen lassen. **Routing-Regeln** im Tab Routing entscheiden, welches Modul welche Sprache übernimmt.

## OpenAI-API-Schlüssel besorgen

1. [platform.openai.com/account/api-keys](https://platform.openai.com/account/api-keys) aufrufen.
2. Registrieren oder anmelden.
3. Auf **Create new secret key** klicken.
4. Den Schlüssel kopieren (er wird nur einmal angezeigt).
5. Wie oben beschrieben in den Tresor einfügen.
