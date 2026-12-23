/** Turns CSV and JSON Lines files into edits for `writeTexts`, and checks the new texts. */
import { createHash } from 'node:crypto';
import { parseCsv } from './csv.mjs';
import { LANGUAGES, SaveError } from './save.mjs';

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

function readJsonLines(name, content, names) {
  const edits = [];
  const unknown = [];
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
      if (!CODE_BY_HEADER.has(code) || CODE_BY_HEADER.get(code) !== code) {
        throw new SaveError(`${where}: "${code}" is not a language code.`);
      }
      if (typeof text !== 'string') throw new SaveError(`${where}: "${code}" must be a text.`);
    }
    const target = names.get(id);
    if (target) edits.push({ table: target.table, key: target.entry.key, texts });
    else unknown.push(id);
  });
  return { edits, unknown, changedOriginals: 0, malformedRows: 0 };
}

function readCsv(name, content, save) {
  const { headers, rows, malformedRows } = parseCsv(content);
  const find = (wanted) => headers.find((h) => h.trim().toLowerCase() === wanted.toLowerCase());
  const keyHeader = find(KEY_HEADER);
  const needsHeader = find(NEEDS_HEADER);
  const languages = headers
    .map((header) => ({ header, code: CODE_BY_HEADER.get(header.trim().toLowerCase()) }))
    .filter(({ code }) => code);
  const original = languages.find(({ code }) => code === 'en')?.header;
  if (!original) throw new SaveError(`${name}: there is no "English" column.`);

  const table = keyHeader ? 'client' : 'stage';
  const byKey = new Map((save.tables[table]?.entries ?? []).map((entry) => [entry.key, entry]));
  const edits = [];
  const unknown = [];
  let changedOriginals = 0;
  for (const row of rows) {
    const key = row[keyHeader ?? original];
    const entry = byKey.get(key);
    if (!entry) {
      if (key !== '') unknown.push(key);
      continue;
    }
    if (keyHeader && row[original] !== entry.source) {
      changedOriginals++;
      continue;
    }
    const texts = {};
    for (const { header, code } of languages) if (code !== 'en') texts[code] = row[header];
    const mark = needsHeader && row[needsHeader].trim().toUpperCase();
    edits.push({
      table,
      key,
      texts,
      ...(mark ? { needsTranslation: mark !== 'FALSE' } : {}),
    });
  }
  return { edits, unknown, changedOriginals, malformedRows };
}

export function readEdits(name, content, save, names) {
  return /\.csv$/i.test(name)
    ? readCsv(name, content, save)
    : readJsonLines(name, content.replace(/^\ufeff/, ''), names);
}

const DENSE = { characters: 500, bytes: 1500 };
const CYRILLIC = { characters: 500, bytes: 1000 };
const LATIN = { characters: 1000, bytes: 1000 };

/** The longest text the editor's CSV import takes, by language. */
export const LENGTH_LIMITS = {
  'zh-hans': DENSE,
  'zh-hant': DENSE,
  ja: DENSE,
  ko: DENSE,
  th: DENSE,
  vi: DENSE,
  ru: CYRILLIC,
};

export const lengthLimit = (code) => LENGTH_LIMITS[code] ?? LATIN;

/** Placeholders, tags and line breaks, which a translation has to keep. */
function tokens(text) {
  return (text.match(/\{[^{}]*\}|<\/?[a-z]+(?:=[^<>]*)?>|\\n|\n/gi) ?? [])
    .map((token) => (token === '\n' ? '(line break)' : token))
    .sort();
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
export function checkText(source, code, text) {
  const problems = [];
  const limit = lengthLimit(code);
  const size = Buffer.byteLength(text);
  if (text.length > limit.characters || size > limit.bytes) {
    problems.push(
      `longer than the editor allows (${text.length} of ${limit.characters} characters, ` +
        `${size} of ${limit.bytes} bytes)`,
    );
  }
  const lost = difference(tokens(source), tokens(text));
  const added = difference(tokens(text), tokens(source));
  if (lost.length > 0) problems.push(`lost ${[...new Set(lost)].join(' ')}`);
  if (added.length > 0) problems.push(`added ${[...new Set(added)].join(' ')}`);
  return problems;
}
