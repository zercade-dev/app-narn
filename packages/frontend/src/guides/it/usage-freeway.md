# NARN Freeway

## Panoramica

**NARN Freeway** è un pool condiviso di modelli IA su piano gratuito a cui l'app instrada il lavoro automaticamente — senza carta di credito. Le chiavi dei provider restano le tue; quello che aggiunge Freeway è la contabilità. Tiene traccia di quanta quota gratuita resta a ciascun provider, sceglie un modello per ogni lotto e passa a un altro quando uno è limitato in frequenza o esaurito per la giornata.

Punta il routing su Freeway e non sceglierai mai più un modello: per il lavoro Freeway non esiste impostazione di modello né di livello di ragionamento, perché la scelta viene fatta lotto per lotto, lingua per lingua, tra ciò che il pool riesce a servire in quel momento.

## Come attivarlo

Un progetto appena creato, ancora senza regole di routing, offre il pulsante **Affida tutto a NARN Freeway** nella scheda [Routing](guide:usage-routing) — un clic crea una regola generale che punta al pool gratuito. Anche senza quel clic, un progetto senza alcuna regola viene tradotto tramite Freeway finché non scegli un provider.

Altrimenti scegli **NARN Freeway** come qualsiasi altro provider: nel selettore semplice della scheda Routing per mandargli l'intero progetto, oppure come modulo di una singola regola in **Avanzata** per usarlo su alcune lingue e un provider a pagamento su altre.

Prima servono due cose: almeno un provider gratuito deve avere nella [cassaforte delle credenziali](guide:usage-vault) una chiave che Freeway può usare, e la cassaforte deve essere sbloccata — finché è bloccata, ogni provider Freeway risulta senza chiave.

## Quali provider usa

Freeway attinge ai piani gratuiti dei provider che hai già configurato come moduli. Oggi sa usare:

* **Gemini** — la franchigia gratuita più ampia, e la fonte della maggior parte dei modelli più solidi del pool.
* **Groq** — veloce, con un conteggio giornaliero di richieste generoso.
* **OpenRouter** — i modelli gratuiti che ospita.
* **DeepL** — la franchigia mensile di caratteri del suo piano gratuito, per la traduzione automatica classica.

<!-- local-only -->

* **GitHub Copilot** — se hai un abbonamento Copilot.

<!-- /local-only -->

Un provider a cui non hai dato una chiave viene semplicemente saltato. Ogni chiave in più allarga il pool e rende meno probabile che un'esecuzione debba aspettare.

## Evitare addebiti

Freeway usa i piani gratuiti dei provider, ma è la tua chiave a decidere se paghi. Una chiave Gemini di un progetto Google Cloud con la fatturazione attiva comporta addebiti, e lo stesso vale per una chiave Groq di un account con un piano a pagamento. Con DeepL sono gratuite solo le chiavi che terminano con “:fx”.

La cosa più sicura è una chiave gratuita che usa solo Freeway. Puoi aggiungerne una per Gemini e una per Groq:

1. Apri la [cassaforte delle credenziali](guide:usage-vault) e scegli **Semplice**.
2. In **Chiave per NARN Freeway**, fai clic su **Aggiungi chiave gratuita**.
3. Incolla la chiave e fai clic su **Aggiungi**. Poi inserisci la tua **password della cassaforte** e fai clic su **Salva**.

Freeway usa quindi solo questa chiave per il provider. Assicurati che sia davvero gratuita: NARN la contrassegna sempre come **Piano gratuito** e non può verificarlo.

* Se hai scelto un'istanza per il provider nel pannello **NARN Freeway**, Freeway continua a usare quella. Scegli lì **Automatico** prima di aggiungere la chiave. Finché la nuova chiave non è salvata, Freeway può usare la tua chiave **Default**. Se quella chiave è a pagamento, contrassegnala prima come **A pagamento**, altrimenti paghi.
* Se NARN dice che Freeway non usa ancora la chiave, fai clic su **Riprova**. Se il messaggio non c'è più, scegli l'istanza **NARN Freeway** per il provider nel pannello **NARN Freeway**. Se non c'è, aggiungi di nuovo la chiave. Finché non funziona, Freeway può usare un'altra delle tue chiavi, e se quella è a pagamento ma non ha un contrassegno, paghi.
* Contrassegna anche le altre tue chiavi come **Piano gratuito** o **A pagamento**. Freeway non tocca le chiavi a pagamento, ma può usare una chiave senza contrassegno. OpenRouter è l'eccezione, perché Freeway usa solo i suoi modelli gratuiti, che non costano nulla, qualunque sia la chiave.

In **Avanzata** puoi anche scegliere un'istanza per Freeway. In **Configurazione globale** fai clic su **Aggiungi un'istanza** nel provider, scegli la chiave gratuita nel campo **Chiave** e seleziona questa istanza nel menu a tendina del provider, nel pannello **NARN Freeway**. Freeway usa quindi solo questa istanza. Se la sua chiave manca o viene rifiutata, Freeway esclude il provider e il pannello ti dice perché.

Se rimuovi la chiave di NARN Freeway, il provider torna su **Automatico** su tutti i tuoi dispositivi. Freeway può allora usare un'altra delle tue chiavi che non è contrassegnata come **A pagamento**, di solito **Default**. Se quella chiave non ha un contrassegno ma è a pagamento, paghi, quindi contrassegna prima le tue chiavi. Se Freeway non deve usare affatto il provider, scegli **Disattivato** nel pannello.

## Tenere d'occhio il pool

Il pannello **NARN Freeway** nella schermata di configurazione mostra tutto il pool a colpo d'occhio: la chiave di ogni provider e, per ciascun modello, il suo **Stato**, la quota **Rimanente**, il **Prossimo reset** e tre punteggi da 0 a 100 — qualità della **Traduzione**, **Velocità** e **Complessivo** — seguiti dal recente **Tasso di superamento** per lingua. Un modello troppo lento per il lavoro in batch mostra **Troppo lento** al posto del punteggio di velocità, e **Non misurato** significa che NARN non ha ancora dati su di esso.

Due impostazioni stanno sopra l'elenco dei provider. **Priorità** sceglie come il pool bilancia qualità e velocità: **Qualità** favorisce la qualità della traduzione e usa la velocità solo per decidere a parità, **Bilanciata** (predefinita) evita i modelli lenti quando ce n'è uno buono e più veloce, e **Velocità** favorisce i modelli più veloci proteggendo comunque la qualità della traduzione. **Continua sempre con modelli di qualità inferiore** controlla cosa succede quando restano solo modelli più deboli — vedi sotto.

La riga di ogni provider mostra il nome della chiave che Freeway usa, e accanto **Piano gratuito** o **A pagamento**. **Default** è la chiave di tutte le istanze che non ne hanno un'altra. Freeway usa anche una chiave senza contrassegno, perciò la riga ti chiede di che tipo è. **Apri la cassaforte** ti porta a quella chiave.

Ogni provider ha anche un menu a tendina accanto che controlla come Freeway lo usa. Se scegli un'istanza, Freeway usa quella e nessun'altra. **Automatico** prende prima l'istanza predefinita del provider, poi quelle che usano la chiave **Default**, e mai un'altra con una chiave propria. Se hai scelto una chiave per l'istanza predefinita e quella chiave manca, Freeway esclude il provider finché non la aggiungi. Se hai aggiunto una chiave solo per Freeway, qui è selezionata l'istanza **NARN Freeway**. **Disattivato** toglie del tutto il provider dal pool — senza spegnere il modulo altrove. Il menu a tendina orienta soltanto le scelte automatiche del pool ed è un'impostazione del tuo account: una regola di routing che indica direttamente il provider continua a usarlo, e chiunque altro lavori ai tuoi progetti con il proprio routing segue le proprie impostazioni di Freeway. Una traduzione o una revisione IA già in corso smette di usare un provider appena disattivato a partire dal lotto successivo; le altre esecuzioni già avviate potrebbero concludersi sul modello con cui hanno iniziato. Rimettere un provider disattivato su Automatico (o su un'istanza con nome) riprende esattamente da dove si era interrotto.

In **modalità Semplice** il pannello non c'è. Lì, in **Configurazione**, la scheda **Provider di traduzione** mostra quali provider usa Freeway e perché non può usare una chiave.

Lo stato di un modello è uno tra:

* **Pronto** — utilizzabile subito.
* **In raffreddamento** — limitato in frequenza per un attimo; torna da solo.
* **Esaurito per oggi** — la franchigia giornaliera è finita, e il pannello indica quando si azzera.
* **Modulo disattivato** — la chiave è salvata ma il modulo è spento. Il pannello propone di attivarlo.
* **Disattivato per Freeway** — hai disattivato questo provider per il pool dal suo menu a tendina; il resto del modulo resta invariato.
* **Nessuna chiave** — qui non c'è nessuna chiave che Freeway possa usare.
* **Credenziali non valide** — la chiave è stata rifiutata. Sostituiscila o fai clic su **Riprova**.
* **Escluso** — Freeway non può usare la chiave di questo provider. La riga del provider dice perché.

## Quando la quota gratuita finisce

Un'esecuzione che esaurisce il pool non fallisce. Passa a **In attesa di quota gratuita**, conserva le coppie ancora da fare e riparte da sola non appena la franchigia di un provider si azzera — puoi lasciarla lì e tornare più tardi.

Se preferisci non aspettare, apri l'esecuzione nella scheda [Attività](guide:usage-activity) e usa **Riprendi ora con…** per completare le coppie rimaste con un provider a pagamento, oppure **Riprova il pool gratuito** per ritentare subito.

## Quando restano solo modelli più deboli

Certi testi richiedono un modello più solido di quelli ancora gratuiti. Quando i modelli rimasti sono sotto la qualità che serve a un'esecuzione, l'esecuzione va in **pausa** e la sua scheda nella scheda [Attività](guide:usage-activity) lo dice, indicando il miglior modello rimasto e, quando è in grado di saperlo, più o meno quando se ne libereranno di migliori. Puoi continuare ad aspettare, **Annulla esecuzione**, oppure scegliere **Continua…** per completare con i modelli di qualità inferiore; la scelta vale per il resto di quell'esecuzione e le stringhe prodotte vengono contrassegnate, così potrai ritrovarle e rivederle in seguito. Attiva **Continua sempre con modelli di qualità inferiore** nel pannello Freeway per saltare la pausa — le esecuzioni finiscono allora senza chiedere, e quelle stringhe restano comunque contrassegnate.

## Livelli di qualità, e migliorare solo ciò che serve

I modelli gratuiti non si equivalgono, perciò ognuno porta un **livello di qualità** da 1 a 4, dove 4 è il più solido. Ogni traduzione registra il livello del modello che l'ha prodotta, e questo trasforma il "tradurre tutto gratis" in una prima passata utilizzabile:

1. Avvia una traduzione Freeway selezionando chiavi del piano gratuito.
2. Nella scheda **Traduzioni**, filtra per **Sotto il livello** per vedere che cosa ha gestito un modello più debole.
3. Seleziona quelle voci e usa **Ritraduci sotto il livello** per rifare solo quelle con un provider migliore.

La ritraduzione a pagamento si limita così alle voci che ne hanno bisogno.

## Dove altro funziona Freeway

Freeway non serve solo a tradurre. È disponibile come modulo anche per la **revisione IA**, la **revisione della fonte** e la generazione di **glossari** e **categorie** — in ogni caso sceglie il miglior modello gratuito per il compito e nasconde le impostazioni di modello e livello di ragionamento, dato che non c'è nulla da scegliere. Se Freeway esclude la chiave che gli servirebbe, la finestra ti dice perché. Vedi [Revisione IA](guide:usage-ai-review), [Glossario](guide:usage-glossary) e [Categoria](guide:usage-category).
