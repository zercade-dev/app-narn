# NARN Freeway

## Panoramica

**NARN Freeway** è un pool condiviso di modelli IA su piano gratuito a cui l'app instrada il lavoro automaticamente — senza carta di credito. Le chiavi dei provider restano le tue; quello che aggiunge Freeway è la contabilità. Tiene traccia di quanta quota gratuita resta a ciascun provider, sceglie un modello per ogni lotto e passa a un altro quando uno è limitato in frequenza o esaurito per la giornata.

Punta il routing su Freeway e non sceglierai mai più un modello: per il lavoro Freeway non esiste impostazione di modello né di sforzo di ragionamento, perché la scelta viene fatta lotto per lotto, lingua per lingua, tra ciò che il pool riesce a servire in quel momento.

## Come attivarlo

Un progetto appena creato, ancora senza regole di routing, offre il pulsante **Affida tutto a NARN Freeway** nella scheda [Routing](guide:usage-routing) — un clic crea una regola generale che punta al pool gratuito. Anche senza quel clic, un progetto senza alcuna regola viene tradotto tramite Freeway finché non scegli un provider.

Altrimenti scegli **NARN Freeway** come qualsiasi altro provider: nel selettore semplice della scheda Routing per mandargli l'intero progetto, oppure come modulo di una singola regola in **Avanzate** per usarlo su alcune lingue e un provider a pagamento su altre.

Prima servono due cose: almeno un provider gratuito con la chiave salvata nella [cassaforte delle credenziali](guide:usage-vault), e la cassaforte sbloccata — finché è bloccata, ogni provider Freeway risulta senza chiave.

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

Freeway usa i piani gratuiti dei provider, ma è la chiave a determinare se le richieste vengono addebitate. Una chiave Gemini di un progetto Google Cloud con fatturazione attiva, o una chiave Groq di un account con piano a pagamento, comporta addebiti per le richieste di Freeway.

Per usare una chiave del piano gratuito con Freeway, apri il provider in **Configurazione globale** e scegli **Aggiungi un'istanza**. Aggiungi la chiave gratuita alla seconda istanza, poi selezionala nel menu a tendina del provider nel pannello **NARN Freeway**. Un’istanza senza una propria chiave può anche ereditare la chiave di base del provider, che potrebbe essere a pagamento.

Se l'istanza scelta non può essere usata, per esempio perché è disattivata nel progetto o la sua chiave manca o viene rifiutata, Freeway può usare un'altra istanza dello stesso provider, che potrebbe essere a pagamento. Il pannello mostra lo stato dell'area di lavoro, ma quando viene usata un'altra istanza il menu può continuare a mostrare la selezione abituale senza indicare quale istanza è stata usata. Anche le impostazioni del progetto possono cambiare l'istanza utilizzata, quindi verifica che quella scelta sia attiva nel progetto. Per avere la certezza che Freeway non usi una chiave a pagamento per questo provider, non aggiungere chiavi a pagamento al provider di base né alle sue istanze.

## Tenere d'occhio il pool

Il pannello **NARN Freeway** nella schermata di configurazione mostra tutto il pool a colpo d'occhio: lo stato della chiave di ogni provider e, per ciascun modello, il suo **Stato**, la quota **Rimanente**, il **Prossimo reset** e tre punteggi da 0 a 100 — qualità della **Traduzione**, **Velocità** e **Complessivo** — seguiti dal recente **Tasso di superamento** per lingua. Un modello troppo lento per il lavoro in batch mostra **Troppo lento** al posto del punteggio di velocità, e **Non misurato** significa che NARN non ha ancora dati su di esso.

Due impostazioni stanno sopra l'elenco dei provider. **Priorità** sceglie come il pool bilancia qualità e velocità: **Qualità** favorisce la qualità della traduzione e usa la velocità solo per decidere a parità, **Bilanciata** (predefinita) evita i modelli lenti quando ce n'è uno buono e più veloce, e **Velocità** favorisce i modelli più veloci proteggendo comunque la qualità della traduzione. **Continua sempre con modelli di qualità inferiore** controlla cosa succede quando restano solo modelli più deboli — vedi sotto.

Ogni provider ha anche un menu a tendina accanto che controlla come Freeway lo usa: **Automatico** lascia scegliere il pool come al solito, un'istanza con nome dà priorità a quell'account, e **Disattivato** toglie del tutto il provider dal pool — senza spegnere il modulo altrove. Il menu a tendina orienta soltanto le scelte automatiche del pool ed è un'impostazione del tuo account: una regola di routing che indica direttamente il provider continua a usarlo, e chiunque altro lavori ai tuoi progetti con il proprio routing segue le proprie impostazioni di Freeway. Una traduzione già in corso smette di usare un provider appena disattivato a partire dal lotto successivo; le altre esecuzioni già avviate potrebbero concludersi sul modello con cui hanno iniziato. Rimettere un provider disattivato su Automatico (o su un'istanza con nome) riprende esattamente da dove si era interrotto.

Lo stato di un modello è uno tra:

* **Pronto** — utilizzabile subito.
* **In raffreddamento** — limitato in frequenza per un attimo; torna da solo.
* **Esaurito per oggi** — la franchigia giornaliera è finita, e il pannello indica quando si azzera.
* **Modulo disattivato** — la chiave è salvata ma il modulo è spento. Il pannello propone di attivarlo.
* **Disattivato per Freeway** — hai disattivato questo provider per il pool dal suo menu a tendina; il resto del modulo resta invariato.
* **Nessuna chiave** — nella cassaforte non c'è ancora nulla per questo provider.
* **Credenziali non valide** — la chiave è stata rifiutata. Salva una chiave funzionante nella cassaforte per togliere il contrassegno.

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

Freeway non serve solo a tradurre. È disponibile come modulo anche per la **revisione IA**, la **revisione della fonte** e la generazione di **glossari** e **categorie** — in ogni caso sceglie il miglior modello gratuito per il compito e nasconde le impostazioni di modello e sforzo di ragionamento, dato che non c'è nulla da scegliere. Vedi [Revisione IA](guide:usage-ai-review), [Glossario](guide:usage-glossary) e [Categoria](guide:usage-category).
