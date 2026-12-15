# Orphans Tab

## Overview

The **Orphans** tab is where you review entries that dropped out of your latest import. They usually appear after a re-import where a row was removed or its source text changed: changed text arrives as a new entry, and the old one waits here with its translations, so no work is lost.

Each orphan is paired with the entry it most likely became, and the queue on the left groups orphans by what changed:

* **Numbers only**: only numbers changed, and the row shows the change, for example **25 → 30**. Text that differs only in punctuation, spacing or capitalization is listed here too.
* **Text changed**: the wording changed. The orphan is paired with the most similar entry, and the row shows how similar it is.
* **No match**: no entry is similar enough.
* **Not paired yet**: shown only when some orphans could not be paired, because there were too many for one pass or text similarity is unavailable on this database. Pick their entry by hand, or come back once the others are handled.

Client script text is paired through its Text Mapping ID first, and those rows carry a **same key** badge.

The import itself changes nothing here: every pairing and every proposed translation waits until you accept it.

## What you can do

Select an orphan to see its pair: the source change, the entry it became, with **change** to pick another, and one row per language. Each row shows the text the language will have after you accept, marked against the orphan's translation the same way as the source change. The color of the language badge says what will happen to the translation; hover over the badge to read it, with the reason where there is one:

* **patched** (green): the new number is written into the existing translation, in the style that translation already uses.
* **needs AI** (blue): the translation needs AI, because the wording changed or a plain number swap could be wrong, for example because the number is written as a word or the new number needs a different plural form. **Generate with AI** drafts it; without a draft, accepting carries the old translation over marked for review. While a draft is being made the row shows a spinner, and if it fails the info icon says why.
* **AI draft** (blue): AI has drafted the updated translation, marked against the old one like the other rows. Hover over the badge to see which module and model wrote it. Accepting saves it as an AI translation and, unless **Send accepted AI drafts to manual review** is off, sends it to **Manual review**; a draft that rewrote much more than the source edit needed carries a warning and goes there even when that setting is off. Change it with the pencil and it is saved as your manual translation instead. A row you ticked shows its draft whatever its color was; the arrow button beside the pencil sets the draft aside and goes back to the row's own proposal.
* **carried over** (gray): the translation moves across unchanged.
* **kept from import** (outlined): the entry it became already has its own, different translation, and that one stays. Hover over the text to see that it came from the import. The clock button next to the pencil switches the row to the orphan's translation instead, updated for the new numbers the same way as the other rows, or left for an AI draft when that could be wrong.
* **needs review** (amber): AI cannot run for this language (no AI module is enabled, or the entry is marked as not needing translation), so the orphan's translation is carried over and marked for review. When only the plural form is in doubt, the new number is already written in, so you only fix the words around it. The info icon next to the badge says why a row needs a look.
* **already updated in import** (outlined): the entry it became already has the updated translation.
* **edited**: you changed the text yourself.

Use the pencil on any row to change its text before you accept, even a translation kept from the import; `Escape` cancels the edit, and your edit counts as a manual translation. Patched and carried-over text keeps the tag of whoever wrote it: a manual translation stays manual, an AI translation stays AI, and a reviewed one stays reviewed. The toggle beside **Translations** shows each change inline or puts the old translation on its own line above the new one; this browser remembers your choice. When no AI module is enabled, a note above the translations says so and links to **Global Config**.

* **Accept** (`Enter`) applies the proposals and removes the orphan. The orphan's categories, tone and other details are copied to the entry it became wherever that entry has none, and the old text stays in that entry's version history, where you can restore it.
* **Generate with AI** (`R`) turns the rows into a checklist, with the rows that need AI already ticked. Tick any other row that has an old translation to have AI redo it too, even a patched or edited one, then press **Generate** (`R`) to draft the ticked rows, or **Cancel** (`Escape`). **Accept** waits until you do. Nothing is saved until you accept, and a draft is dropped when the orphan or the texts it was made from change.
* **Skip** (`S`) leaves the orphan for later. `J` and `K`, or the arrow keys, move through the queue.
* **Delete orphan** (`Delete`) removes the orphan and its translations for good, after a confirmation.
* **Accept all number-only** accepts the whole Numbers only group at once. Its tooltip says how many translations will be patched, how many AI drafts will be saved and how many languages are carried over for review.
* **Generate AI drafts** drafts the rows that need AI and have no draft yet, for every orphan or only the ticked ones.
* **Delete all unmatched** deletes the No match group after a confirmation. Orphans that are not paired yet are never included.
* Tick orphans to use **Delete selected**, or **Refresh** the queue. The header buttons show icons only: hover over one to see its name.
* **AI options** sets the module, model and reasoning effort for the AI drafts and AI reviews started here. The button names the module and model in use, and your pick is kept for the project. Until you pick one, the cheapest AI module is used; NARN Freeway is offered when a free model is ready, and then picks one for each run. The gear button holds three settings: **AI-review patched translations** has AI review the patched translations each time you accept, **Orphan text wins by default** starts every row kept from the import with the orphan's translation instead, and **Send accepted AI drafts to manual review** sends the AI drafts you accept to **Manual review**. It is on by default and kept per project in this browser.

AI keeps the existing translation's wording and tone and changes only what the new source requires. Drafts run in the background, show in the **Activity** tab and appear in their rows when ready. They are saved with the orphan, so they survive a reload, and nothing reaches the entry until you accept. **Stop drafting** ends the drafts of the orphan you are on, and of any orphans drafted together with it (the button then says how many), and puts their rows back; when drafts fail, a message says why.

## Workflow

1. Re-import your source CSV from the **Data** tab. The import result says how many entries were orphaned, with a short breakdown, and **Review orphans** opens this tab. While orphans are waiting, the Orphans tab shows their count in the sidebar.
2. Start with **Numbers only**: check a pair or two, then use **Accept all number-only**.
3. Go through **Text changed**: check that each orphan is paired with the right entry, use **change** if it is not, then **Generate with AI**, check the drafts and **Accept**.
4. In **No match**, pick an entry with **change** when the text still exists in another form, and remove the rest with **Delete all unmatched**.
5. Check the accepted AI drafts, and the translations carried over marked for review, in **Manual review** under **From orphans**.

When the queue is empty, every imported entry matches the current project — nothing is orphaned.
