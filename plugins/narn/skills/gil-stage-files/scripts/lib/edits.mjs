/** Turns CSV and JSON Lines files into edits for `writeTexts`, and checks texts. */
import { createHash } from 'node:crypto';
import { countLines, parseCsv } from './csv.mjs';
import { LANGUAGES, SaveError } from './save.mjs';

const CODES = new Set(LANGUAGES.map(({ code }) => code));

/** The headers of the editor's CSV that aren't languages. */
export const SOURCE_HEADER = 'Source';
export const KEY_HEADER = 'Text Mapping ID';
export const NEEDS_HEADER = 'Need translation?';
/** NARN can add a column with notes. A save has no place for them. */
const NOTES_HEADER = 'Context';

/** What a column is, by its header in lower case: a language code or one of the headers above. */
const COLUMNS = new Map([
  ...LANGUAGES.flatMap(({ code, name }) => [
    [name.toLowerCase(), code],
    [code, code],
  ]),
  ...[SOURCE_HEADER, KEY_HEADER, NEEDS_HEADER, NOTES_HEADER].map((h) => [h.toLowerCase(), h]),
]);

/** The start of a text, for a line that has to stay readable. */
function cut(text) {
  const start = Array.from(text.slice(0, 120)).slice(0, 60).join('');
  return start === text ? text : `${start}…`;
}
export const startOf = (text) => JSON.stringify(cut(text));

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

const nothingLeftOut = () => ({
  unknown: [],
  changedOriginals: [],
  unclearRows: [],
  incompleteRows: [],
  unusedColumns: [],
});

const holdsNul = (where) =>
  new SaveError(`${where}: there is a NUL character (\\u0000) in it. Take it out and try again.`);

/** JSON.parse takes the last of two values with the same name and doesn't say so. */
function countNames(line) {
  // Without the escaped characters first, because a repeated group runs out of stack on long texts.
  const strings = line.replace(/\\./g, '').match(/"[^"]*"(?:\s*:)?/g) ?? [];
  return strings.filter((string) => string.endsWith(':')).length;
}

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
    if (id.includes('\0')) throw holdsNul(where);
    for (const [code, text] of Object.entries(texts)) {
      if (!CODES.has(code))
        throw new SaveError(`${where}: ${startOf(code)} is not a language code.`);
      if (typeof text !== 'string') throw new SaveError(`${where}: "${code}" must be a text.`);
      if (!text.isWellFormed()) {
        throw new SaveError(`${where}: "${code}" holds only half of a character.`);
      }
      if (text.includes('\0')) throw holdsNul(where);
    }
    if (countNames(line) > Object.keys(parsed).length) {
      throw new SaveError(`${where}: a name is there twice. Keep only one of them.`);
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

/** NARN ends a cell at such a quote, also when the quote is doubled. */
const CELL_END = /"[ \t]*[,\r\n]/;
/** NARN takes an apostrophe off these texts of the stage. */
const LOSES_APOSTROPHE = /^'+[=+\-@\t\r]/;

/** Whether NARN gets the whole entry when it imports it from a CSV file written like the editor's. */
export function canNarnRead({ kind, languages }, { key, source, texts }) {
  const cells = [source, ...languages.map((code) => texts[code] ?? '')];
  // Its database has no place for a NUL character.
  if ([key, ...cells].some((cell) => CELL_END.test(cell) || cell.includes('\0'))) return false;
  if (kind === 'stage') return !cells.some((cell) => LOSES_APOSTROPHE.test(cell));
  // NARN skips script text without an ID or an original. That only matters if there is a text.
  const isSkipped = key.trim() === '' || source.trim() === '';
  return !isSkipped || cells.every((cell) => cell === '');
}

function readMark(cell, where) {
  const mark = cell.trim().toUpperCase();
  if (mark === '') return undefined;
  if (mark !== 'TRUE' && mark !== 'FALSE') {
    throw new SaveError(`${where}: "${NEEDS_HEADER}" is ${startOf(cell)}. Write TRUE or FALSE.`);
  }
  return mark === 'TRUE';
}

/** The header of each column this tool knows, by what the column is. */
function findColumns(name, headers) {
  const columns = new Map();
  for (const header of headers) {
    const column = COLUMNS.get(header.trim().toLowerCase());
    if (column === 'id' && header.trim().length === 2) {
      throw new SaveError(
        `${name}: the column "${header}" can mean two things. Call it "Indonesian" if it holds ` +
          `translations, or "${KEY_HEADER}" if it holds the IDs of script text.`,
      );
    }
    if (columns.has(column)) {
      throw new SaveError(
        `${name}: the columns "${columns.get(column)}" and "${header}" are for the same ` +
          `${CODES.has(column) ? 'language' : 'thing'}. Keep only one of them.`,
      );
    }
    if (column) columns.set(column, header);
  }
  return columns;
}

function assertCommas(name, content) {
  const separator = /^[^,\r\n]*?([;\t])/.exec(content)?.[1];
  if (!separator) return;
  throw new SaveError(
    `${name}: the cells are separated by ${separator === ';' ? 'semicolons' : 'tabs'}. ` +
      'Save the file as CSV with commas and try again.',
  );
}

/** Names a row by its number, if that is known, and the first cells that aren't empty. */
function nameRow(file, { number, cells }) {
  const row = number === undefined ? file : `${file}, row ${number}`;
  const start = cells.filter((cell) => cell !== '').slice(0, 3);
  return start.length > 0 ? `${row}: ${start.map(startOf).join(', ')}` : row;
}

const countQuotes = (text) => text.split('"').length;

function readCsv(name, content, save, { withMarks }) {
  const { headers, rows, notes, everyCellQuoted, brokenLine, ...found } = parseCsv(content);
  const columns = findColumns(name, headers);
  const original = columns.get('en');
  if (original === undefined) assertCommas(name, content);
  if (brokenLine) {
    throw new SaveError(
      `${name}, line ${brokenLine}: a quote inside a quoted cell has to be doubled ("").`,
    );
  }
  if (original === undefined) {
    throw new SaveError(
      `${name}: there is no "English" column. The names of the columns have to be in English, as in the files of "export".`,
    );
  }
  const keyHeader = columns.get(KEY_HEADER);
  const needsHeader = columns.get(NEEDS_HEADER);
  const languages = [...columns].filter(([column]) => CODES.has(column) && column !== 'en');

  const table = keyHeader ? 'client' : 'stage';
  const byKey = new Map((save.tables[table]?.entries ?? []).map((entry) => [entry.key, entry]));
  const clean = table === 'stage' && everyCellQuoted ? withoutGuard : (text) => text;
  const known = new Set(columns.values());
  const read = {
    edits: [],
    ...nothingLeftOut(),
    unclearRows: found.unclearRows.map((row) => nameRow(name, row)),
    unusedColumns: [
      ...headers
        .filter((header) => header.trim() !== '' && !known.has(header))
        .map((header) => `${name}, column ${startOf(header)}`),
      ...found.unnamedColumns.map((number) => `${name}, column ${number} (no name)`),
    ],
  };
  rows.forEach((row, i) => {
    const { mergedQuotes } = notes[i];
    const source = row[original] ?? '';
    const key = clean(row[keyHeader ?? original] ?? '');
    const entry = byKey.get(key);
    const given = languages.filter(([, header]) => row[header] !== undefined);
    if (!entry || (keyHeader && source !== entry.source)) {
      if (key === '' || source === '') {
        const hasText = given.some(([, header]) => row[header] !== '');
        if (key !== '' || hasText) read.incompleteRows.push(nameRow(name, notes[i]));
      } else if (entry) read.changedOriginals.push({ entry });
      else read.unknown.push(key);
      return;
    }
    const texts = Object.fromEntries(given.map(([code, header]) => [code, clean(row[header])]));
    const unsure = given
      .filter(([, header]) => mergedQuotes.includes(header))
      .map(([code]) => code)
      .filter((code) => countQuotes(texts[code]) !== countQuotes(entry.source));
    const needsTranslation =
      withMarks && needsHeader
        ? readMark(row[needsHeader] ?? '', `${name}, ${startOf(key)}`)
        : undefined;
    read.edits.push({ table, key, texts, unsure, needsTranslation });
  });
  return read;
}

/**
 * Reads one file with edits. Besides them it returns what can't be used: texts that aren't in
 * the save, script texts whose original is different there, rows and columns. `unsure` in an edit
 * lists the languages in which nobody can tell whether the text has one quote or two.
 *
 * `withMarks` also takes over the "Need translation?" column of a CSV.
 */
export function readEdits(name, content, save, names, options) {
  const nulAt = content.indexOf('\0');
  if (nulAt !== -1) throw holdsNul(`${name}, line ${countLines(content.slice(0, nulAt))}`);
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

/** Characters nobody sees, except tabs and line breaks. */
const CONTROLS = /[^\P{Cc}\t\r\n]/gu;

/** A line break can't be printed as it is, and the words in {*:…} are translated. */
function nameToken(token) {
  if (token === '\n') return '(line break)';
  return token.startsWith('{*:') ? '{*:…}' : token;
}

function tokens(table, text) {
  const slots = table === 'client' ? (text.match(SLOTS) ?? []).filter((slot) => slot !== '%%') : [];
  const controls = text.match(CONTROLS) ?? [];
  return [...(text.match(MARKUP) ?? []), ...slots, ...controls].map(nameToken).sort();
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

/** Both ends of a long tag, because the difference can be at either of them. */
function shorten(token) {
  if (cut(token) === token) return token;
  const start = Array.from(token.slice(0, 80)).slice(0, 40);
  const end = Array.from(token.slice(-30)).slice(-15);
  return `${start.join('')}…${end.join('')}`;
}

const SHOWN_TOKENS = 5;

function listTokens(all) {
  const different = [...new Set(all)];
  const left = different.length - SHOWN_TOKENS;
  const shown = different.slice(0, SHOWN_TOKENS).map(shorten).join(' ');
  return left > 0 ? `${shown} and ${left} more` : shown;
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
  if (lost.length > 0) problems.push(`lost ${listTokens(lost)}`);
  if (added.length > 0) problems.push(`added ${listTokens(added)}`);
  if (LOSES_APOSTROPHE.test(text) && !source.startsWith("'")) {
    problems.push(
      "starts with an apostrophe that NARN's export for spreadsheets adds. Use the normal export of NARN",
    );
  }
  if (text.trim() === '' && source.trim() !== '') problems.push('only spaces');
  return problems;
}
