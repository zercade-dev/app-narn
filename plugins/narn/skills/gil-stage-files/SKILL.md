---
name: gil-stage-files
description: Use when working with a stage save (a .gil file) or an exported asset (a .gia file) of Miliastra Wonderland, for example to count, list, check or export its texts without the editor, or to get them translated.
---

# Texts in stage saves (.gil) and assets (.gia)

`scripts/gil.mjs` in this folder reads the translatable texts of a stage save or an exported asset. It needs Node 20 or newer, works only on this computer, and handles saves whose original texts are in English. `node scripts/gil.mjs help` lists all options.

## These files are only read

Translations get into a stage through CSV files, which the person imports in the editor. Never write into a `.gil` or `.gia` file, also not with a script of your own: the format isn't documented officially, and nobody knows whether the editor accepts a file that something else has changed. If the person asks for a finished save or asset, say so and give them the CSV files instead.

## Look at the texts

- `node scripts/gil.mjs info stage.gil` shows the languages and what is missing.
- `node scripts/gil.mjs list stage.gil --missing "es,fr" --limit 200` prints one text per line: `{"id":"#1a2b3c4d","text":"Open the chest"}`. `--show "fr"` adds the French that is already there, so you can review it. Texts marked as not needing translation are left out; `--all` shows them, too.
- `node scripts/gil.mjs check stage.gil` names translations that are too long or lost a tag, a variable or a line break.

## Translate a stage

1. A save lists the texts that were there when somebody last pressed "Refresh List" under "Manage Multi-language Text" in the editor. If texts were added since, the person presses it again and exports a new save. Then `node scripts/gil.mjs export stage.gil --out .` writes `stage.main.csv` and, if there are script texts, `stage.client.csv`. Both look like the editor's own export. NARN can't read a few texts from such files, for example one with a quotation mark before a comma. The tool leaves them out and names them. The person has to type those translations into the editor, so give them a list.
2. Translate them:
   - **With NARN's tools:** bring in each file with `import_strings`, translate as in the skill `narn-translate-game-texts`, and get each one back with `export_strings`, once for each collection. Export all languages, also when only one of them is new.
   - **Without them:** fill in the empty cells of the languages you were asked for, in the rows with `TRUE` under "Need translation?". Everything else stays as it is, above all the first line and the English texts. Tags, variables like `{1:lv.name}` and line breaks have to be in the translation, too. A line break is written as `\n` in stage text and is a real one in script text.
3. Tell the person how to import the files: in the editor, open "Manage Multi-language Text" and press "Import". Script texts have a place of their own there, "Script Text Variables". The editor only takes a file with exactly the columns of its own export, and it fills in the texts whose English original is the same. Nobody has tried whether an empty cell clears a translation that is already in the stage, so make the files from the newest save. When the person has saved the stage again, `check` on the new file shows whether a translation is too long or lost something.

## Exported assets (.gia)

Nobody has tried this with a real asset yet. The tool looks for objects built like those in a save. So show the person a few of the texts and ask whether any text they know of is missing. If the tool can't read the file or a text is missing, use the save of a stage that has the asset in it.

If `info` shows languages, the asset has translations of its own, and everything works as with a save. If it says "No translations found", the translations belong to a stage:

1. The person loads the asset into the stage, presses "Refresh List" in "Manage Multi-language Text" and exports the save.
2. Translate that save as above. Its marks say which texts need a translation, and its CSV files have the columns of this stage. A CSV file from the asset has the columns of all languages, so the editor only takes it for a stage that has all of them turned on.

You can translate the texts of the asset before that and put them into the files of the stage later. `list` and `export` show those of the prefabs, entities, node graphs, items and shops in it. The asset doesn't say which of them need a translation, but the list says where each one is: `{"id":"#1a2b3c4d","text":"wave_1","from":"Node Graph"}`. Many texts from `Node Graph` and `Custom Variable` are names for the logic, which players never see. Leave those out.

To change the tool itself, read `references/save-format.md` first: it says how the format was learned and which sources are allowed.
