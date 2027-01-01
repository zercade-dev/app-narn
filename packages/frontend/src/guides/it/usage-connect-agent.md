# Connessione di un agente

## Panoramica

Se lavori con un agente IA, come Claude Code o Codex, puoi connetterlo a NARN. Da quel momento importa e traduce testi, si occupa del tuo glossario e crea progetti per te, e tu revisioni il suo lavoro come al solito.

L'agente lavora con il proprio modello di IA. Le chiavi dei provider nella tua [cassaforte](guide:usage-vault) non vengono usate, quindi la cassaforte può restare bloccata.

Decidi tu chi traduce. Può farlo il tuo agente, oppure traduci tu in NARN e il tuo agente tiene aggiornati solo i testi di origine. Sono giusti entrambi i modi, vedi più avanti **Due modi di tradurre**.

Il tuo agente lavora nella versione locale di NARN, sul tuo computer. Se i tuoi progetti sono nella versione web, tutti possono continuare a lavorare lì: la versione locale tiene una copia di ciascun progetto e la mantiene sincronizzata.

## Connettere il tuo agente

Il tuo agente può fare gran parte del lavoro per te. Digli:

“Leggi https://raw.githubusercontent.com/zercade-dev/app-narn/main/AGENT-SETUP.md e configura NARN per me passo dopo passo.”

Installerà NARN, si connetterà e ti dirà che cosa devi fare tu. Se preferisci fare da te:

1. Installa NARN sul computer su cui usi il tuo agente. La guida [Uso di Docker](guide:usage-docker) spiega come fare.
2. Aprilo e scegli **Connessione di un agente** nella barra laterale.
3. In **Configurazione del tuo agente**, scegli il tuo programma e segui i passaggi indicati. Per questo non serve nessuna chiave.
4. Chiedi al tuo agente quali sono i tuoi progetti NARN.

## Progetti della versione web

1. Nella versione web, apri **Connessione di un agente** e fai clic su **Crea una chiave**.
2. Dai un nome alla chiave e scegli cosa permette, in quali progetti e per quanto tempo è valida.
3. Fai clic su **Crea la chiave** e copia il link. NARN lo mostra solo questa volta.
4. Nel NARN sul tuo computer, apri **Connessione di un agente**, incolla il link in **Progetti della versione web** e fai clic su **Connetti**.

Ora il tuo agente trova anche questi progetti e ottiene una copia di ciascuno appena inizia a lavorarci. Con **Ottieni una copia** puoi farlo anche tu.

Crea una chiave per ogni computer, così potrai eliminarle separatamente.

## Cosa permette una chiave

Permette sempre di leggere. Il resto lo decidi tu quando la crei:

* **Tradurre testi**: scrivere e correggere traduzioni.
* **Modificare glossario e contesto**: aggiungere termini e annotare ciò che è utile sapere su un testo.
* **Creare progetti e importare testi**: anche cambiare le impostazioni di un progetto.
* **Approvare traduzioni**: per i testi che revisioni sul tuo computer. Gli strumenti di NARN non permettono mai a un agente di approvare ciò che ha scritto un agente.

In un progetto che qualcuno condivide con te, una chiave non permette di fare più di quanto puoi fare tu.

Una chiave smette di funzionare alla sua scadenza. **Prolunga** le dà più tempo, e sul tuo computer non cambia nulla. **Elimina** la disattiva subito.

## Come funziona la sincronizzazione

* Le traduzioni fatte sul tuo computer arrivano nella versione web dopo pochi secondi. NARN riceve anche ciò che gli altri hanno modificato lì.
* In una copia puoi modificare le traduzioni. Il glossario, il contesto e le impostazioni si possono modificare solo nella versione web. Il tuo agente può farlo per te, se la chiave lo permette.
* Anche senza connessione puoi continuare a lavorare. NARN invia tutto appena può.
* **Interrompi la sincronizzazione** ti permette di eliminare la copia o di mantenerla come progetto indipendente.

## Quando qualcun altro modifica la stessa traduzione

Può succedere che qualcuno modifichi una traduzione nella versione web mentre tu o il tuo agente la modificate sul tuo computer. Nessuna delle due va persa: per ora vale quella della versione web, e la tua viene conservata a parte come conflitto.

* La riga sopra il progetto ti dice quanti conflitti ci sono. Fai clic sul numero per vedere entrambe le traduzioni, chi ha modificato quella della versione web e quando. Poi scegli quale tenere.
* Puoi risolvere i conflitti anche con l'aiuto del tuo agente. Te li mostra e fa ciò che decidi tu.

## Due modi di tradurre

Sono giusti entrambi. Scegli quello che fa per te o usali tutti e due, per esempio per lingue diverse.

### Il tuo agente traduce

Chiedigli le traduzioni. Il tuo agente usa il proprio modello di IA, il contesto che hai annotato e i tuoi glossari, e tu revisioni il risultato.

### Tu traduci in NARN

Il tuo agente tiene aggiornati solo i testi di origine. Chiedigli di importare i testi nuovi e modificati, poi traducili tu:

* **Con un provider che hai configurato**: apri **Traduzioni**, seleziona i testi e fai clic su **Traduci la selezione**. In un progetto nuovo traduce NARN Freeway, con le tue chiavi del piano gratuito. Per usare un altro provider, fai clic su **Cambia** nella finestra che si apre. In modalità **Avanzata** lo scegli nella scheda [Routing](guide:usage-routing). Il tuo agente non può usare questi provider, quindi la traduzione la avvii tu.
* **Con altre persone**: [condividi il progetto](guide:usage-share-project) nella versione web e scegli le lingue che ognuna può modificare.
* **A mano**: apri **Traduzioni**, fai clic su una cella, scrivi il testo e salvalo.

Quando hai finito, dillo al tuo agente. Recupererà le traduzioni, le controllerà se vuoi e le salverà in un file per il gioco.

Se il progetto è nella versione web, puoi tradurre anche lì. Per l'importazione, la chiave dell'agente deve avere il permesso **Creare progetti e importare testi**.

## Cosa chiedergli

Dillo con parole tue, per esempio:

* “Mostrami i miei progetti NARN e cosa resta da tradurre.”
* “Traduci in francese i testi che mancano nel mio progetto Island Quest.”
* “Importa texts.csv in Island Quest. I testi nuovi li traduco io.”
* “Controlla le traduzioni in tedesco di Island Quest e correggi gli errori.”
* “Aggiungi i nomi dei miei personaggi al glossario di Island Quest.”
* “Ci sono conflitti in Island Quest? Mostrami entrambe le traduzioni.”

Per ogni testo il tuo agente riceve il contesto che hai annotato e i termini corrispondenti dei [glossari](guide:usage-glossary) attivi. Più informazioni hai inserito lì, migliori saranno le sue traduzioni.

## Controllare il suo lavoro

* **Attività** elenca ciò che ogni agente ha fatto. **Riporta indietro** rimette i testi com'erano prima e ritira le sue approvazioni, tranne per i testi che nel frattempo qualcuno ha modificato o approvato.
* Tutto ciò che ha scritto ti aspetta in **Revisione manuale**, sul tuo computer e nella versione web. Se la scheda non c'è, passa prima alla modalità **Avanzata**.
* Nella versione web, la campanella ti avvisa quando il tuo agente ha sincronizzato un progetto e quando qualcuno ha usato la tua chiave per ottenere una copia di un progetto.
* Prima che un agente importi testi o modifichi il glossario, il contesto o le impostazioni, NARN crea un [backup](guide:usage-backup). I backup di un progetto della versione web si trovano nella versione web.

## Condividere un progetto che è solo sul tuo computer

Gli altri possono aprire solo i progetti della versione web. Quindi devi prima portare lì il tuo progetto:

1. Sul tuo computer, apri la scheda **Backup** del progetto, fai clic su **Crea un backup** e scaricalo. NARN ti chiede la password della tua [cassaforte](guide:usage-vault). Se non hai ancora una password, scegline una.
2. Nella versione web, apri la scheda **Backup**, scegli il file in **Ripristino da un backup** e fai clic su **Ripristina**. Se la sezione non c'è, passa prima alla modalità **Avanzata**. Lì puoi [condividere il progetto](guide:usage-share-project).
3. Sul tuo computer, fai clic su **Ottieni una copia** accanto al progetto, in **Connessione di un agente**.

Da quel momento in poi, lavora sulla copia. Accanto al suo nome c'è una piccola nuvola. Il tuo vecchio progetto c'è ancora, con lo stesso nome. Eliminalo se non ti serve più.

## Cosa vede il tuo agente

Il tuo agente può leggere i testi di tutti i progetti che sono nel NARN sul tuo computer e di quelli a cui la tua chiave dà accesso nella versione web. Invia ciò che legge all'azienda che gestisce il suo modello. Sono compresi i testi che altre persone scrivono nei progetti condivisi. Se un testo è in conflitto, viene a sapere anche chi l'ha modificato nella versione web e quando.
