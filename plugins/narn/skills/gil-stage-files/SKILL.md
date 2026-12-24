---
name: gil-stage-files
description: Use when working with a stage save of Miliastra Wonderland (a .gil file), for example to count, list, export, check or translate its texts without the editor, or to put finished translations back into it. Also use when asked about the texts of a .gia file.
---

# Texts in a stage save (.gil)

`scripts/gil.mjs` in this folder reads the translatable texts of a save and writes translations into a copy of it. It needs Node 20 or newer, works only on this computer, and handles saves whose original texts are in English. `node scripts/gil.mjs help` lists all options.

## The original stays as it is

`apply` writes a new file and never replaces one. Whenever you hand one over, tell the person to keep the original, load the new file in the editor and look at the texts there before they publish. The file format isn't documented officially, so only the editor can confirm that a changed save is fine.

## Translate in the file itself

Good for a few hundred texts that nobody else has to review.

1. `node scripts/gil.mjs info stage.gil` shows the languages and what is missing.
2. `node scripts/gil.mjs list stage.gil --missing "es,fr" --limit 200` prints one text per line: `{"id":"#1a2b3c4d","text":"Open the chest"}`. A line that also has `"fr"` needs only Spanish.
3. Write a file with your translations, one line per text: `{"id":"#1a2b3c4d","es":"Abre el cofre","fr":"Ouvrez le coffre"}`. Tags, variables like `{1:lv.name}` and line breaks stay as they are in the source.
4. `node scripts/gil.mjs apply stage.gil translations.jsonl --strict --out stage-translated.gil` writes the new save. When a text is too long or lost a tag, a variable or a line break, it names that text and writes nothing. Correct those lines and run the same command again. If they are fine as they are, leave out `--strict`. Every run starts from `stage.gil`, so with several files name them all: `apply stage.gil part1.jsonl part2.jsonl --strict --out stage-translated.gil`.
5. `node scripts/gil.mjs info stage-translated.gil` shows whether anything is still missing.

## Translate in NARN

Better for a whole stage, or when people review the translations. You need NARN's tools for this.

1. `node scripts/gil.mjs export stage.gil --out .` writes `stage.main.csv` and `stage.client.csv` for NARN, in the format of the editor's own export.
2. Bring in both with `import_strings`, then translate as in the skill `narn-translate-game-texts`.
3. Get both back with `export_strings`, once for each collection, and put them into the save: `node scripts/gil.mjs apply stage.gil <main csv> <client csv> --out stage-translated.gil`

## .gia files

The tool can't read them. If their texts are part of a stage, use the save of that stage.

To change the tool itself, read `references/save-format.md` first: it says how the format was learned and which sources are allowed.
