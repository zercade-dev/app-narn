# Modulo Generic AI

## Panoramica

Il modulo **Generic AI** si collega a qualsiasi API compatibile con OpenAI —
un provider ospitato o un server eseguito in locale (ad es. Ollama, LM
Studio, vLLM). La sua chiave è conservata nella cassaforte delle credenziali.

**La chiave API è facoltativa.** Conta solo per gli endpoint che richiedono l'autenticazione (la maggior parte dei provider cloud a pagamento). Un server locale come Ollama o LM Studio non ha bisogno di una chiave.

## Aggiungi la tua chiave alla cassaforte delle credenziali

Le credenziali dei provider risiedono in una **cassaforte delle credenziali**
cifrata, non in una configurazione in chiaro. Sblocchi la cassaforte una
volta per sessione con una password.

1. Apri **Configurazione globale** dalla barra laterale.
2. Se non hai ancora configurato la cassaforte, creala: scegli una password della cassaforte (la riuserai a ogni sessione) e sbloccala.
3. In **Attiva un modulo**, seleziona **Generic AI**. Quando manca una chiave richiesta, l'editor della cassaforte si apre automaticamente sulla chiave giusta — altrimenti fai clic su **Gestisci** accanto alla tua cassaforte. Se non ti serve una chiave, chiudilo e basta.
4. Se il tuo endpoint richiede una chiave, aggiungila nella cassaforte: scegli **Avanzata**, fai clic su **Aggiungi chiave** se non c'è nessun campo aperto, incolla la tua chiave, fai clic su **Aggiungi**, inserisci la tua **password della cassaforte** e fai clic su **Salva**.

## Usa più endpoint con le istanze

Generic AI supporta le **istanze denominate**, quindi puoi registrare più endpoint (per esempio un provider cloud e un server locale) fianco a fianco. Una volta configurato Generic AI, sceglilo di nuovo nell'elenco **Attiva un modulo** di Configurazione globale (contrassegnato da *aggiungi un'altra*), oppure fai clic su **Aggiungi un'istanza** (+) nella sua scheda. Nel campo **Chiave** scegli quale chiave usa un'istanza. Se un endpoint richiede una chiave diversa dal primo, scegli lì **Aggiungi una nuova chiave**. Altrimenti l'istanza usa la tua chiave **Default**.

## Scegli endpoint e modello

Imposta l'URL di base e il modello per il modulo (o per ogni istanza) nelle
sue impostazioni di Configurazione globale, poi scegli il modello per
singolo progetto nella scheda **Configurazione**. Le **regole di routing**
nella scheda Routing decidono quale modulo o istanza gestisce ciascuna
lingua.

## Ottieni le credenziali

Per un **server locale** (Ollama, LM Studio, vLLM), non serve alcun account o chiave — solo l'URL di base (ad es. `http://localhost:11434/v1`).

Se NARN gira in **Docker**, `localhost` è il container e non il tuo computer. Usa invece `http://host.docker.internal:11434/v1` e attiva **Allow insecure HTTP**. Consulta [Uso di Docker](guide:usage-docker) per i dettagli, anche per Linux.

Per un **provider a pagamento**, i passaggi dipendono dal provider: crea un
account, ottieni l'URL di base dell'API e la chiave, e verifica che
l'endpoint parli il formato chat-completions di OpenAI prima di inserire la
chiave nella cassaforte.
