# Cassaforte delle credenziali

## Panoramica

Le chiavi API dei provider non vengono mai conservate in file di
configurazione in chiaro o in variabili d'ambiente. Vivono nella
**cassaforte delle credenziali** — un archivio cifrato che deve essere
sbloccato prima che qualsiasi traduzione o revisione IA possa usare una
credenziale. La sblocchi una volta per sessione del browser; le credenziali
vengono decifrate solo in memoria.

<!-- local-only -->
## Cassaforte con password (self-hosted)

Su un'installazione self-hosted la cassaforte è un file locale cifrato. Il primo sblocco la crea: la password che scegli diventa la password della cassaforte, e ogni credenziale che salvi ricifra il file. La password deve contenere almeno 12 caratteri e includere una lettera maiuscola, una minuscola, un numero e un carattere speciale. La password non viene mai conservata: senza di essa, il file non può essere decifrato. Sblocca da **Configurazione globale**, oppure da qualsiasi scheda *Cassaforte bloccata*.
<!-- /local-only -->

## Cassaforte legata al dispositivo (cloud)

Sulla versione cloud la cassaforte è conservata **cifrata sul server**, e
decifrarla richiede due fattori:

- La tua **password** — mai conservata da nessuna parte, né sul server né sul dispositivo.
- Una **seconda chiave** — generata nel tuo browser quando vi configuri la cassaforte e conservata solo in quel browser.

Quando sblocchi, entrambi i fattori viaggiano sulla connessione cifrata e vengono combinati lato server per derivare la chiave di decifrazione **in memoria, solo per la tua sessione**. Né i fattori né la chiave derivata vengono mai scritti nell'archivio del server — ciò che è conservato è solo la cassaforte cifrata stessa. Quindi i dati salvati sul server da soli non possono rivelare le tue credenziali, e nemmeno una password trapelata da sola basta: lo sblocco richiede anche il browser che ha la seconda chiave.

Se NARN mostra un pulsante **Vai alla pagina della cassaforte** invece di una richiesta di password, ti trovi sulla cassaforte legata al dispositivo. Nella pagina della cassaforte la configuri e la sblocchi, aggiungi, modifichi e rimuovi le chiavi, e cambi la password della cassaforte.

## Semplice e Avanzata

Ci sono due viste delle tue chiavi. La cassaforte si apre nella modalità che usi in NARN. Nella cassaforte puoi passare da **Semplice** ad **Avanzata** e viceversa in qualsiasi momento.

- **Semplice** mostra una chiave per provider. Per Gemini e Groq puoi anche aggiungere una chiave gratuita che usa solo [NARN Freeway](guide:usage-freeway). Per la maggior parte delle persone basta questo.
- **Avanzata** mostra tutte le chiavi di ogni provider, con il nome e il contrassegno, e quali istanze le usano. Ti serve se vuoi più chiavi per un provider, per esempio una per account.

<!-- local-only -->

GitHub Copilot e Generic AI compaiono solo in **Avanzata**.

<!-- /local-only -->

Aggiungi, modifica o rimuovi tutte le chiavi che vuoi. Poi inserisci la tua **password della cassaforte** e fai clic su **Salva**. Prima di allora non viene salvato nulla.

## Quale chiave usa un'istanza

**Default** è la chiave che usano tutte le istanze di un provider, a meno che tu non ne scelga un'altra per loro. Si chiama **Default** finché non le dai un altro nome. Se hai una sola chiave per un provider, non devi scegliere nulla.

La chiave di un'istanza si sceglie in **Configurazione globale**, nel campo **Chiave**. Lo trovi nel modulo che si apre quando fai clic su **Aggiungi un'istanza** e, più tardi, nelle impostazioni dell'istanza. Se la chiave non è ancora nella tua cassaforte, scegli **Aggiungi una nuova chiave**. Per farlo, la cassaforte deve essere sbloccata.

Se rimuovi una chiave che un'istanza usa, quell'istanza resta senza chiave finché non aggiungi di nuovo la sua o non ne scegli un'altra. Non passa mai da sola a **Default**.

Le istanze delle versioni precedenti conservano la chiave che avevano. Se un'istanza aveva una chiave propria, scegli quella chiave una volta nel campo **Chiave**, anche se è già selezionata. Da quel momento l'istanza usa solo quella chiave. Altrimenti può usare **Default** dove la sua chiave non è salvata, per esempio su un altro dispositivo. Se **Default** è a pagamento, paghi.

## Nomi e contrassegni

Puoi dare un nome a ogni chiave, per esempio per distinguere due chiavi dello stesso provider. Il contrassegno è **Piano gratuito** oppure **A pagamento**. Lo scegli quando aggiungi una chiave. Se un provider non ha un piano gratuito, **A pagamento** è già selezionato. Più tardi puoi cambiare il nome e il contrassegno senza inserire di nuovo la chiave. Le chiavi DeepL non hanno bisogno di un contrassegno: quelle gratuite terminano con “:fx”, e NARN si basa su questo.

[NARN Freeway](guide:usage-freeway) non tocca le chiavi contrassegnate come **A pagamento**. OpenRouter è l'eccezione, perché Freeway usa solo i suoi modelli gratuiti, che non costano nulla, qualunque sia la chiave. Il contrassegno ferma solo Freeway: se scegli il provider stesso, viene usata la sua chiave e, se è a pagamento, paghi.

Le chiavi delle versioni precedenti possono non avere un contrassegno. Freeway può usare anche quelle e, se una di loro è a pagamento, paghi. Dai quindi un contrassegno a ogni chiave.

## Più dispositivi (cloud)

Nella versione cloud, ogni browser e ogni dispositivo ha una cassaforte propria, con una password propria. Una chiave è salvata solo sul dispositivo dove l'hai aggiunta. Su un nuovo dispositivo parti da una cassaforte vuota e aggiungi lì di nuovo le tue chiavi. Le tue istanze e le tue scelte per NARN Freeway sono le stesse su tutti i dispositivi.

La chiave di un'istanza può quindi trovarsi su un dispositivo e non su un altro. Nel campo **Chiave** vedi allora **Manca su questo dispositivo** o **Non ancora aggiunta**. In **Avanzata**, la pagina della cassaforte nomina le istanze a cui manca la chiave propria. Fai clic su **Aggiungi chiave** e inserisci lì la chiave.

Se rimuovi la chiave propria di un'istanza su un dispositivo, l'istanza resta senza chiave anche sugli altri tuoi dispositivi, a meno che la chiave non sia salvata lì. Lì non usa più **Default**, anche se prima lo faceva.

Se manca la chiave di NARN Freeway, Freeway esclude il provider su questo dispositivo. La pagina della cassaforte te lo dice e mostra **Aggiungi chiave gratuita**. Con **Automatico**, Freeway esclude il provider anche se hai scelto una chiave per l'istanza predefinita e quella chiave manca su questo dispositivo.

Se hai dimenticato la password di un dispositivo, o il suo browser ha perso la seconda chiave, puoi ricominciare da zero su quel dispositivo:

- Tutte le chiavi salvate per quel dispositivo vengono eliminate e scegli una nuova password per la cassaforte.
- Gli altri tuoi dispositivi conservano le loro chiavi e le loro password.
- I tuoi progetti e le tue istanze restano.
- Le istanze delle versioni precedenti che avevano una chiave propria potrebbero usare **Default** da quel momento. Controlla il loro campo **Chiave** prima di tradurre. Se **Default** è a pagamento, paghi.

Il pulsante **Elimina tutte le chiavi** nella pagina della cassaforte fa un'altra cosa: elimina le tue chiavi per tutti i tuoi dispositivi.

## Cose utili da sapere

- Nessuno può recuperare una password della cassaforte persa. Devi configurare di nuovo la cassaforte e aggiungere di nuovo le tue chiavi. Nella versione cloud questo riguarda solo il dispositivo di cui hai perso la password.
- Tutto ciò che l'app registra nei log passa attraverso la redazione, così i valori delle credenziali non compaiono mai nei log.
