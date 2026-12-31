# NARN terminology — Spanish (`es`)

Your locale's rendering of every term in the shared lexicon. **This file is yours alone** —
no other locale's file is touched by your work, and nobody else writes rows here.

Read it alongside two other files:

- [`../terminology.md`](../terminology.md) — what each term *means*, its part of speech,
  an example key, and what it must not be confused with. It is **frozen** for the duration
  of the backfill: you read it, you never edit it. See the freeze notice at its top.
- [`../style/es.md`](../style/es.md) — how Spanish is written here: register, punctuation,
  capitalization, plural and agreement rules. That one is yours to write too, for this
  locale only.

Fill a row when you meet the term, in the same change that introduces the wording — so
this file records decisions actually taken, never predictions. Use **Notes** for anything
the next translator would otherwise have to rediscover: a declension that forced a
different word, a term you deliberately left in English, an acronym you expanded, a
candidate you rejected and why.

Terms are in the order they appear in `../terminology.md`. Do not add, remove or reorder
rows: a term the lexicon lacks goes in the additive queue in [`README.md`](README.md).

## Keyboard key names

`../terminology.md`'s "Keyboard key names" section is not one of the 84 frozen term rows —
it is a per-locale rule (write the key name as engraved on that locale's keyboard). Spanish
renderings, settled 2026-08-10: `Enter` → **Intro**, `Shift` → **Mayús**. `Esc` stays `Esc`
— unlike `Enter`/`Shift`, the escape key is already labelled `Esc` on a Spanish keyboard, so
copying it is the correct application of the rule, not an English leftover. `Tab`, `Ctrl`
and `Alt` do not currently occur as key names in any shipped `es` string. `Delete` →
**Supr**, added 2026-11-30 with the orphan review's key caps (`orphans:detail.deleteKey`).

Shipped examples: `common:webSearch.hint` — "Pulsa **Intro** para buscar en una nueva
pestaña"; `strings:compare.contextPlaceholder` / `tonePlaceholder` — "(**Intro** para
guardar, **Mayús**+**Intro** para nueva línea, **Esc** para cancelar)…";
`strings:compare.cellEditTooltip` — "Editar · **Intro** · **Esc** para cancelar";
`strings:compare.cellEditReviewedTooltip` — "Revisado — pulsa **Intro** para editar".

| Term | Rendering | Notes |
| --- | --- | --- |
| project | proyecto | Masculine. |
| workspace | espacio de trabajo | Always the full phrase, so it never collapses into *proyecto*. |
| entry | texto | What the shipped Spanish counts in narration and in the failure lines; kept for every new log line. |
| source text | texto de origen | Masculine. `orphans:queue.searchPlaceholder` is "Buscar por texto de origen o clave…". |
| translation | traducción | Feminine — every standalone status word agreeing with it is feminine too. Already used throughout the shipped `strings` and `review` namespaces; the tab label is the plural "Traducciones". The verb is "traducir", and "re-translate" is "retraducir" (`review:retranslate`). |
| source label |  |  |
| achievement |  |  |
| inline tag |  |  |
| placeholder |  |  |
| translator context |  |  |
| source language |  |  |
| target language | idioma de destino | n., masc. The routing label also uses «idioma destino». |
| reference language |  |  |
| writable language |  |  |
| Pseudo Test |  |  |
| run | ejecución | Feminine. Never a verb; the verbs are *traducir*, *iniciar*, *generar*. |
| revert | revertir | Verb on the control; the narration uses the infinitive (*Se omitió revertir…*). |
| Activity | Actividad | The tab label `strings:tabs.runs`; toasts point at it as "la pestaña Actividad" (`orphans:toast.aiReviewStarted`). |
| log |  |  |
| batch | lote | Masculine. |
| batch grouping |  |  |
| AI review | revisión IA | Feminine, so a participle agrees with it: `orphans:toast.aiReviewStarted` is "Revisión IA iniciada — consulta la pestaña Actividad". The run badge `strings:runs.judgeBadge` is "Revisión IA". |
| judge | evaluar / evaluación | Verb / noun; evaluative, never the legal sense. |
| source review |  |  |
| finding |  |  |
| suggestion |  |  |
| discard |  |  |
| needs review | necesita revisión | Verb phrase, so no gender to agree. Sentence-cased in the filter ("Necesita revisión" — `filters.needsReview`, `compare.needsReviewFilter`), lowercase in the row badge ("necesita revisión" — `compare.cellNeedsReviewBadge`), same wording in both. "Marcar todo como necesita revisión" is the bulk form. For the related *reviewed* adjective see the gender rule above: token form "revisado", agreeing form "revisada". |
| flag | marcar | Verb on `review:flag`, participle on `review:filterFlagged`/`review:flaggedToast` — the review disposition, and only that. `review:sourceAi.runSummary`'s loose "flagged" (entries the source review marked as carrying findings, not the disposition) is not this term and takes *identificadas*, never *marcada(s)*. `glossary:flaggedTitle` still renders its own loose "flagged" as *marcados*, sharing the disposition root — a pre-existing collision this pass left untouched. |
| ignore / ignored | ignorar | The negation is built rather than coined: `strings:row.unignoreAction` is "Dejar de ignorar". The participle agrees with what is ignored, and both objects are feminine: `strings:row.ignored` is "Ignorada" (*entrada*) and so is `strings:warnings.ignored` (*advertencia*). |
| Review (the sidebar group) |  |  |
| review queue |  |  |
| back-translation |  |  |
| module | módulo | Masculine. `orphans:detail.reasons.noAi` is "ningún módulo de IA habilitado". |
| module instance | instancia | Feminine. The long form *instancia de módulo* is not needed where the sentence already names the module. |
| provider | proveedor | The outside company/service behind a module. `config:enableModuleHelp` "Añade un proveedor de IA o de traducción para usarlo en tus proyectos." The three English strings that mislabel a module-instance picker *Provider* (`colorText:assistant.instanceLabel`, `stage-details:chatInstanceLabel`, `config:routing.simplePlaceholder` "Elige un proveedor") are translated as written and must not drag *módulo* toward this word anywhere else. |
| model | modelo | Masculine. |
| prompt |  |  |
| reasoning effort |  |  |
| routing rule | regla de enrutamiento | Feminine; pl. *reglas de enrutamiento*. Already shipped: `config:routing.title` "Reglas de enrutamiento". |
| rule group |  |  |
| credential vault | bóveda de credenciales | Feminine. Full form for naming the term (`vault:statusLabel` "Bóveda de credenciales", `vault:unlockTitle` "Desbloquear bóveda de credenciales", `vault:createTitle` "Crear bóveda de credenciales"). Shortened to "la bóveda" where the context is unambiguous — `config:credentialsVaultLockedChip` "Bóveda bloqueada", `config:credentialsUnlockButton` "Desbloquear bóveda", `console:vaultLocked` "Bóveda bloqueada". The standalone status word is feminine too: "Bloqueada", "Desbloqueada". |
| credential |  |  |
| LQA |  |  |
| quality gate |  |  |
| check | control | Masculine; *control de calidad* for a quality check. |
| issue | problema | Masculine. `strings:row.lqaIssues_one` is "{{count}} problema de LQA". |
| severity |  |  |
| notification severity |  |  |
| assertion |  |  |
| pattern |  |  |
| overflow |  |  |
| length limit |  |  |
| pass rate |  |  |
| glossary | glosario | Masculine. Already used throughout the shipped `glossary` namespace; "diccionario" is wrong here. |
| glossary term | término | Masculine. Shortened to "término" alone inside the Glossary tab, exactly as English shortens "glossary term" to "term". Never "entrada", which is reserved for _entry_. |
| constant |  |  |
| match | coincidencia | Feminine. Plural "coincidencias" throughout the Matches panel ("{{count}} coincidencias", "No se encontraron coincidencias.", "Aplicar coincidencias"). The verb is "coincidir" (`config:models.noMatches` — "Ningún modelo coincide con tu búsqueda"). |
| translation memory | memoria de traducción | Feminine. |
| approve |  |  |
| category |  |  |
| tone |  |  |
| orphan | huérfana | Feminine, agreeing with *entrada*: `orphans:title` is "Huérfanas" and `orphans:toast.deleted` is "Huérfana eliminada". |
| relink | reasignar | Verb; the narration uses the participle *reasignado*. |
| backup | copia de seguridad | Feminine phrase. |
| snapshot |  |  |
| template |  |  |
| omit (from an export) |  |  |
| collaborator |  |  |
| member |  |  |
| nickname |  |  |
| claim |  |  |
| invite |  |  |
| revoke |  |  |
| recording |  |  |
| free tier / billed (the mark of an API key) | tier gratuita / de pago | f., both agree with *clave*: `vault:tierFree` "Tier gratuita", `vault:tierBilled` "De pago". The owner's choice: players know the English word, and it is the one word for it everywhere, also for what a provider offers (`vault:provider.hasFree` "Tiene una tier gratuita"). Never "plan gratuito". In running text "clave gratuita" is enough where it reads better. |
| stage | nivel | m. A playable game level, in lowercase inside a sentence: `stage-details:title` "Detalles del nivel". Shipped as "escenario" at first; the owner chose "nivel", the word the landing page uses too. Freeway's model tiers are also called "nivel", but always with a number or a comparison next to them ("Por debajo del nivel"), so the two never meet in one screen. |
| Text Styler |  |  |
| element |  |  |
| assistant |  |  |
| theme |  |  |
| guide |  |  |
| release |  |  |
| changelog |  |  |
| dismiss |  |  |
