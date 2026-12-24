/**
 * Reads the translatable text of a stage save or an exported asset.
 *
 * The layout is described in ../../references/save-format.md, with how each part was learned.
 */
import { findTexts } from './objects.mjs';
import { attempt, listOf, numberIn, readFields, readPackedNumbers, readText } from './wire.mjs';

export class SaveError extends Error {
  name = 'SaveError';
}

/**
 * Language numbers used in a save, with the codes and names NARN uses. In the order of the
 * columns in the editor.
 */
export const LANGUAGES = [
  { id: 1, code: 'en', name: 'English' },
  { id: 2, code: 'zh-hans', name: 'Simplified Chinese' },
  { id: 3, code: 'zh-hant', name: 'Traditional Chinese' },
  { id: 10, code: 'ko', name: 'Korean' },
  { id: 9, code: 'ja', name: 'Japanese' },
  { id: 6, code: 'es', name: 'Spanish' },
  { id: 4, code: 'fr', name: 'French' },
  { id: 8, code: 'ru', name: 'Russian' },
  { id: 11, code: 'th', name: 'Thai' },
  { id: 12, code: 'vi', name: 'Vietnamese' },
  { id: 5, code: 'de', name: 'German' },
  { id: 13, code: 'id', name: 'Indonesian' },
  { id: 7, code: 'pt-br', name: 'Portuguese' },
  { id: 14, code: 'tr', name: 'Turkish' },
  { id: 15, code: 'it', name: 'Italian' },
];

/** The "Source" labels of the editor's own CSV export, by the number stored in the save. */
export const SOURCE_LABELS = new Map([
  [1, 'Node Graph'],
  [2, 'UI Control Group'],
  [3, 'Tab'],
  [4, 'Nameplate'],
  [5, 'Text Bubble'],
  [8, 'Custom Variable'],
  [10, 'Achievement'],
  [12, 'Leaderboard'],
  [13, 'Loading Screen'],
  [15, 'Manage Voice & Text Chat'],
  [16, 'Item'],
  [17, 'Faction'],
]);

/** The objects with texts of these two sources. The editor's own names for them are unknown. */
const UNNAMED_SOURCES = new Map([
  [6, ' (map marker)'],
  [7, ' (shop)'],
]);

/** The original language. Every save seen so far was written in English. */
const ORIGINAL_LANGUAGE = 'en';

const CODE_BY_ID = new Map(LANGUAGES.map(({ id, code }) => [id, code]));

const HEADER_BYTES = 20;
const TRAILER_BYTES = 4;
const HEADER_MARK = 806;
const TRAILER_MARK = 0x679;

const TEXTS_FIELD = 35;
const TABLES_FIELD = 1;
const TABLE_FIELDS = { stage: 1, client: 2 };

const ENTRY_FIELD = 1;
/** 1 in every table seen so far. That may be the number of the original language. */
const TABLE_NUMBER_FIELD = 2;
const TABLE_LANGUAGES_FIELD = 3;

const KEY_FIELD = 1;
const TRANSLATION_FIELD = 3;
const NEEDS_TRANSLATION_FIELD = 4;
const SOURCES_FIELD = 501;

const LANGUAGE_FIELD = 1;
const TEXT_FIELD = 2;

const isTooSmall = (file) => file.length < HEADER_BYTES + TRAILER_BYTES;
const viewOf = (file) => new DataView(file.buffer, file.byteOffset, file.byteLength);
const payloadIn = (file) => file.subarray(HEADER_BYTES, file.length - TRAILER_BYTES);
const hasItsLengths = (file) =>
  viewOf(file).getUint32(0) === file.length - 4 &&
  viewOf(file).getUint32(16) === payloadIn(file).length;

/** Takes the payload out of a save, after checking that its lengths and marks fit. */
function readPayload(file) {
  const view = viewOf(file);
  if (isTooSmall(file) || view.getUint32(8) !== HEADER_MARK) {
    throw new SaveError('This is not a stage save this tool knows.');
  }
  if (!hasItsLengths(file)) {
    throw new SaveError('The file is damaged or was cut short: its length does not match.');
  }
  // Nobody knows what these numbers mean, but every save seen so far has them.
  const isKnown =
    view.getUint32(4) === 1 &&
    view.getUint32(12) === 2 &&
    view.getUint32(file.length - TRAILER_BYTES) === TRAILER_MARK;
  if (!isKnown) throw new SaveError('This save has a layout this tool does not know.');
  return payloadIn(file);
}

const nameSource = (code) =>
  SOURCE_LABELS.get(code) ?? `Unknown source ${code}${UNNAMED_SOURCES.get(code) ?? ''}`;

/** The one field with this number. No save has had any of these twice in one place. */
function only(fields, number) {
  const [field, another] = listOf(fields, number);
  if (another) throw new Error(`field ${number} is there twice`);
  return field;
}

const notEnglish = () =>
  new SaveError('This file was probably not written in English. This tool cannot handle that yet.');

function codeOf(language) {
  if (!CODE_BY_ID.has(language)) {
    throw new SaveError(`This file has a language this tool does not know (number ${language}).`);
  }
  return CODE_BY_ID.get(language);
}

function readTranslation(field) {
  const parts = readFields(field.body);
  const text = only(parts, TEXT_FIELD);
  // A save leaves out what is 0 or empty.
  const language = numberIn(parts, LANGUAGE_FIELD) ?? 0;
  return { language, text: text ? readText(text.body) : '' };
}

function readEntry(kind, field, languages) {
  const fields = readFields(field.body);
  const key = readText(only(fields, KEY_FIELD)?.body ?? new Uint8Array());
  const all = {};
  for (const translation of listOf(fields, TRANSLATION_FIELD)) {
    const { language, text } = readTranslation(translation);
    const code = codeOf(language);
    if (code in all) throw new Error('a text has two translations into the same language');
    all[code] = text;
  }
  const { [ORIGINAL_LANGUAGE]: original, ...texts } = all;
  // Script text has its original next to the translations, stage text only has translations there.
  const isEnglish =
    kind === 'stage'
      ? original === undefined
      : original !== undefined || Object.keys(texts).every((code) => languages.includes(code));
  if (!isEnglish) throw notEnglish();
  const sources = only(fields, SOURCES_FIELD);
  return {
    key,
    /** The original text. A stage text is its own key; script text has a separate one. */
    source: kind === 'stage' ? key : (original ?? ''),
    texts,
    needsTranslation: Boolean(numberIn(fields, NEEDS_TRANSLATION_FIELD)),
    sources: sources ? readPackedNumbers(sources.body).map(nameSource) : [],
  };
}

function readLanguages(field) {
  const codes = (field ? readPackedNumbers(field.body) : []).map(codeOf);
  if (codes.includes(ORIGINAL_LANGUAGE)) throw notEnglish();
  if (new Set(codes).size < codes.length) throw new Error('a language is there twice');
  return codes;
}

function readTable(kind, field) {
  const fields = readFields(field.body);
  const languages = readLanguages(only(fields, TABLE_LANGUAGES_FIELD));
  if (numberIn(fields, TABLE_NUMBER_FIELD) !== 1) throw notEnglish();
  const entries = listOf(fields, ENTRY_FIELD).map((f) => readEntry(kind, f, languages));
  const keys = new Set();
  for (const { key } of entries) {
    if (keys.has(key)) {
      throw new SaveError(
        `${JSON.stringify(key)} is in this file twice, and this tool cannot tell the two apart.`,
      );
    }
    keys.add(key);
  }
  return {
    kind,
    /** The languages turned on for this save, as codes, in the order the save lists them. */
    languages,
    entries,
  };
}

function readTables(fields) {
  const tables = {};
  for (const [kind, number] of Object.entries(TABLE_FIELDS)) {
    const field = only(fields, number);
    if (field) tables[kind] = readTable(kind, field);
  }
  return tables;
}

/** Runs `read` and says that the layout is unknown when it stumbles over the data. */
function readLayout(what, read) {
  try {
    return read();
  } catch (error) {
    if (error instanceof SaveError) throw error;
    throw new SaveError(`This ${what} has a layout this tool does not know (${error.message}).`);
  }
}

/**
 * Reads a save. `tables.stage` is the text the editor lists for the stage, `tables.client`
 * the Script Text Variables. Either can be missing.
 */
export function openSave(file) {
  const payload = readPayload(file);
  return readLayout('save', () => {
    let holder = payload;
    for (const number of [TEXTS_FIELD, TABLES_FIELD]) {
      holder = only(readFields(holder), number)?.body ?? new Uint8Array();
    }
    const tables = readTables(readFields(holder));
    if (!tables.stage && !tables.client) {
      throw new SaveError(
        'This save has no list of texts. In the editor, open "Manage Multi-language Text", ' +
          'press "Refresh List" and export the save again.',
      );
    }
    return { tables, holdsTranslations: true };
  });
}

const isKnown = (language) => CODE_BY_ID.has(language);

/** The languages these bytes list if they are a text table. Of something else, any numbers or none. */
const listedLanguages = (body) =>
  attempt(() =>
    listOf(readFields(body), TABLE_LANGUAGES_FIELD).flatMap((f) => readPackedNumbers(f.body)),
  ) ?? [];

/**
 * Whether these bytes are a text table: they list languages, and one of the entries has a
 * translation. When something else about it is unusual, reading it says so, as with a save.
 */
function isTable(body) {
  const isTranslated = (entry) =>
    attempt(() => {
      const fields = readFields(entry.body);
      readText(only(fields, KEY_FIELD).body);
      return listOf(fields, TRANSLATION_FIELD).some((f) => isKnown(readTranslation(f).language));
    });
  return (
    listedLanguages(body).some(isKnown) && listOf(readFields(body), ENTRY_FIELD).some(isTranslated)
  );
}

/** The text tables in each place that has some, at any depth. */
function findTables(payload) {
  const found = [];
  const waiting = [payload];
  while (waiting.length > 0) {
    const body = waiting.pop();
    const fields = (attempt(() => readFields(body)) ?? []).filter((f) => f.type === 2);
    const maybe = fields.filter((f) => Object.values(TABLE_FIELDS).includes(f.number));
    const translated = maybe.filter((f) => isTable(f.body));
    // The other table of a place lists the same languages, and may have no translations yet.
    const lists = new Set(translated.map((f) => String(listedLanguages(f.body))));
    const tables = new Set(maybe.filter((f) => lists.has(String(listedLanguages(f.body)))));
    if (tables.size > 0) found.push([...tables]);
    for (const field of fields) if (!tables.has(field)) waiting.push(field.body);
  }
  return found;
}

/**
 * Reads an exported asset. Nobody has tried this with a real one yet: it expects the lengths of a
 * save around the data, and the objects or the text table of a save somewhere in it.
 *
 * With a text table, an asset works like a save. Without one, `holdsTranslations` is false and
 * `tables.stage` lists the texts found in its objects.
 */
export function openAsset(file) {
  if (file.length === 0) throw new SaveError('This .gia file is empty.');
  const payload = payloadIn(file);
  const isLikeSave = !isTooSmall(file) && hasItsLengths(file);
  if (!isLikeSave || !attempt(() => readFields(payload))) {
    const start = Array.from(file.subarray(0, HEADER_BYTES), (b) =>
      b.toString(16).padStart(2, '0'),
    );
    throw new SaveError(
      "This .gia file isn't built like a stage save, so this tool can't read it. " +
        'Use the save of a stage that has the asset in it. ' +
        `If you report this, add that the file starts with ${start.join(' ')}.`,
    );
  }
  const [found, another] = findTables(payload);
  if (another) {
    throw new SaveError(
      'This asset has two places with translations, and this tool cannot tell which one counts.',
    );
  }
  if (found) {
    return { tables: readLayout('asset', () => readTables(found)), holdsTranslations: true };
  }
  const languages = LANGUAGES.map(({ code }) => code).filter((code) => code !== ORIGINAL_LANGUAGE);
  const entries = findTexts(payload).map(({ text, sources }) => ({
    key: text,
    source: text,
    texts: {},
    needsTranslation: true,
    sources: sources.map(nameSource),
  }));
  return { tables: { stage: { kind: 'stage', languages, entries } }, holdsTranslations: false };
}

/** Stops when a save can't have texts in this language. */
export function assertSupported(table, code) {
  const codes = LANGUAGES.map((language) => language.code);
  if (!codes.includes(code)) {
    throw new SaveError(`"${code}" is not a language code. Use: ${codes.join(', ')}.`);
  }
  if (code === ORIGINAL_LANGUAGE) {
    throw new SaveError('Leave out "en": it is the original text, which every line shows.');
  }
  if (!table.languages.includes(code)) {
    throw new SaveError(
      `This save does not support ${code}. Turn it on in the editor first: ` +
        'Manage Multi-language Text > Supported Languages.',
    );
  }
}
