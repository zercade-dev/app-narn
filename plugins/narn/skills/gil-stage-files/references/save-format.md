# Where a stage save keeps its translations

This describes the part of a `.gil` file that `gil.mjs` reads and writes, and how each part was learned.

## Where this comes from

Only two sources were used:

- Three stage saves exported from the editor by their own creator, and the CSV files the editor exported for the same stages.
- The official Miliastra Wonderland guides: [Multi-language Text](https://act.hoyoverse.com/ys/ugc/tutorial/detail/mhk59aiqtwyk), [Importing and Exporting Saves](https://act.hoyoverse.com/ys/ugc/tutorial/course/detail/mhjuwpiubrh0) and [Client Controls and Client Scripts](https://act.hoyoverse.com/ys/ugc/tutorial/detail/mhbgxf0nynww).

Nothing here was taken from game files, from other people's format definitions or from other tools. Please keep it that way: if you add something, say which save or guide shows it.

The guides do not describe the file format, and they do not say anything about changing a save outside the editor. Keep the original save, and check a changed one in the editor before you publish it.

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

All of these are big-endian 32-bit numbers. The meaning of 1, 806, 2 and 1657 is unknown. They are the same in all three saves, so the tool stops when one of them differs. It also stops when field 35, a text table or a text is there twice, or when a language has a number it doesn't know.

The payload is a run of numbered fields in the protocol buffers wire format. Reading a save and writing it again without changes gives the same bytes in all three saves.

## The text tables

The texts are in field 35, inside field 1. Field 1 of that is the stage text and field 2 is the script text (Script Text Variables). Both tables look the same:

| Field       | Content                                                                           |
| ----------- | --------------------------------------------------------------------------------- |
| 1, repeated | One entry per text                                                                |
| 2           | 1                                                                                 |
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

An entry has either no translations or one per supported language, next to the original for script text. The order of the languages changes from entry to entry, so the tool keeps the order it finds. When an entry gets its first translation, the tool adds an empty one for every other supported language.

### Languages

1 English, 2 Simplified Chinese, 3 Traditional Chinese, 4 French, 5 German, 6 Spanish, 7 Portuguese, 8 Russian, 9 Japanese, 10 Korean, 11 Thai, 12 Vietnamese, 13 Indonesian, 14 Turkish, 15 Italian.

Learned by comparing each translation with the columns of the editor's CSV.

### Sources

1 Node Graph, 2 UI Control Group, 3 Tab, 4 Nameplate, 5 Text Bubble, 8 Custom Variable, 10 Achievement, 12 Leaderboard, 13 Loading Screen, 15 Manage Voice & Text Chat, 16 Item, 17 Faction.

Learned by comparing 1,175 rows of the "Source" column with the same texts in a save. The numbers 6 and 7 also appear in a save, but no CSV export shows their names, so the tool prints "Unknown source 6".

### Length

The tool uses the limits of NARN:

| Languages                                      | Characters | Bytes in UTF-8 |
| ---------------------------------------------- | ---------- | -------------- |
| Chinese, Japanese, Korean, Thai and Vietnamese | 500        | 1,500          |
| Russian                                        | 500        | 1,000          |
| All others                                     | 1,000      | 1,000          |

In the editor's CSV no text is above the limit in bytes, and some come close: 990 in Russian, 1,414 in Thai. But 24 texts have more than 500 characters, the longest 706. So the editor may take more characters than this.

## What is not known

- Saves whose original language is not English. All three were written in English, and the tool stops at any other: the languages of such a save would include English.
- Whether the editor checks anything else when it loads a changed save.
- `.gia` files. The guides describe them as [exported assets](https://act.hoyoverse.com/ys/ugc/tutorial/detail/mhxbd59urbfu) and do not say that translations travel with them. No such file was available, so nothing was tested with one.
