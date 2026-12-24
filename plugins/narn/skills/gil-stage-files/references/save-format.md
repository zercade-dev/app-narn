# Where a stage save keeps its translations

This describes the parts of a `.gil` file that `gil.mjs` reads, how each part was learned, and what the tool expects of a `.gia` file.

## Where this comes from

Only two sources were used:

- Three stage saves exported from the editor by their own creator, and the CSV files the editor exported for the same stages.
- The official Miliastra Wonderland guides: [Multi-language Text](https://act.hoyoverse.com/ys/ugc/tutorial/detail/mhk59aiqtwyk), [Importing and Exporting Saves](https://act.hoyoverse.com/ys/ugc/tutorial/course/detail/mhjuwpiubrh0) and [Client Controls and Client Scripts](https://act.hoyoverse.com/ys/ugc/tutorial/detail/mhbgxf0nynww).

Nothing here was taken from game files, from other people's format definitions or from other tools. Please keep it that way: if you add something, say which save or guide shows it.

The tool only reads. The guides don't describe the file format or say anything about changing a save outside the editor, and nobody has tried whether the editor accepts a changed one. Translations go back through the editor's own import, which the first of the guides above describes.

## The file

| Bytes  | Content                                           |
| ------ | ------------------------------------------------- |
| 0–3    | File length minus 4                               |
| 4–7    | 1                                                 |
| 8–11   | 806                                               |
| 12–15  | 2                                                 |
| 16–19  | Payload length, which is the file length minus 24 |
| 20 on  | Payload                                           |
| last 4 | 1657                                              |

All of these are big-endian 32-bit numbers. The meaning of 1, 806, 2 and 1657 is unknown. They are the same in all three saves, so the tool stops when one of them differs. It also stops when field 35, a text table, a language or a text is there twice, when a text has two translations into the same language, or when a language has a number it doesn't know.

The payload is a run of numbered fields in the protocol buffers wire format. Taking the three saves apart and putting them together again gave the same bytes.

## The text tables

The texts are in field 35, inside field 1. Field 1 of that is the stage text and field 2 is the script text (Script Text Variables). Both tables look the same:

| Field       | Content                                                                           |
| ----------- | --------------------------------------------------------------------------------- |
| 1, repeated | One entry per text                                                                |
| 2           | 1, maybe the number of the original language                                      |
| 3           | Numbers of the languages this save supports, in the order of the editor's columns |

An entry:

| Field       | Stage text                                          | Script text                                    |
| ----------- | --------------------------------------------------- | ---------------------------------------------- |
| 1           | The original text                                   | The Text Mapping ID                            |
| 2           |                                                     | A number                                       |
| 3, repeated | A translation                                       | A translation, or the original with language 1 |
| 4           | 1 when "Need translation?" is on, otherwise missing | The same                                       |
| 501         | Where the text is used                              |                                                |

A translation has the language number in field 1 and the text in field 2. An empty translation has no field 2.

An entry has either no translations or one per supported language, next to the original for script text. The languages are in the order of their numbers in most entries, and in the order of the table's list in others.

### Languages

1 English, 2 Simplified Chinese, 3 Traditional Chinese, 4 French, 5 German, 6 Spanish, 7 Portuguese, 8 Russian, 9 Japanese, 10 Korean, 11 Thai, 12 Vietnamese, 13 Indonesian, 14 Turkish, 15 Italian.

Learned by comparing each translation with the columns of the editor's CSV. The columns have the same order as the list of all three saves: 2, 3, 10, 9, 6, 4, 8, 11, 12, 5, 13, 7, 14, 15. The tool also uses it for an asset, which may have no such list.

### Sources

1 Node Graph, 2 UI Control Group, 3 Tab, 4 Nameplate, 5 Text Bubble, 8 Custom Variable, 10 Achievement, 12 Leaderboard, 13 Loading Screen, 15 Manage Voice & Text Chat, 16 Item, 17 Faction.

Learned by comparing 1,175 rows of the "Source" column with the same texts in a save. The numbers 6 and 7 also appear in a save, 6 on the texts of map markers and 7 on those of shops. No CSV export shows their names, so the tool prints "Unknown source 6 (map marker)" and "Unknown source 7 (shop)".

### Length

The tool uses the limits of NARN:

| Languages                                      | Characters | Bytes in UTF-8 |
| ---------------------------------------------- | ---------- | -------------- |
| Chinese, Japanese, Korean, Thai and Vietnamese | 500        | 1,500          |
| Russian                                        | 500        | 1,000          |
| All others                                     | 1,000      | 1,000          |

In the editor's CSV no text is above the limit in bytes, and some come close: 990 in Russian, 1,414 in Thai. But 24 texts have more than 500 characters, the longest 706. So the editor may take more characters than this.

## The texts in objects

The table in field 35 is a copy: the same texts are also in the objects of the stage, in other fields. An asset may have only its objects, so `objects.mjs` finds the texts there.

Learned by searching the objects of the three saves for every text in the table, then checking the other way round: which texts in the same places are not in the table?

Objects are made of parts. Field 1 of a part is its type:

| Type | Way to the text             | Source          |
| ---- | --------------------------- | --------------- |
| 17   | 27, 2, 2                    | Tab             |
| 27   | 38, 501, 512, 502, 504, 501 | Nameplate       |
| 28   | 39, 501, 509, 503, 501      | Text Bubble     |
| 32   | 43, 501, 504                | 6 (map markers) |
| 35   | 46, 1, 501                  | 7 (shops)       |
| 39   | 49, 1, 1, 501               | Item            |
| 43   | 51, 1, 501, 501             | Item            |
| 46   | 56, 1, 2, 1, 5              | Item            |
| 48   | 58, 1, 9, 2                 | 7 (shops)       |
| 1    | 11, 1, 4, then a value      | Custom Variable |
| 3    | 13, 1, 2, 4, then a value   | Node Graph      |

A value has a text in 16, 1 or a list of texts in 21, 1. Structs, lists of structs and dictionaries are in 35, 36 and 37 and hold more values.

Presets, such as items, skills and statuses, have their kind in field 2 and their parts in field 4. The name is in 11, 1 of the part with type 1. Only the names of the kinds 9, 10, 14 and 15 are in the table, as Item. The parts with type 44 and 45 only repeat the name of their preset.

A node keeps its inputs in field 4. An input has 3 in 1, 1 and its value in field 3. A 5 in 1, 1 means that the text is the name of a signal, which is not in the table. A node graph keeps its variables in field 6, with the value in field 4. A value in a node graph has a text in 105, 1, and more values in 108 (struct), 109 (list), 110, 111 and 112 (dictionary). No struct in these saves has a text, but it holds values like a list does, so the tool looks there, too.

What the tool finds this way in the three saves together:

| Source          | In the table | Of these found | Found, but not in the table |
| --------------- | ------------ | -------------- | --------------------------- |
| Node Graph      | 915          | 791            | 97                          |
| Custom Variable | 376          | 376            | 0                           |
| Item            | 215          | 215            | 0                           |
| Tab             | 33           | 31             | 0                           |
| Text Bubble     | 24           | 24             | 0                           |
| Nameplate       | 20           | 20             | 0                           |
| 7               | 7            | 7              | 0                           |
| 6               | 2            | 2              | 0                           |

No input of a node and no tab in these saves has any of the 126 texts that are missing here, although some are still the name of a variable or a signal. The editor only updates the table when somebody presses "Refresh List". So they are probably left over from before, and the 97 others were added since. Nobody has confirmed that.

The tool doesn't look for the texts of control groups, achievements, leaderboards, loading screens, voice and text chat, and factions. The guides don't name them among the things that can be exported as an asset.

## Exported assets (.gia)

The guides describe a `.gia` file as an [archive of selected content](https://act.hoyoverse.com/ys/ugc/tutorial/detail/mhxbd59urbfu): entities, prefabs, node graphs, composite nodes, skills, statuses and items, one or several. They don't say how it is built or whether translations travel with it. No such file was available, so all of this is assumed and none of it was ever tried with a real one:

- The two lengths are where a save has them. The other numbers around the payload may differ.
- The objects are built like those in a save. They can be anywhere in the payload.
- When there are translations, they are in tables like those of a save, anywhere in the payload but in one place only. The tool takes something for a table when it lists languages and has a text with a translation. If anything else about it is unusual, the tool stops, as with a save.

If you have a real asset, check these three first and correct this section. When the lengths don't fit, the message of the tool has the first 20 bytes of the file.

## What is not known

- Saves whose original language is not English. All three were written in English. The tool stops at what it would expect in another one: English is among the languages of a table, field 2 of a table is not 1, a stage text has a translation into English, or a script text has no English but a text in a language that is not in the list. This is a guess, so it may miss such a save.
- Stages with only some of the languages turned on. All three saves list all 14. The tool assumes that the list of such a stage has only its languages, in the order of the editor's columns, and that translations into the others may still be there.
- Whether the editor accepts a save that was changed outside it.
- Everything about real `.gia` files, see above.
