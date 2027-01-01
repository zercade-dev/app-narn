/**
 * CSV parser for the game's dialect (Miliastra Wonderland exports), plus
 * header→language-code mapping and raw-newline detection built on top of it.
 * Lives in shared so both the server importer and the frontend's pre-import
 * checks (DataTab.tsx) parse with the exact same rules — no duplicated,
 * potentially-drifting parser on the client side.
 *
 * The game wraps every cell in one pair of double quotes but does NOT escape
 * inner quotes by doubling them (it is not RFC-4180). A cell whose content is
 * `"quoted-text"` (quotes included) is written as `""quoted-text""`, never as
 * the RFC form `"""quoted-text"""`. Hand-edited files may also mix unquoted
 * cells (`"a",b`) and spaces around cells.
 *
 * Parsing rule: inside a quoted cell, a `"` closes the cell only when the next
 * non-space/tab character is a delimiter (`,`), a line break, or end of input;
 * otherwise the quote is literal content. This makes all of these round-trip:
 *   `"text"`            → text
 *   `""quoted-text""`   → "quoted-text"
 *   `""quoted, text""`  → "quoted, text"
 *   `text2`             → text2 (quotes are optional)
 *
 * Known, inherent ambiguity of the dialect: content containing a quote
 * immediately followed by a delimiter (e.g. `a","b`) cannot be distinguished
 * from a cell boundary and will mis-split. The game format itself cannot
 * represent such content unambiguously, so fidelity with the game wins over
 * strict-RFC self-consistency. `isRoundTripUnsafe` below detects such content
 * (the server's `utils/game-csv.ts` adds `findRoundTripUnsafeCells` on top).
 */
import { escapeForReimport, escapeFormulaGuard } from './formula-guard.js';
import { LANGUAGE_REGISTRY } from './types/language.js';
import { LANGUAGE_COLUMN_ALIASES } from './csv-headers.js';

export interface ParsedGameCSV {
  headers: string[];
  /** Header-keyed data rows. Cells missing from a short row default to ''. */
  rows: Record<string, string>[];
  /**
   * Count of data rows dropped because the dialect's ambiguity (see file
   * header) mis-split them: the split pushed cells past the last header column,
   * or a closing quote landed on the row's line break and cut the row short.
   * Either way a cell's content contained an unescaped quote+delimiter (e.g.
   * `","`) or quote+newline. Keeping such a row would shift every following
   * column — landing one field's content in the wrong column (notably a
   * translation fragment in the Source column), which is unrecoverable. They
   * are excluded from `rows` and reported here instead.
   */
  malformedRows: number;
}

interface RawRow {
  cells: string[];
  /** The number of cells up to the last one in quotes. */
  quotedUpTo: number;
  /**
   * The row's last cell was closed by a `"` sitting directly (modulo
   * spaces/tabs) before the row's line break. On a full-length row that is
   * simply the normal terminator; on a SHORT row it is the signature of a
   * swallowed row boundary (see `parseGameCSV`).
   */
  quoteClosedRow: boolean;
}

/** As many as a spreadsheet has. */
export const MAX_CSV_COLUMNS = 16_384;

/** Spaces before and after the quotes of a cell don't belong to the cell. */
const SPACES = /[ \t]*/y;
const PLAIN_CELL = /[^,\r\n]*/y;
/** A line can have millions of cells or quotes. These many take about a millisecond. */
const STEPS_AT_ONCE = 10_000;

/** Yields nothing now and then in a long line. Keeps one cell more than a line may have. */
function* splitRows(content: string): Generator<RawRow | undefined> {
  const end = content.length;
  /** Where the text at `from` ends that fits one of the patterns above. */
  const endOf = (pattern: RegExp, from: number): number => {
    pattern.lastIndex = from;
    pattern.test(content);
    return pattern.lastIndex;
  };
  const isDelimiter = (at: number): boolean => at >= end || ',\r\n'.includes(content[at]);

  let steps = 0;
  let cells: string[] = [];
  let quotedUpTo = 0;
  const endCell = (cell: string): void => {
    if (cells.length <= MAX_CSV_COLUMNS) cells.push(cell);
  };
  // Skip a UTF-8 BOM so the first header matches by name.
  let at = content.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (at < end) {
    if (++steps % STEPS_AT_ONCE === 0) yield undefined;
    const start = endOf(SPACES, at);
    const isQuoted = content[start] === '"';
    if (isQuoted) {
      let quote = content.indexOf('"', start + 1);
      while (quote !== -1 && !isDelimiter(endOf(SPACES, quote + 1))) {
        if (++steps % STEPS_AT_ONCE === 0) yield undefined;
        quote = content.indexOf('"', quote + 1);
      }
      // Without a closing quote the cell keeps what was read.
      endCell(content.slice(start + 1, quote === -1 ? end : quote));
      quotedUpTo = cells.length;
      at = quote === -1 ? end : endOf(SPACES, quote + 1);
    } else {
      const cellEnd = endOf(PLAIN_CELL, at);
      endCell(content.slice(at, cellEnd));
      at = cellEnd;
    }
    if (content[at] === ',') {
      at += 1;
      if (at < end) continue;
      endCell(''); // the file ends after a comma
    }
    yield { cells, quotedUpTo, quoteClosedRow: isQuoted && at < end };
    cells = [];
    quotedUpTo = 0;
    at += content.startsWith('\r\n', at) ? 2 : 1;
  }
}

const hasOddQuotes = (cell: string): boolean => cell.split('"').length % 2 === 0;

/** The header-keyed cells of a row, or nothing if its text was split at the wrong places. */
function toRecord(
  headers: readonly string[],
  { cells, quotedUpTo, quoteClosedRow }: RawRow,
): Record<string, string> | undefined {
  // A correctly-formed row has exactly `headers.length` cells. Extra cells
  // mean the row mis-split on an unescaped quote+delimiter inside a cell (the
  // dialect is not RFC-4180; see file header) if one of them has content, or if
  // the split pushed out an empty last column. That column is quoted in files of
  // the game. In others, which double the quotes of a text, the split leaves an
  // odd number of them. Importing such a row would shift every following column,
  // so drop it rather than write corrupted, column-shifted data. Other empty
  // extra cells (a stray comma) are tolerated, matching the short-row leniency.
  if (
    cells.length > headers.length &&
    (cells.length > MAX_CSV_COLUMNS ||
      quotedUpTo > headers.length ||
      cells.some((cell, c) => (c >= headers.length && cell !== '') || hasOddQuotes(cell)))
  ) {
    return undefined;
  }
  // The mirror case: the row ended EARLY, on a quote that closed the last
  // cell right at the line break. Missing trailing columns are legitimate
  // and fill with '' below, but a quote-terminated short row means that
  // quote was content and swallowed the real row boundary — the cells after
  // it land under the wrong headers, the same shift the guard above rejects.
  // A short row ending at EOF has no boundary to swallow and still imports.
  if (quoteClosedRow && cells.length < headers.length) return undefined;
  // Null-prototype record so header keys (`__proto__`, `constructor`,
  // `toString`, …) become plain own data properties — prevents prototype
  // pollution AND avoids reading an inherited non-string back out downstream
  // (a `__proto__` header otherwise leaves the value unset and yields
  // `Object.prototype` on read, crashing the formula-guard strip with a
  // `TypeError`).
  const record: Record<string, string> = Object.create(null) as Record<string, string>;
  for (let c = 0; c < headers.length; c++) {
    record[headers[c]] = cells[c] ?? '';
  }
  return record;
}

/**
 * Like {@link parseGameCSV}, but pauses after every line and within very long
 * ones. A server can serve others then, because a large file takes a while.
 */
export function* parseGameCSVByLine(
  content: string,
  { maxRows = Infinity }: { maxRows?: number } = {},
): Generator<undefined, ParsedGameCSV> {
  let headers: string[] | undefined;
  const rows: Record<string, string>[] = [];
  let malformedRows = 0;
  for (const row of splitRows(content)) {
    const isEmptyLine = row?.cells.length === 1 && row.cells[0] === '';
    if (row && !isEmptyLine) {
      if (!headers) {
        headers = row.cells;
      } else {
        if (rows.length >= maxRows) break;
        const record = toRecord(headers, row);
        if (record) rows.push(record);
        else malformedRows++;
      }
    }
    yield;
  }
  return { headers: headers ?? [], rows, malformedRows };
}

/**
 * Parses game-dialect CSV into header-keyed records.
 * `maxRows` bounds the number of DATA rows kept (memory guard); callers detect
 * overflow by passing `limit + 1` and checking `rows.length > limit`. A file has
 * too many columns if there are more headers than {@link MAX_CSV_COLUMNS}, and
 * the ones after that are missing.
 */
export function parseGameCSV(content: string, opts?: { maxRows?: number }): ParsedGameCSV {
  const lines = parseGameCSVByLine(content, opts);
  let line = lines.next();
  while (!line.done) line = lines.next();
  return line.value;
}

const isCode = (header: string): boolean =>
  LANGUAGE_REGISTRY.some((lang) => lang.code === header.toLowerCase());

/** All names a column of a language can have, in lower case. */
function languageColumnNames(): Map<string, string> {
  const nameToCode = new Map<string, string>();
  for (const lang of LANGUAGE_REGISTRY) {
    nameToCode.set(lang.code.toLowerCase(), lang.code);
    nameToCode.set(lang.name.toLowerCase(), lang.code);
    nameToCode.set(lang.nativeName.toLowerCase(), lang.code);
  }
  for (const [alias, code] of Object.entries(LANGUAGE_COLUMN_ALIASES)) {
    nameToCode.set(alias, code);
  }
  return nameToCode;
}

/** "ID" is the code of Indonesian, and also what most people call a column with ids. */
export const isCalledId = (header: string): boolean => header.trim().toLowerCase() === 'id';

/**
 * Whether the column `header`, which is called "ID", has ids in a file with the game's texts.
 * It has Indonesian only next to other codes written the same way, and not as the first
 * column, or if the project is written in Indonesian and no other column is.
 */
function hasIds(
  header: string,
  headers: string[],
  nameToCode: Map<string, string>,
  sourceLanguage?: string,
): boolean {
  const others = headers.filter((other) => !isCalledId(other));
  if (others.some((other) => nameToCode.get(other.toLowerCase()) === 'id')) return true;
  if (sourceLanguage === 'id') return false;
  const isUpperCase = header === header.toUpperCase();
  if (header === headers[0] || (!isUpperCase && header !== header.toLowerCase())) return true;
  return !others.some((other) => isCode(other) && (other === other.toUpperCase()) === isUpperCase);
}

/**
 * Builds a map of CSV header name → language code by matching against the
 * language registry (by code and by name) plus common CSV aliases. Also
 * reports headers beyond the FIRST that map to a language code already
 * claimed by an earlier header — those columns still import (last non-empty
 * cell wins per row), but the caller surfaces them as a warning so a CSV with
 * accidental duplicate language columns doesn't silently merge data.
 */
export function buildCsvColumnMap(
  headers: string[],
  sourceLanguage?: string,
): {
  colToCode: Map<string, string>;
  duplicateLanguageHeaders: string[];
} {
  const nameToCode = languageColumnNames();
  const result = new Map<string, string>();
  const codeToFirstHeader = new Map<string, string>();
  const duplicateLanguageHeaders: string[] = [];
  for (const header of headers) {
    const code = nameToCode.get(header.toLowerCase());
    if (!code) continue;
    if (isCalledId(header) && hasIds(header, headers, nameToCode, sourceLanguage)) continue;
    if (codeToFirstHeader.has(code)) {
      duplicateLanguageHeaders.push(header);
    } else {
      codeToFirstHeader.set(code, header);
    }
    result.set(header, code);
  }
  return { colToCode: result, duplicateLanguageHeaders };
}

/**
 * Returns the language codes (LANGUAGE_REGISTRY order) that have at least one
 * cell containing a raw newline byte (`\r` or `\n`) in a language-mapped CSV
 * column — as opposed to the literal two-character `\n` escape sequence game
 * text uses for an intentional in-game line break. A raw newline usually means
 * someone pasted multi-line text into a spreadsheet cell by mistake, which can
 * cause unexpected behavior in the game engine.
 */
export function findRawNewlineLanguages(
  rows: Record<string, string>[],
  colToCode: Map<string, string>,
): string[] {
  const found = new Set<string>();
  for (const row of rows) {
    for (const [header, code] of colToCode) {
      const value = row[header];
      if (value && /[\r\n]/.test(value)) found.add(code);
    }
  }
  const order = new Map(LANGUAGE_REGISTRY.map((lang, idx) => [lang.code, idx]));
  return [...found].sort(
    (a, b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER),
  );
}

/**
 * - `full`: apostrophe before any formula-trigger cell, safe to open in a spreadsheet.
 * - `reimport-safe`: only text that genuinely starts with apostrophes and a
 *   trigger gets one, so the main-text import strip restores it.
 * - `off`: cells are written exactly as stored.
 */
export type FormulaGuardMode = 'full' | 'reimport-safe' | 'off';

const GUARDS: Record<FormulaGuardMode, (value: string) => string> = {
  full: escapeFormulaGuard,
  'reimport-safe': escapeForReimport,
  off: (value) => value,
};

/**
 * Serializes rows to game-dialect CSV: every cell (headers included) wrapped
 * in exactly one pair of double quotes, inner quotes emitted literally
 * (no RFC doubling), rows joined with CRLF. `formulaGuard` picks what each cell
 * gets: see {@link FormulaGuardMode}.
 */
export function serializeGameCSV(
  headers: string[],
  rows: Record<string, string>[],
  options: { formulaGuard?: FormulaGuardMode } = {},
): string {
  const guard = GUARDS[options.formulaGuard ?? 'full'];
  const cell = (value: string): string => `"${guard(value)}"`;
  const lines: string[] = [headers.map(cell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => cell(row[h] ?? '')).join(','));
  }
  return lines.join('\r\n');
}

/**
 * A cell value is round-trip-unsafe when it contains a `"` immediately followed
 * (modulo spaces/tabs) by a `,` or a line break — the exact sequence the
 * parser's cell-closing rule treats as a cell boundary (see the file header).
 * Such content (e.g. a JSON array `["a","b"]` or a leaked LLM payload)
 * serializes fine but mis-splits on re-import, shifting every following
 * column. A trailing `"` at the cell's end is safe (it round-trips), so only an
 * *internal* quote+delimiter is flagged.
 */
const ROUNDTRIP_UNSAFE = /"[ \t]*[\r\n,]/;

export function isRoundTripUnsafe(value: string): boolean {
  return ROUNDTRIP_UNSAFE.test(value);
}
