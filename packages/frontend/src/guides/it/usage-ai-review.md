# Revisione IA

## Panoramica

Oltre ai controlli LQA automatici, l'app può usare un modello IA per
revisionare i tuoi contenuti. Ci sono due schede di revisione IA più una coda
di revisione manuale. Ogni revisione IA richiede la cassaforte delle
credenziali sbloccata e un provider di IA in grado di revisionare (DeepL non
lo è). In **modalità Semplice** il provider si attiva quando lo configuri,
in **modalità Avanzata** si attiva in **Configurazione globale**.

## Revisione IA traduzioni

La scheda **Revisione IA traduzioni** fa valutare da un'IA le traduzioni
completate in base ad **accuratezza, fluidità, terminologia e tono**.

- Fai clic su **Revisiona l'ultima esecuzione** per far valutare l'ultima
  esecuzione di traduzione completata (oppure avvia una revisione da
  un'esecuzione specifica nella scheda **Attività**).
- Scorri i risultati contrassegnati; ogni verdetto mostra l'origine, la
  traduzione, un **punteggio** e spesso un **suggerimento**.
- **Applica** un suggerimento per sostituire la traduzione, oppure
  **Applica tutti i suggerimenti** per applicarli tutti in un solo
  passaggio. Un avviso compare se un suggerimento eliminerebbe tag,
  segnaposto o interruzioni di riga.

## Controllo degli avvisi con l'IA

Anche una traduzione corretta può ricevere un avviso, per esempio quando scrive un numero in lettere. Con **Controlla con l'IA**, sotto gli avvisi di una traduzione, un'IA ti dice se sono fondati.

- **Solo questo testo** controlla un solo testo. **Tutta la traduzione** revisiona tutte le traduzioni e controlla anche tutti i loro avvisi.
- Scegli il modulo e, se usi il tuo provider di IA, anche il modello. Poi fai clic su **Controlla**. Prima non viene inviato nulla. Il controllo usa il tuo provider di IA o NARN Freeway e rientra nei suoi limiti, come ogni revisione IA.
- La risposta è nella scheda **Revisione IA traduzioni**: **Falso allarme** o **Avviso fondato**, con il motivo. Se l'IA trova un errore, suggerisce una correzione. Anche senza errori può proporre una versione che non ha avvisi.
- L'IA dà solo la sua opinione. Non ignora mai un avviso e non modifica mai un testo da sola: lo fai tu con **Ignora** o **Applica il suggerimento**.
- Una risposta vale solo per il testo che l'IA ha visto. Se modifichi il testo, puoi ancora leggere la vecchia risposta.

Solo il proprietario del progetto vede il pulsante, e non da telefono. Non compare per gli errori che bloccano una traduzione né per Pseudo Test. Se il testo ha modifiche non salvate, salvalo prima.

## Revisione IA origine

La scheda **Revisione IA origine** controlla **il testo di origine
stesso** — è solo informativa e non modifica mai le traduzioni.

1. Scegli i controlli da eseguire: **refuso**, **grammatica**,
   **terminologia**, **chiarezza** e **contenuti a rischio**.
2. Scegli il **modulo** e il **modello**, ed eventualmente la **lingua
   della risposta** per i rilievi.
3. Fai clic su **Avvia la revisione**. Viene eseguita in background — segui
   l'avanzamento nella scheda **Attività**.
4. Revisiona ogni rilievo e **Approva** o **Ignora**; una riscrittura
   dell'origine suggerita può essere copiata.

## Revisione manuale

La scheda **Revisione manuale** è una coda di revisione umana. Le
traduzioni contrassegnate come **Da revisionare** (o **Contrassegnate**)
compaiono qui, dove puoi **Approva**, **Modifica**, **Contrassegna**,
**Ritraduci** oppure richiedere una **retrotraduzione** verso l'origine
come riferimento. Le scorciatoie da tastiera velocizzano il lavoro: `↑`/`↓`
per spostarti, `a` per approvare, `e` per modificare. Tre viste cambiano la coda: **Da revisionare**, **Dalle orfane** (le traduzioni che arrivano dalla scheda **Orfane**; compaiono anche in **Da revisionare**) e **Contrassegnate**.
