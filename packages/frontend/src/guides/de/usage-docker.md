# Docker-Nutzung

## Übersicht

Die App wird als Docker-Image plus einer `docker-compose.yml` ausgeliefert, die **zwei Dienste** startet: die `app` (die API und die gebaute Oberfläche über einen einzigen Port ausliefert) und eine **erforderliche** `postgres`-Datenbank. Die Speicherung erfolgt durchgehend über Postgres, daher startet der Server ohne sie nicht. Standardmäßig lädt `docker compose up` das veröffentlichte `:main`-Image (`ghcr.io/zercade-dev/narn:main`) von GHCR und startet daneben ein offizielles Postgres 17.

Arbeitest du mit einem KI-Agenten wie Claude Code oder Codex? Er kann NARN für dich installieren. Was du ihm dafür sagst, steht im Guide [Agent verbinden](guide:usage-connect-agent).

## Voraussetzungen

* **Docker** und **Docker Compose** installiert.
* Das App-Image ist nur für **amd64** gebaut. Auf Apple Silicon läuft es trotzdem — Docker führt es per Emulation aus.
* Das Image ist öffentlich, eine Anmeldung ist also nicht nötig. Wird der Download mit „denied“ abgelehnt, ist eine alte Anmeldung im Weg: `docker logout ghcr.io` ausführen und es noch einmal versuchen.

## Ausführen

Im Ordner, der `docker-compose.yml` enthält — eine [heruntergeladene Kopie](https://github.com/zercade-dev/app-narn/blob/main/docker-compose.yml) dieser einen Datei genügt, oder die oberste Ebene der NARN-Quellen:

```
docker compose up
```

Compose startet zuerst Postgres, wartet auf dessen Healthcheck und startet dann die App. Sobald die App bereit ist, unter `http://localhost:3001` öffnen.

Der Stack verwendet zwei benannte Volumes, damit die Daten Neustarts überstehen:

* **`translator-db`** — das Postgres-Datenverzeichnis, in dem die eigenen **Projekte** und das **Translation Memory** liegen.
* **`translator-data`** — die lokale Tresor-Datei sowie projektbezogene Backups und Auto-Snapshots.

Postgres veröffentlicht keinen Host-Port und sitzt in einem internen Docker-Netzwerk, ist also nur für den App-Container erreichbar.

## Aktualisieren

Im selben Ordner:

```
docker compose pull
docker compose up
```

Der erste Befehl lädt die neueste Version herunter, der zweite startet sie. Deine Projekte bleiben erhalten.

## Den Host-Port ändern

Der Container lauscht innerhalb von Docker immer auf Port **3001**. Die Compose-Datei bildet ihn auf denselben Port auf dem eigenen Rechner ab:

```
ports:
  - "127.0.0.1:3001:3001"
```

Ist Port 3001 bereits belegt, die **linke (Host-)Seite** der Zuordnung ändern — den Teil vor dem zweiten Doppelpunkt. Um zum Beispiel auf Port 8000 auszuliefern:

```
ports:
  - "127.0.0.1:8000:3001"
```

Danach ist die App unter `http://localhost:8000` erreichbar.

Die Umgebungsvariablen `HOST` und `PORT` **nicht** ändern — die sind container-intern (der Server bindet innerhalb des Containers an `0.0.0.0:3001`, damit Docker dorthin weiterleiten kann). Nur die Host-Seite der `ports`-Zuordnung bestimmt die Adresse auf dem eigenen Rechner.

Das Präfix `127.0.0.1:` hält die App an Loopback gebunden und bewahrt damit die lokale Single-User-Ausrichtung. So belassen, sofern es keinen bewussten Grund gibt, die App nach außen zugänglich zu machen.

## Ein KI-Modell auf dem eigenen Rechner verwenden

Innerhalb von Docker ist `localhost` der Container und nicht der eigene Rechner. Für ein Modell, das auf dem eigenen Rechner läuft (zum Beispiel mit Ollama), zwei Einstellungen des Moduls **Generic AI** ändern:

* **Base URL** auf `http://host.docker.internal:11434/v1` setzen (LM Studio verwendet normalerweise Port 1234 statt 11434).
* **Allow insecure HTTP** einschalten.

Unter **Linux** ist zusätzlich zweierlei nötig:

* Die `docker-compose.yml` enthält diese beiden Zeilen im Dienst `app`, zwischen `networks` und `environment`. Fehlen sie in einer älteren Kopie, die Zeilen ergänzen und `docker compose up -d` ausführen:

```
    extra_hosts:
      - 'host.docker.internal:host-gateway'
```

* Der KI-Server nimmt Verbindungen von Docker an, nicht nur von `localhost`. Bei Ollama dafür `OLLAMA_HOST=0.0.0.0` im Systemdienst setzen und ihn neu starten ([Anleitung von Ollama](https://docs.ollama.com/faq)). Bei LM Studio **Serve on Local Network** einschalten.

Läuft auf dem eigenen Rechner eine Firewall, muss sie Verbindungen von Docker zum Port des KI-Servers zulassen. Ohne Firewall können auch andere Geräte im Netzwerk den KI-Server erreichen.
