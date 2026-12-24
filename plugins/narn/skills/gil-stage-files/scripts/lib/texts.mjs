/** Names the texts of a save, tells which ones NARN can read, and checks their translations. */
import { createHash } from 'node:crypto';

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
export function nameEntries({ tables: { stage, client } }) {
  const hashes = (stage?.entries ?? []).map(({ key }) => hash(key));
  let length = 8;
  while (new Set(hashes.map((full) => full.slice(0, length))).size < hashes.length) length++;
  return [
    ...hashes.map((full, i) => ({
      id: `#${full.slice(0, length)}`,
      table: 'stage',
      entry: stage.entries[i],
    })),
    ...(client?.entries ?? []).map((entry) => ({ id: entry.key, table: 'client', entry })),
  ];
}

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
const SLOTS = /%%|%[-+0#]*(?:[1-9]\d*)?(?:\.\d+)?[sdfgxXq](?![A-Za-z])/g;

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

/** The tokens of `from` that `without` doesn't have, or has less often. */
function difference(from, without) {
  const left = new Map();
  for (const token of without) left.set(token, (left.get(token) ?? 0) + 1);
  return from.filter((token) => {
    const n = left.get(token) ?? 0;
    left.set(token, n - 1);
    return n <= 0;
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
