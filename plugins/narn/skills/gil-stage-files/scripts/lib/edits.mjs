/** Turns CSV and JSON Lines files into edits for `writeTexts`, and checks the new texts. */
import { createHash } from 'node:crypto';
import { parseCsv } from './csv.mjs';
import { LANGUAGES, SaveError } from './save.mjs';

const CODES = new Set(LANGUAGES.map(({ code }) => code));
const CODE_BY_HEADER = new Map(
  LANGUAGES.flatMap(({ code, name }) => [
    [name.toLowerCase(), code],
    [code, code],
  ]),
);

/** The headers of the editor's CSV that aren't languages. */
export const SOURCE_HEADER = 'Source';
export const KEY_HEADER = 'Text Mapping ID';
export const NEEDS_HEADER = 'Need translation?';
/** NARN can add a column with notes. A save has no place for them. */
const NOTES_HEADER = 'Context';

const hash = (text) => createHash('sha256').update(text).digest('hex');

/**
 * Gives every entry a short name: script text its Text Mapping ID, stage text the start of
 * the SHA-256 of the text (which is also how NARN's entry IDs start).
 */
export function nameEntries(save) {
  const names = new Map();
  const stage = (save.tables.stage?.entries ?? []).map((entry) => ({
    entry,
    full: hash(entry.key),
  }));
  let length = 8;
  while (new Set(stage.map(({ full }) => full.slice(0, length))).size < stage.length) length++;
  for (const { entry, full } of stage) {
    names.set(`#${full.slice(0, length)}`, { table: 'stage', entry });
  }
  for (const entry of save.tables.client?.entries ?? []) {
    names.set(entry.key, { table: 'client', entry });
  }
  return names;
}

const nothingLeftOut = () => ({ unknown: [], changedOriginals: 0, unclearRows: [], unused: [] });

function readJsonLines(name, content, names) {
  const read = { edits: [], ...nothingLeftOut() };
  content.split('\n').forEach((line, index) => {
    if (line.trim() === '') return;
    const where = `${name}, line ${index + 1}`;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw new SaveError(`${where}: this is not valid JSON.`);
    }
    const { id, ...texts } = parsed ?? {};
    if (typeof id !== 'string') throw new SaveError(`${where}: "id" is missing.`);
    for (const [code, text] of Object.entries(texts)) {
      if (!CODES.has(code)) throw new SaveError(`${where}: "${code}" is not a language code.`);
      if (typeof text !== 'string') throw new SaveError(`${where}: "${code}" must be a text.`);
      if (!text.isWellFormed()) {
        throw new SaveError(`${where}: "${code}" holds only half of a character.`);
      }
    }
    const target = names.get(id);
    if (target) read.edits.push({ table: target.table, key: target.entry.key, texts });
    else read.unknown.push(id);
  });
  return read;
}

/**
 * NARN puts an apostrophe before a text of the stage that starts with one and then a sign
 * like +, because its own import takes one off.
 */
const withoutGuard = (text) => text.replace(/^'(?='+[=+\-@\t\r])/, '');

function readMark(cell, where) {
  const mark = cell.trim().toUpperCase();
  if (mark === '') return undefined;
  if (mark !== 'TRUE' && mark !== 'FALSE') {
    throw new SaveError(`${where}: "${NEEDS_HEADER}" is "${cell}". Write TRUE or FALSE.`);
  }
  return mark === 'TRUE';
}

function readCsv(name, content, save, { withMarks }) {
  const { headers, rows, unclearRows, everyCellQuoted, brokenLine } = parseCsv(content);
  if (brokenLine) {
    throw new SaveError(
      `${name}, line ${brokenLine}: a quote inside a quoted cell has to be doubled ("").`,
    );
  }
  const find = (wanted) => headers.find((h) => h.trim().toLowerCase() === wanted.toLowerCase());
  const keyHeader = find(KEY_HEADER);
  const needsHeader = find(NEEDS_HEADER);
  const languages = headers
    .map((header) => ({ header, code: CODE_BY_HEADER.get(header.trim().toLowerCase()) }))
    .filter(({ code }) => code);
  const original = languages.find(({ code }) => code === 'en')?.header;
  if (original === undefined) {
    throw new SaveError(
      `${name}: there is no "English" column. The names of the columns have to be in English, as in the files of "export".`,
    );
  }
  const others = [keyHeader, needsHeader, find(SOURCE_HEADER), find(NOTES_HEADER)];
  const used = new Set([...others, ...languages.map(({ header }) => header)]);

  const table = keyHeader ? 'client' : 'stage';
  const byKey = new Map((save.tables[table]?.entries ?? []).map((entry) => [entry.key, entry]));
  const clean = table === 'stage' && everyCellQuoted ? withoutGuard : (text) => text;
  const read = {
    edits: [],
    ...nothingLeftOut(),
    unclearRows,
    unused: headers.filter((header) => header.trim() !== '' && !used.has(header)),
  };
  for (const row of rows) {
    const key = clean(row[keyHeader ?? original]);
    const entry = byKey.get(key);
    if (!entry) {
      if (key !== '') read.unknown.push(key);
      continue;
    }
    if (keyHeader && row[original] !== entry.source) {
      read.changedOriginals++;
      continue;
    }
    const texts = {};
    for (const { header, code } of languages) if (code !== 'en') texts[code] = clean(row[header]);
    const needsTranslation =
      withMarks && needsHeader ? readMark(row[needsHeader], `${name}, "${key}"`) : undefined;
    read.edits.push({ table, key, texts, needsTranslation });
  }
  return read;
}

/**
 * Reads one file with edits. Besides them it returns what can't be used: texts that aren't in
 * the save, script texts whose original is different there, rows and columns.
 *
 * `withMarks` also takes over the "Need translation?" column of a CSV.
 */
export function readEdits(name, content, save, names, options) {
  return /\.csv$/i.test(name)
    ? readCsv(name, content, save, options)
    : readJsonLines(name, content.replace(/^\ufeff/, ''), names);
}

const DENSE = { characters: 500, bytes: 1500 };
/** The longest text NARN accepts without a warning, by language. */
const LIMITS = {
  'zh-hans': DENSE,
  'zh-hant': DENSE,
  ja: DENSE,
  ko: DENSE,
  th: DENSE,
  vi: DENSE,
  ru: { characters: 500, bytes: 1000 },
};
export const lengthLimit = (code) => LIMITS[code] ?? { characters: 1000, bytes: 1000 };

/** Placeholders, tags and line breaks, which a translation has to keep. */
const MARKUP = /\{[^{}]*\}|<\/?[a-z]+(?:=[^<>]*)?>|\\n|\n/gi;
/** Script text can have slots like %d as well. In "50%faster" the % is ordinary text. */
const SLOTS = /%%|%[-+0#]*\d*(?:\.\d+)?[sdfgxXq](?![A-Za-z])/g;

/** A line break can't be printed as it is, and the words in {*:…} are translated. */
function nameToken(token) {
  if (token === '\n') return '(line break)';
  return token.startsWith('{*:') ? '{*:…}' : token;
}

function tokens(table, text) {
  const slots = table === 'client' ? (text.match(SLOTS) ?? []).filter((slot) => slot !== '%%') : [];
  return [...(text.match(MARKUP) ?? []), ...slots].map(nameToken).sort();
}

function difference(from, without) {
  const rest = [...without];
  return from.filter((token) => {
    const index = rest.indexOf(token);
    if (index === -1) return true;
    rest.splice(index, 1);
    return false;
  });
}

/** What is wrong with a translation, as short sentences. An empty list means nothing. */
export function checkText(table, source, code, text) {
  const problems = [];
  const limit = lengthLimit(code);
  const size = { characters: text.length, bytes: Buffer.byteLength(text) };
  const over = Object.keys(size).filter((unit) => size[unit] > limit[unit]);
  if (over.length > 0) {
    const sizes = over.map((unit) => `${size[unit]} ${unit} instead of at most ${limit[unit]}`);
    problems.push(`too long: ${sizes.join(' and ')}`);
  }
  const before = tokens(table, source);
  const after = tokens(table, text);
  const lost = difference(before, after);
  const added = difference(after, before);
  if (lost.length > 0) problems.push(`lost ${[...new Set(lost)].join(' ')}`);
  if (added.length > 0) problems.push(`added ${[...new Set(added)].join(' ')}`);
  return problems;
}
