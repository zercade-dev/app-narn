# Scheda Backup

## Panoramica

La scheda **Backup** racchiude un progetto — la sua configurazione, le voci
e il glossario — in un archivio `.zip` verificabile. Ogni file è dotato di
checksum, e i checksum vengono verificati prima che qualsiasi cosa venga
riscritta al ripristino.

## Creare un backup

1. Seleziona un progetto.
2. Apri la scheda **Backup**.
3. Fai clic su **Crea un backup**.
4. Il nuovo archivio compare in **Backup salvati**, dove puoi fare clic su
   **Scarica**.

Un backup può contenere fino a 100 MB. Se il tuo progetto è più grande, NARN
tralascia i dettagli delle esecuzioni più vecchie in **Attività**.

## Backup automatici

L'app crea anche istantanee di sicurezza per te, elencate insieme ai backup
manuali:

- **Prima di un'importazione CSV** — un punto di ripristino da poco prima
  dell'importazione.
- **Prima di una ritraduzione** — un punto di ripristino da poco prima che
  le voci venissero sovrascritte.
- **Prima delle modifiche di un agente** — un punto di ripristino da prima che [il tuo agente](guide:usage-connect-agent) importasse testi o modificasse il glossario, il contesto o le impostazioni.

Configurazione globale imposta il **Numero massimo di backup per
progetto** (predefinito 20); i backup più vecchi oltre questo limite
vengono eliminati.

## Ripristinare

1. In **Ripristino da un backup**, seleziona un file `.zip` (oppure scegli
   uno dei backup salvati).
2. L'app verifica i checksum e mostra un'anteprima (progetto, file, data di
   creazione).
3. Conferma. Il ripristino sovrascrive la configurazione, le voci e il
   glossario attuali del progetto — questa operazione non può essere
   annullata, quindi crea un backup fresco prima se hai dei dubbi.

Funziona anche quando nessun progetto è aperto. Se il progetto non esiste ancora, NARN lo crea: così puoi spostare un progetto in un altro NARN.

## Eliminare

Usa **Elimina** su un backup salvato per rimuovere definitivamente
quell'archivio dal server.
