# Connessione di un agente

## Panoramica

Se lavori con un agente IA, come Claude Code o Codex, puoi connetterlo a NARN. Da quel momento traduce testi, si occupa del tuo glossario e crea progetti per te, e tu revisioni il suo lavoro qui come al solito.

L'agente lavora con il proprio modello di IA. Le chiavi dei provider nella tua [cassaforte](guide:usage-vault) non vengono usate, quindi la cassaforte può restare bloccata.

## Connettere il tuo agente

1. Apri **Connessione di un agente** nella barra laterale e fai clic su **Crea una chiave**.
2. Dai un nome alla chiave e scegli cosa può fare l'agente, in quali progetti e per quanto tempo la chiave è valida.
3. Fai clic su **Crea la chiave**. NARN mostra la chiave solo questa volta.
4. Scegli il tuo programma e segui i passaggi indicati. La chiave è già inserita.
5. Chiedi al tuo agente quali sono i tuoi progetti NARN. La finestra mostra **Connesso** appena arriva la prima richiesta.

Crea una chiave per ogni programma, così potrai eliminarle separatamente.

## Cosa chiedergli

Dillo con parole tue, per esempio:

* “Mostrami i miei progetti NARN e cosa resta da tradurre.”
* “Traduci in francese i testi che mancano nel mio progetto Island Quest.”
* “Controlla le traduzioni in tedesco di Island Quest e correggi gli errori.”
* “Aggiungi i nomi dei miei personaggi al glossario di Island Quest.”

Per ogni testo il tuo agente riceve il contesto che hai annotato e i termini corrispondenti dei [glossari](guide:usage-glossary) attivi. Più informazioni hai inserito lì, migliori saranno le sue traduzioni.

## Cosa può fare l'agente

Può sempre leggere. Il resto lo decidi tu quando crei la chiave:

* **Tradurre testi** — scrivere e correggere traduzioni.
* **Modificare glossario e contesto** — aggiungere termini e annotare ciò che è utile sapere su un testo.
* **Creare progetti e importare testi** — e anche cambiare le impostazioni di un progetto.
* **Approvare traduzioni** — segnare come revisionate le traduzioni di altre persone. I testi scritti da un agente attendono sempre l'approvazione di una persona.

In un progetto che qualcuno condivide con te, il tuo agente non può fare più di quanto puoi fare tu.

## Controllare il suo lavoro

* **Attività** elenca ciò che ogni agente ha salvato, con il nome della sua chiave. **Riporta indietro** rimette i testi com'erano prima, tranne quelli che nel frattempo qualcuno ha modificato o approvato.
* Tutto ciò che ha scritto ti aspetta in **Revisione manuale**.
* La scheda [Backup](guide:usage-backup) contiene una copia del progetto com'era prima che l'agente importasse testi o modificasse il glossario, il contesto o le impostazioni.

## Prolungare ed eliminare una chiave

Una chiave smette di funzionare alla sua scadenza. **Prolunga** le dà più tempo, e il tuo agente continua con la stessa chiave. **Elimina** la disattiva subito.

## Cosa vede il tuo agente

Il tuo agente legge i testi di tutti i progetti a cui la sua chiave dà accesso e li invia all'azienda che gestisce il suo modello. Sono compresi i testi che altre persone scrivono nei progetti condivisi.

<!-- local-only -->

## Sul tuo computer

Solo i programmi sullo stesso computer possono raggiungere la versione locale, quindi anche il tuo agente deve essere in esecuzione lì. Qui la chiave non protegge nulla, perché qualsiasi programma su questo computer può usare NARN anche senza una chiave.

<!-- /local-only -->
