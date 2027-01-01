# Uso di Docker

## Panoramica

L'app viene distribuita come immagine Docker più un `docker-compose.yml` che avvia **due servizi**: l'`app` (che serve sia l'API sia l'interfaccia compilata su un'unica porta) e un database `postgres` **obbligatorio**. La persistenza è basata su Postgres ovunque, quindi il server non si avvia senza di esso. Per impostazione predefinita `docker compose up` scarica l'immagine pubblicata `:main` (`ghcr.io/zercade-dev/narn:main`) da GHCR e avvia accanto a essa un Postgres 17 ufficiale.

Usi un agente IA, come Claude Code o Codex? Può installare NARN per te. La guida [Connessione di un agente](guide:usage-connect-agent) spiega che cosa dirgli.

## Prerequisiti

* **Docker** e **Docker Compose** installati.
* L'immagine dell'app è compilata solo per **amd64**. Su Apple Silicon funziona comunque — Docker la esegue tramite emulazione.
* L'immagine è pubblica, quindi non serve accedere. Se il download viene rifiutato con “denied”, la causa è un vecchio accesso: esegui `docker logout ghcr.io` e riprova.

## Avvio

Dalla cartella che contiene `docker-compose.yml` — basta una [copia scaricata](https://github.com/zercade-dev/app-narn/blob/main/docker-compose.yml) di quel solo file, oppure il livello superiore dei sorgenti di NARN:

```
docker compose up
```

Compose avvia prima Postgres, attende il suo healthcheck, poi avvia l'app. Quando l'app è pronta, aprila su `http://localhost:3001`.

Lo stack usa due volumi denominati, così i tuoi dati sopravvivono ai riavvii:

* **`translator-db`** — la directory dei dati di Postgres, dove vivono i tuoi **progetti** e la **memoria di traduzione**.
* **`translator-data`** — il file della cassaforte locale più i backup per progetto e le istantanee automatiche.

Postgres non pubblica alcuna porta host e si trova su una rete Docker interna, quindi è raggiungibile solo dal container dell'app.

## Aggiornamento

Dalla stessa cartella:

```
docker compose pull
docker compose up
```

Il primo comando scarica la versione più recente, il secondo la avvia. I tuoi progetti restano intatti.

## Cambiare la porta host

Il container ascolta sempre sulla porta **3001** all'interno di Docker. Il file compose la mappa sulla stessa porta della tua macchina:

```
ports:
  - "127.0.0.1:3001:3001"
```

Se la porta 3001 è già in uso, cambia il lato **sinistro (host)** della mappatura — la parte prima del secondo due punti. Per esempio, per servire sulla porta 8000:

```
ports:
  - "127.0.0.1:8000:3001"
```

A quel punto l'app è raggiungibile su `http://localhost:8000`.

**Non** modificare le variabili d'ambiente `HOST` o `PORT` — sono interne al container (il server si aggancia a `0.0.0.0:3001` all'interno del container, così Docker può inoltrarvi il traffico). Solo il lato host della mappatura `ports` controlla l'indirizzo sulla tua macchina.

Il prefisso `127.0.0.1:` mantiene l'app agganciata al loopback, preservando la sua natura locale e a singolo utente. Lascialo invariato a meno che tu non abbia un motivo deliberato per esporre l'app.

## Usare un modello di IA sul tuo computer

Dentro Docker, `localhost` è il container e non il tuo computer. Per usare un modello che gira sul tuo computer (ad esempio con Ollama), cambia due impostazioni del modulo **Generic AI**:

- Imposta **Base URL** su `http://host.docker.internal:11434/v1` (LM Studio usa di solito la porta 1234 invece di 11434).
- Attiva **Allow insecure HTTP**.

Su **Linux** servono altre due cose:

- Il tuo `docker-compose.yml` contiene queste due righe nel servizio `app`, tra `networks` e `environment`. Se la tua copia è più vecchia, aggiungile ed esegui `docker compose up -d`:

```
    extra_hosts:
      - 'host.docker.internal:host-gateway'
```

- Il tuo server di IA accetta connessioni da Docker, non solo da `localhost`. Per Ollama, imposta `OLLAMA_HOST=0.0.0.0` nel suo servizio di sistema e riavvialo ([Ollama spiega come fare](https://docs.ollama.com/faq)). Per LM Studio, attiva **Serve on Local Network**.

Se sul tuo computer è attivo un firewall, deve consentire le connessioni da Docker alla porta del server di IA. Senza firewall, anche gli altri dispositivi della tua rete possono raggiungere il server di IA.
