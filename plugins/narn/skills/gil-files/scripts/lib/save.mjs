/**
 * Reads the translatable text of a stage save and writes translations into a copy of it.
 *
 * The layout is described in ../../references/save-format.md, with how each part was learned.
 * Only the texts, and the needs-translation mark when asked, are ever written. Everything
 * else in the file is carried over as the original bytes.
 */
import {
  bodyField,
  joinBytes,
  numberField,
  readFields,
  readPackedNumbers,
  sameBytes,
} from './wire.mjs';

export class SaveError extends Error {
  name = 'SaveError';
}

/** Language numbers used in a save, with the codes and names NARN uses. */
export const LANGUAGES = [
  { id: 1, code: 'en', name: 'English' },
  { id: 2, code: 'zh-hans', name: 'Simplified Chinese' },
  { id: 3, code: 'zh-hant', name: 'Traditional Chinese' },
  { id: 4, code: 'fr', name: 'French' },
  { id: 5, code: 'de', name: 'German' },
  { id: 6, code: 'es', name: 'Spanish' },
  { id: 7, code: 'pt-br', name: 'Portuguese' },
  { id: 8, code: 'ru', name: 'Russian' },
  { id: 9, code: 'ja', name: 'Japanese' },
  { id: 10, code: 'ko', name: 'Korean' },
  { id: 11, code: 'th', name: 'Thai' },
  { id: 12, code: 'vi', name: 'Vietnamese' },
  { id: 13, code: 'id', name: 'Indonesian' },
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

/** The original language. Every save seen so far was written in English. */
const ORIGINAL_LANGUAGE = 'en';

const CODE_BY_ID = new Map(LANGUAGES.map(({ id, code }) => [id, code]));
const ID_BY_CODE = new Map(LANGUAGES.map(({ id, code }) => [code, id]));

const HEADER_BYTES = 20;
const TRAILER_BYTES = 4;
const HEADER_MARK = 806;
const TRAILER_MARK = 0x679;

const TEXTS_FIELD = 35;
const TABLES_FIELD = 1;
const TABLE_FIELDS = { stage: 1, client: 2 };

const ENTRY_FIELD = 1;
const TABLE_LANGUAGES_FIELD = 3;

const KEY_FIELD = 1;
const TRANSLATION_FIELD = 3;
const NEEDS_TRANSLATION_FIELD = 4;
const SOURCES_FIELD = 501;

const LANGUAGE_FIELD = 1;
const TEXT_FIELD = 2;

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();

/** Takes the payload out of the file, after checking that its lengths and marks fit. */
function readPayload(file) {
  const tooSmall = file.length < HEADER_BYTES + TRAILER_BYTES;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (tooSmall || view.getUint32(8) !== HEADER_MARK) {
    throw new SaveError('This is not a stage save this tool knows.');
  }
  const payloadLength = file.length - HEADER_BYTES - TRAILER_BYTES;
  if (view.getUint32(0) !== file.length - 4 || view.getUint32(16) !== payloadLength) {
    throw new SaveError('The file is damaged or was cut short: its length does not match.');
  }
  if (view.getUint32(file.length - TRAILER_BYTES) !== TRAILER_MARK) {
    throw new SaveError('This save has a layout this tool does not know.');
  }
  return file.subarray(HEADER_BYTES, HEADER_BYTES + payloadLength);
}

/** Puts a new payload into the file's own header and ending, with the two lengths updated. */
function wrapPayload(file, payload) {
  const out = joinBytes([
    file.subarray(0, HEADER_BYTES),
    payload,
    file.subarray(file.length - TRAILER_BYTES),
  ]);
  const view = new DataView(out.buffer);
  view.setUint32(0, out.length - 4);
  view.setUint32(16, payload.length);
  return out;
}

const only = (fields, number) => fields.find((f) => f.number === number && f.type === 2);

function readTranslation(field) {
  const parts = readFields(field.body);
  const language = parts.find((f) => f.number === LANGUAGE_FIELD && f.type === 0);
  const text = only(parts, TEXT_FIELD);
  return {
    code: CODE_BY_ID.get(language?.value),
    text: text ? decoder.decode(text.body) : '',
    parts,
  };
}

function readEntry(kind, field) {
  const fields = readFields(field.body);
  const key = decoder.decode(only(fields, KEY_FIELD)?.body ?? new Uint8Array());
  const all = {};
  for (const translation of fields) {
    if (translation.number !== TRANSLATION_FIELD || translation.type !== 2) continue;
    const { code, text } = readTranslation(translation);
    if (code) all[code] = text;
  }
  const { [ORIGINAL_LANGUAGE]: original, ...texts } = all;
  const mark = fields.find((f) => f.number === NEEDS_TRANSLATION_FIELD && f.type === 0);
  const sources = only(fields, SOURCES_FIELD);
  return {
    key,
    /** The original text. A stage text is its own key; script text has a separate one. */
    source: kind === 'stage' ? key : (original ?? ''),
    texts,
    needsTranslation: Boolean(mark?.value),
    sources: sources
      ? readPackedNumbers(sources.body).map(
          (code) => SOURCE_LABELS.get(code) ?? `Unknown source ${code}`,
        )
      : [],
    body: field.body,
  };
}

function readTable(kind, field) {
  const fields = readFields(field.body);
  const languages = only(fields, TABLE_LANGUAGES_FIELD);
  return {
    kind,
    /** The languages turned on for this save, as codes, in the order the save lists them. */
    languages: languages
      ? readPackedNumbers(languages.body)
          .map((id) => CODE_BY_ID.get(id))
          .filter(Boolean)
      : [],
    entries: fields
      .filter((f) => f.number === ENTRY_FIELD && f.type === 2)
      .map((f) => readEntry(kind, f)),
  };
}

/**
 * Reads a save. `tables.stage` is the text the editor lists for the stage, `tables.client`
 * the Script Text Variables. Either can be missing.
 */
export function openSave(file) {
  const payload = readPayload(file);
  try {
    const texts = only(readFields(payload), TEXTS_FIELD);
    const holder = texts && only(readFields(texts.body), TABLES_FIELD);
    const tables = {};
    for (const [kind, number] of Object.entries(TABLE_FIELDS)) {
      const field = holder && only(readFields(holder.body), number);
      if (field) tables[kind] = readTable(kind, field);
    }
    if (!tables.stage && !tables.client) {
      throw new SaveError('This file has no text table, so there is nothing to translate in it.');
    }
    return { file, payload, tables };
  } catch (error) {
    if (error instanceof SaveError) throw error;
    throw new SaveError(`This save has a layout this tool does not know (${error.message}).`);
  }
}

function writeTranslation(code, text, parts = []) {
  const known = [numberField(LANGUAGE_FIELD, ID_BY_CODE.get(code))];
  if (text !== '') known.push(bodyField(TEXT_FIELD, encoder.encode(text)));
  const unknown = parts.filter((f) => f.number !== LANGUAGE_FIELD && f.number !== TEXT_FIELD);
  return bodyField(TRANSLATION_FIELD, joinBytes([...known, ...unknown.map((f) => f.raw)]));
}

/** Rebuilds one entry with new texts, keeping the order of everything already in it. */
function writeEntry(entry, change, languages) {
  const pending = new Map(Object.entries(change.texts));
  const out = [];
  let hasTranslations = false;
  let afterTranslations = -1;
  for (const field of readFields(entry.body)) {
    if (field.number === NEEDS_TRANSLATION_FIELD && change.needsTranslation !== undefined) continue;
    if (field.number === TRANSLATION_FIELD && field.type === 2) {
      hasTranslations = true;
      const { code, parts } = readTranslation(field);
      const isNew = pending.has(code);
      out.push({
        number: 3,
        raw: isNew ? writeTranslation(code, pending.get(code), parts) : field.raw,
      });
      pending.delete(code);
      afterTranslations = out.length;
    } else {
      out.push(field);
    }
  }
  // The editor stores either no translations or one record per supported language.
  const missing = hasTranslations
    ? [...pending.keys()]
    : pending.size > 0
      ? [...languages].sort((a, b) => ID_BY_CODE.get(a) - ID_BY_CODE.get(b))
      : [];
  const records = missing.map((code) => ({
    number: TRANSLATION_FIELD,
    raw: writeTranslation(code, pending.get(code) ?? ''),
  }));
  const firstAfter = (number) => {
    const index = out.findIndex((f) => f.number > number);
    return index === -1 ? out.length : index;
  };
  out.splice(hasTranslations ? afterTranslations : firstAfter(TRANSLATION_FIELD), 0, ...records);
  if (change.needsTranslation) {
    out.splice(firstAfter(NEEDS_TRANSLATION_FIELD), 0, {
      number: NEEDS_TRANSLATION_FIELD,
      raw: numberField(NEEDS_TRANSLATION_FIELD, 1),
    });
  }
  return joinBytes(out.map((f) => f.raw));
}

/** Writes the file again, replacing the entries in `changes` and copying everything else. */
function render(save, changes) {
  const replaceBody = (fields, number, write) =>
    joinBytes(
      fields.map((f) =>
        f.number === number && f.type === 2 ? bodyField(number, write(f)) : f.raw,
      ),
    );
  const writeTable = (kind, field) => {
    let index = 0;
    const table = save.tables[kind];
    return replaceBody(readFields(field.body), ENTRY_FIELD, (f) => {
      const entry = table.entries[index++];
      const change = changes.get(entry);
      return change ? writeEntry(entry, change, table.languages) : f.body;
    });
  };
  const payload = replaceBody(readFields(save.payload), TEXTS_FIELD, (texts) =>
    replaceBody(readFields(texts.body), TABLES_FIELD, (holder) =>
      joinBytes(
        readFields(holder.body).map((f) => {
          const kind = Object.keys(TABLE_FIELDS).find((k) => TABLE_FIELDS[k] === f.number);
          return kind && f.type === 2 ? bodyField(f.number, writeTable(kind, f)) : f.raw;
        }),
      ),
    ),
  );
  return wrapPayload(save.file, payload);
}

function checkLanguage(table, code) {
  if (code === ORIGINAL_LANGUAGE) {
    throw new SaveError('The original text can only be changed in the editor, not in the save.');
  }
  if (!ID_BY_CODE.has(code)) throw new SaveError(`"${code}" is not a language code of this tool.`);
  if (!table.languages.includes(code)) {
    throw new SaveError(
      `This save does not support ${code}. Turn it on in the editor first: ` +
        'Manage Multi-language Text > Supported Languages.',
    );
  }
}

/** Keeps the parts of an edit that change something, counting what was left out and why. */
function planEdit(entry, edit, options, result) {
  const texts = {};
  for (const [code, text] of Object.entries(edit.texts)) {
    const current = entry.texts[code] ?? '';
    if (text === current) continue;
    if (text === '' && !options.allowEmpty) result.skippedEmpty++;
    else if (current !== '' && options.onlyMissing) result.keptExisting++;
    else texts[code] = text;
  }
  const mark = edit.needsTranslation;
  const changesMark = mark !== undefined && mark !== entry.needsTranslation;
  if (Object.keys(texts).length === 0 && !changesMark) return undefined;
  return { texts, ...(changesMark ? { needsTranslation: mark } : {}) };
}

/** Reads the new file back and makes sure it holds the asked changes and nothing else. */
function checkWritten(save, file, changes) {
  const written = openSave(file);
  const describe = (entry, change) =>
    JSON.stringify([
      entry.key,
      entry.source,
      change?.needsTranslation ?? entry.needsTranslation,
      entry.sources,
      LANGUAGES.map(({ code }) => change?.texts[code] ?? entry.texts[code] ?? ''),
    ]);
  for (const [kind, table] of Object.entries(save.tables)) {
    const after = written.tables[kind]?.entries ?? [];
    const matches =
      after.length === table.entries.length &&
      table.entries.every((entry, i) => describe(entry, changes.get(entry)) === describe(after[i]));
    if (!matches) {
      throw new SaveError('The new file did not read back as expected. Nothing was written.');
    }
  }
}

/**
 * Returns a new file with the edits applied, and a count of what happened. An edit names a
 * table and a key, with `texts` by language code and, optionally, `needsTranslation`.
 *
 * Options: `allowEmpty` lets an empty text erase a translation, `onlyMissing` leaves
 * translations that already exist alone.
 */
export function writeTexts(save, edits, options = {}) {
  const result = { file: save.file, changed: 0, skippedEmpty: 0, keptExisting: 0, notFound: [] };
  if (!sameBytes(render(save, new Map()), save.file)) {
    throw new SaveError(
      'This save is stored in a way this tool cannot reproduce exactly. Nothing was written.',
    );
  }
  const byKey = {};
  for (const [kind, table] of Object.entries(save.tables)) {
    byKey[kind] = new Map(table.entries.map((entry) => [entry.key, entry]));
  }
  const changes = new Map();
  for (const edit of edits) {
    const entry = byKey[edit.table]?.get(edit.key);
    if (!entry) {
      result.notFound.push({ table: edit.table, key: edit.key });
      continue;
    }
    for (const code of Object.keys(edit.texts)) checkLanguage(save.tables[edit.table], code);
    const change = planEdit(entry, edit, options, result);
    if (!change) continue;
    const earlier = changes.get(entry);
    changes.set(entry, { ...earlier, ...change, texts: { ...earlier?.texts, ...change.texts } });
  }
  if (changes.size === 0) return result;
  const file = render(save, changes);
  checkWritten(save, file, changes);
  return { ...result, file, changed: changes.size };
}
