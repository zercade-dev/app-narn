# Generic-AI-Modul

## Übersicht

Das **Generic-AI**-Modul verbindet sich mit jeder OpenAI-kompatiblen API — einem gehosteten Anbieter oder einem lokal laufenden Server (z. B. Ollama, LM Studio, vLLM). Sein Schlüssel liegt im Zugangsdaten-Tresor.

**Der API-Schlüssel ist optional.** Er ist nur für Endpunkte relevant, die eine Authentifizierung verlangen (die meisten kostenpflichtigen Cloud-Anbieter). Ein lokaler Server wie Ollama oder LM Studio braucht keinen Schlüssel.

## Schlüssel im Zugangsdaten-Tresor speichern

Zugangsdaten von Anbietern liegen in einem verschlüsselten **Zugangsdaten-Tresor**, nicht in einfachen Konfigurationsdateien. Der Tresor wird einmal pro Sitzung mit einem Passwort entsperrt.

1. **Globale Konfiguration** in der Seitenleiste öffnen.
2. Falls der Tresor noch nicht eingerichtet ist: einrichten — ein Tresor-Passwort wählen (das du in jeder Sitzung wiederverwendest) und entsperren.
3. Unter **Modul aktivieren** **Generic AI** auswählen. Fehlt ein erforderlicher Schlüssel, öffnet sich der Tresor-Editor automatisch beim richtigen Schlüssel — andernfalls neben dem Tresor auf **Verwalten** klicken. Wird kein Schlüssel gebraucht, den Editor einfach schließen.
4. Braucht der Endpunkt einen Schlüssel, ihn im Tresor hinzufügen: **Erweitert** wählen, auf **Schlüssel hinzufügen** klicken, falls kein Feld offen ist, den Schlüssel einfügen, auf **Hinzufügen** klicken, das **Tresor-Passwort** eingeben und auf **Speichern** klicken.

## Mehrere Endpunkte mit Instanzen betreiben

Generic AI unterstützt **benannte Instanzen**, sodass sich mehrere Endpunkte (zum Beispiel ein Cloud-Anbieter und ein lokaler Server) nebeneinander registrieren lassen. Ist Generic AI eingerichtet, es in der Globalen Konfiguration erneut in der Liste **Modul aktivieren** wählen (markiert mit *weitere hinzufügen*) oder auf seiner Karte **Instanz hinzufügen** (+) anklicken. Im Feld **Schlüssel** wählst du, welchen Schlüssel eine Instanz nutzt. Braucht ein Endpunkt einen anderen Schlüssel als der erste, wähle dort **Neuen Schlüssel hinzufügen**. Sonst nutzt die Instanz deinen Schlüssel **Default**.

## Endpunkt und Modell wählen

Basis-URL und Modell für das Modul (oder jede Instanz) in dessen Einstellungen der Globalen Konfiguration festlegen, dann das Modell je Projekt im Tab **Konfiguration** auswählen. **Routing-Regeln** im Tab Routing entscheiden, welches Modul oder welche Instanz welche Sprache übernimmt.

## Zugangsdaten besorgen

Für einen **lokalen Server** (Ollama, LM Studio, vLLM) ist kein Konto und kein Schlüssel nötig — nur die Basis-URL (z. B. `http://localhost:11434/v1`).

Läuft NARN in **Docker**, ist `localhost` der Container und nicht der eigene Rechner. Stattdessen `http://host.docker.internal:11434/v1` verwenden und **Allow insecure HTTP** einschalten. Einzelheiten, auch für Linux, stehen unter [Docker-Nutzung](guide:usage-docker).

Für einen **kostenpflichtigen Anbieter** hängen die Schritte vom jeweiligen Anbieter ab: ein Konto anlegen, die API-Basis-URL und den Schlüssel beschaffen, und bestätigen, dass der Endpunkt das OpenAI-Chat-Completions-Format spricht, bevor der Schlüssel im Tresor eingetragen wird.
