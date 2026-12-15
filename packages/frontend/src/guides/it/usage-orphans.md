# Scheda Orfane

## Panoramica

Nella scheda **Orfane** rivedi le voci rimaste fuori dalla tua ultima importazione. Di solito compaiono dopo una nuova importazione in cui una riga è stata rimossa o il suo testo di origine è cambiato: il testo modificato arriva come voce nuova, e quella vecchia aspetta qui con le sue traduzioni, così non perdi il lavoro fatto.

Ogni orfana viene abbinata alla voce in cui probabilmente si è trasformata, e la coda a sinistra raggruppa le orfane in base a cosa è cambiato:

* **Solo numeri**: sono cambiati solo dei numeri, e la riga mostra la modifica, per esempio **25 → 30**. Qui compaiono anche i testi che differiscono solo per punteggiatura, spazi o maiuscole.
* **Testo modificato**: è cambiata la formulazione. L'orfana viene abbinata alla voce più simile, e la riga mostra quanto è simile.
* **Nessuna corrispondenza**: nessuna voce è abbastanza simile.
* **Ancora da abbinare**: compare solo quando alcune orfane non si sono potute abbinare, perché erano troppe per un solo passaggio o la somiglianza tra testi non è disponibile su questo database. Scegli a mano la loro voce, oppure torna quando avrai sistemato le altre.

Il testo dello script client viene abbinato prima tramite il suo Text Mapping ID, e quelle righe portano l'etichetta **stessa chiave**.

L'importazione in sé non cambia nulla qui: ogni abbinamento e ogni traduzione proposta aspettano che tu li accetti.

## Cosa puoi fare

Seleziona un'orfana per vederne l'abbinamento: la modifica del testo di origine, la voce di destinazione (con **cambia** ne scegli un'altra) e una riga per lingua. Ogni riga mostra il testo che la lingua avrà dopo l'accettazione, evidenziato rispetto alla traduzione dell'orfana come la modifica del testo di origine. Il colore dell'etichetta della lingua indica cosa succederà alla traduzione; passa il puntatore sull'etichetta per leggerlo, con il motivo quando c'è:

* **adattata** (verde): il nuovo numero viene scritto nella traduzione esistente, nello stesso formato che quella traduzione usa già.
* **richiede l'IA** (blu): la traduzione richiede l'IA, perché è cambiata la formulazione o una semplice sostituzione del numero potrebbe essere sbagliata, per esempio perché il numero è scritto in lettere o il nuovo numero richiede un'altra forma plurale. **Genera con l'IA** ne prepara una bozza; senza bozza, accettando la traduzione precedente viene trasferita e contrassegnata come da revisionare. Mentre la bozza viene preparata la riga mostra un indicatore di caricamento, e se non riesce l'icona informazioni spiega perché.
* **bozza IA** (blu): l'IA ha preparato la traduzione aggiornata, evidenziata rispetto alla precedente come le altre righe. Passa il puntatore sul badge per vedere quale modulo e quale modello l'hanno scritta. Accettando viene salvata come traduzione IA e, a meno che **Invia le bozze IA accettate alla revisione manuale** sia disattivata, inviata a **Revisione manuale**; una bozza che ha riscritto molto più di quanto richiedesse la modifica del testo di origine porta un avviso e finisce lì anche quando questa impostazione è disattivata. Se la modifichi con la matita, viene salvata invece come tua traduzione manuale. Una riga selezionata mostra la sua bozza qualunque fosse il suo colore; il pulsante a freccia accanto alla matita mette da parte la bozza e torna alla proposta della riga.
* **trasferita** (grigio): la traduzione passa senza modifiche.
* **mantenuta dall'importazione** (bordato): la voce di destinazione ha già una sua traduzione, diversa, e resta quella. Passa il puntatore sul testo per vedere che viene dall'importazione. Il pulsante con l'orologio accanto alla matita passa la riga alla traduzione dell'orfana, aggiornata con i nuovi numeri come le altre righe, o lasciata a una bozza IA quando potrebbe essere sbagliata.
* **da revisionare** (ambra): l'IA non può intervenire per questa lingua (nessun modulo con IA è attivo, oppure la voce non è contrassegnata come da tradurre), quindi la traduzione dell'orfana viene trasferita e contrassegnata come da revisionare. Quando è in dubbio solo la forma plurale, il nuovo numero è già scritto e resta solo da correggere le parole attorno. L'icona informazioni accanto all'etichetta dice perché una riga va controllata.
* **già aggiornata nell'importazione** (bordato): la voce di destinazione ha già la traduzione aggiornata.
* **modificata**: hai cambiato tu il testo.

Con la matita di qualsiasi riga puoi cambiarne il testo prima di accettare, anche una traduzione mantenuta dall'importazione; `Esc` annulla la modifica, e la tua modifica conta come traduzione manuale. Il testo adattato o trasferito mantiene l'etichetta di chi l'ha scritto: una traduzione manuale resta manuale, una dell'IA resta dell'IA e una revisionata resta revisionata. Il selettore accanto a **Traduzioni** mostra ogni modifica in linea oppure mette la vecchia traduzione su una riga a sé sopra la nuova; questo browser ricorda la tua scelta. Se nessun modulo con IA è attivo, una nota sopra le traduzioni lo segnala, con un link a **Configurazione globale**.

* **Accetta** (`Invio`) applica le proposte e rimuove l'orfana. Categorie, tono e altri dati dell'orfana vengono copiati sulla voce di destinazione dove questa non ne ha di suoi, e il vecchio testo resta nella cronologia di quella voce, da cui puoi ripristinarlo.
* **Genera con l'IA** (`R`) trasforma le righe in un elenco da selezionare, con le righe che richiedono l'IA già selezionate. Seleziona qualsiasi altra riga con una traduzione precedente perché l'IA rifaccia anche quella, anche se adattata o modificata, poi premi **Genera** (`R`) per preparare le bozze delle righe selezionate, oppure **Annulla** (`Esc`). **Accetta** resta in attesa fino ad allora. Nulla viene salvato finché non accetti, e una bozza viene scartata quando cambiano l'orfana o i testi da cui è nata.
* **Salta** (`S`) lascia l'orfana per dopo. `J` e `K`, o le frecce, ti spostano lungo la coda.
* **Elimina l'orfana** (`Canc`) elimina definitivamente l'orfana e le sue traduzioni, dopo una conferma.
* **Accetta tutte le modifiche numeriche** accetta in un colpo tutto il gruppo “Solo numeri”. Il suo tooltip indica quante traduzioni verranno adattate, quante bozze IA verranno salvate e quante lingue verranno trasferite per la revisione.
* **Genera bozze IA** prepara le righe che richiedono l'IA e non hanno ancora una bozza, per tutte le orfane o solo per quelle spuntate.
* **Elimina le orfane senza corrispondenza** elimina il gruppo “Nessuna corrispondenza” dopo una conferma. Le orfane ancora da abbinare non sono mai incluse.
* Spunta delle orfane per usare **Elimina la selezione**, oppure **Aggiorna** la coda. I pulsanti dell'intestazione mostrano solo icone: passa il puntatore su uno per vederne il nome.
* **Opzioni IA** imposta il modulo, il modello e il livello di ragionamento delle bozze IA e delle revisioni IA avviate qui. Il pulsante indica il modulo e il modello in uso, e la tua scelta resta salvata per il progetto. Finché non ne scegli uno, si usa il modulo di IA più economico; NARN Freeway viene proposto quando un modello gratuito è pronto e allora ne sceglie uno per ogni esecuzione. Il pulsante con l'ingranaggio contiene tre impostazioni: **Revisione IA delle traduzioni adattate** fa rivedere all'IA le traduzioni adattate ogni volta che accetti, **Il testo dell'orfana prevale per impostazione predefinita** fa partire ogni riga mantenuta dall'importazione dalla traduzione dell'orfana, e **Invia le bozze IA accettate alla revisione manuale** invia a **Revisione manuale** le bozze IA che accetti. È attiva per impostazione predefinita e viene ricordata per progetto in questo browser.

L'IA mantiene la formulazione e il tono della traduzione esistente e cambia solo ciò che il nuovo testo di origine richiede. Le bozze si preparano in background, compaiono nella scheda **Attività** e appaiono nelle loro righe quando sono pronte. Vengono salvate con l'orfana, quindi sopravvivono a un ricaricamento, e nulla arriva alla voce finché non accetti. **Interrompi bozze** ferma le bozze dell'orfana su cui ti trovi e di quelle preparate insieme a lei (il pulsante indica allora quante sono), e riporta le loro righe com'erano; quando le bozze non riescono, un messaggio spiega perché.

## Flusso di lavoro

1. Reimporta il tuo CSV di origine dalla scheda **Dati**. Il risultato dell'importazione indica quante voci sono diventate orfane, con un breve riepilogo, e **Rivedi le orfane** apre questa scheda. Finché ci sono orfane in attesa, la scheda Orfane ne mostra il numero nella barra laterale.
2. Comincia da **Solo numeri**: controlla un abbinamento o due, poi usa **Accetta tutte le modifiche numeriche**.
3. Passa a **Testo modificato**: controlla che ogni orfana sia abbinata alla voce giusta, usa **cambia** se non lo è, poi **Genera con l'IA**, controlla le bozze e **Accetta**.
4. In **Nessuna corrispondenza**, scegli una voce con **cambia** quando il testo esiste ancora in un'altra forma, ed elimina le altre con **Elimina le orfane senza corrispondenza**.
5. Controlla le bozze IA accettate e le traduzioni trasferite in stato da revisionare in **Revisione manuale**, sotto **Dalle orfane**.

Quando la coda è vuota, ogni voce importata corrisponde al progetto attuale — nulla è orfano.
