/**
 * The CSV files of the Miliastra Wonderland editor and of NARN.
 *
 * The editor writes ordinary CSV: a cell is quoted when it has to be, and a quote inside it
 * is doubled. NARN quotes every cell and leaves the quotes inside as they are. The editor
 * imports both, so both are read here, and files are written the way the editor writes them.
 */

const isBreak = (char) => char === '\n' || char === '\r';
export const countLines = (text) => text.split(/\r\n|\r|\n/).length;

/**
 * Reads ordinary CSV. `brokenAt` is the place of a quote after which it can't be read.
 * `hasBareQuote` is for one in a cell without quotes, which no program writes.
 */
function splitOrdinary(content) {
  const rows = [];
  let hasBareQuote = false;
  let row = [];
  let number = 1;
  let at = 0;
  while (at <= content.length) {
    let cell = '';
    if (content[at] === '"') {
      const opened = at;
      let from = at + 1;
      let end = content.indexOf('"', from);
      while (end !== -1 && content[end + 1] === '"') {
        cell += content.slice(from, end + 1);
        from = end + 2;
        end = content.indexOf('"', from);
      }
      if (end === -1) return { brokenAt: opened };
      cell += content.slice(from, end);
      at = end + 1;
    } else {
      const from = at;
      while (at < content.length && content[at] !== ',' && !isBreak(content[at])) at++;
      cell = content.slice(from, at);
      hasBareQuote ||= cell.includes('"');
    }
    row.push(cell);
    if (at < content.length && content[at] !== ',' && !isBreak(content[at])) {
      return { brokenAt: at };
    }
    if (content[at] !== ',') {
      const isEmptyLine = row.length === 1 && cell.trim() === '';
      if (!isEmptyLine) rows.push({ cells: row, number });
      number++;
      row = [];
      if (content[at] === '\r' && content[at + 1] === '\n') at++;
    }
    at++;
  }
  return { rows, hasBareQuote };
}

/**
 * Reads a file in which every cell is quoted, which is how NARN writes. There only `","`
 * separates cells and only a line break between two quotes separates rows, so a text can hold
 * any other quote. Returns nothing when the file isn't like that.
 *
 * A row that can be read in more than one way is `unclear`. It is split at everything that can be
 * the end of a row, so that each row in it can be named. Nobody can count the rows after it, so
 * they have no `number`.
 */
function splitAllQuoted(content) {
  const file = content.trim();
  if (!/^"[^]*"$/.test(file)) return undefined;
  const body = file.slice(1, -1);
  const rowEnd = /"(\r?\n)(?:\s*\n)?"/.exec(body)?.[1] ?? '\n';
  // Blank lines between two rows belong to the end of the first one.
  const separator = String.raw`(?:,|${rowEnd}(?:\s*\n)?)`;
  // The last quote of a separator can be the first one of another, as in `"a",","b"`. Then
  // there are two ways to read the row, and the last group is set.
  const separators = new RegExp(`"(${separator})"(?=(${separator}(?:"|$))?)`, 'g');

  const rows = [];
  let number = countLines(content.slice(0, content.indexOf('"')));
  let row = { cells: [], unclear: false, number };
  let from = 0;
  for (const match of body.matchAll(separators)) {
    const [whole, kind, other] = match;
    row.cells.push(body.slice(from, match.index));
    from = match.index + whole.length;
    if (other !== undefined) row.unclear = true;
    if (kind !== ',') {
      rows.push(row);
      number += countLines(kind) - 1;
      row = { cells: [], unclear: other !== undefined, number };
    }
  }
  row.cells.push(body.slice(from));
  rows.push(row);

  const columns = rows[0].cells.length;
  if (rows[0].cells.some((header) => header.includes('"'))) return undefined;
  // A text that holds a row separator itself leaves a short row behind, next to one that can
  // look complete.
  const isShort = (index) => rows[index]?.cells.length < columns;
  const isUnclear = ({ cells, unclear }, i) =>
    i > 0 && (unclear || cells.length > columns || [i - 1, i, i + 1].some(isShort));
  const firstUnclear = rows.findIndex(isUnclear);
  return rows.flatMap((row, i) => {
    const number = firstUnclear === -1 || i <= firstUnclear ? row.number : undefined;
    if (!isUnclear(row, i)) return [{ cells: row.cells, number }];
    const parts = row.cells.join('","').split(/(?:^|")(?=[ \t]*[\r\n])\s+"/);
    return parts
      .map((part, n) => ({
        cells: part.split('","'),
        unclear: true,
        number: n === 0 ? number : undefined,
      }))
      .filter(({ cells }) => cells.some((cell) => cell !== ''));
  });
}

/**
 * Reads a CSV file into rows keyed by header. A short row has no key for the cells it lacks.
 * Rows are counted like in a spreadsheet, where the headers are row 1. `notes` has the number (if
 * it is known) and the cells of each row, and the headers of the cells in which a doubled quote
 * was read as one although NARN may have meant two.
 *
 * A row that can be read in more than one way is left out and is in `unclearRows` instead. Columns
 * with content but without a header are in `unnamedColumns`. A file that isn't CSV at all has a
 * `brokenLine`.
 */
export function parseCsv(file) {
  const content = file.replace(/^\ufeff/, '');
  const { rows: ordinary, brokenAt, hasBareQuote } = splitOrdinary(content);
  const quoted = splitAllQuoted(content);
  const columns = ordinary?.[0]?.cells.length;
  const isOrdinary = !hasBareQuote && ordinary?.every(({ cells }) => cells.length === columns);

  let all;
  if (quoted && !isOrdinary) {
    // Text that came from the editor keeps its doubled quotes on the way through NARN.
    all = quoted.map(({ cells, ...row }) => ({
      ...row,
      cells: cells.map((cell) => cell.replaceAll('""', '"')),
      merged: cells.map((cell) => cell.includes('""')),
    }));
  } else if (ordinary) {
    all = ordinary.map(({ cells, number }) => ({
      cells,
      unclear: cells.length > columns,
      number,
      merged: cells.map((cell) => quoted !== undefined && cell.includes('"')),
    }));
  } else {
    const brokenLine = countLines(content.slice(0, brokenAt));
    return { headers: [], rows: [], unclearRows: [], everyCellQuoted: false, brokenLine };
  }

  const headers = all[0]?.cells ?? [];
  const clear = all.slice(1).filter(({ unclear }) => !unclear);
  const isUnnamed = (i) => headers[i].trim() === '' && clear.some(({ cells }) => cells[i]?.trim());
  return {
    headers,
    rows: clear.map(({ cells }) => {
      const row = Object.create(null);
      cells.forEach((cell, i) => (row[headers[i]] = cell));
      return row;
    }),
    notes: clear.map(({ number, cells, merged }) => ({
      number,
      cells,
      mergedQuotes: headers.filter((_, i) => merged[i]),
    })),
    unclearRows: all
      .filter(({ unclear }) => unclear)
      .map(({ number, cells }) => ({ number, cells })),
    unnamedColumns: headers.flatMap((_, i) => (isUnnamed(i) ? [i + 1] : [])),
    everyCellQuoted: quoted !== undefined,
  };
}

const writeCell = (value) =>
  /[",\r\n]|^ | $/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** Writes CSV byte for byte like the editor's own export. */
export function writeCsv(headers, rows) {
  const lines = [headers, ...rows.map((row) => headers.map((header) => row[header] ?? ''))];
  return `\ufeff${lines.map((cells) => `${cells.map(writeCell).join(',')}\r\n`).join('')}`;
}
