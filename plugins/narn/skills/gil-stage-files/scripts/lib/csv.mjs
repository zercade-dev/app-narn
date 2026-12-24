/**
 * The CSV files of the Miliastra Wonderland editor and of NARN.
 *
 * The editor writes ordinary CSV: a cell is quoted when it has to be, and a quote inside it
 * is doubled. NARN quotes every cell and leaves the quotes inside as they are. The editor
 * imports both, so both are read here, and files are written the way the editor writes them.
 */

const isBreak = (char) => char === '\n' || char === '\r';

/** Reads ordinary CSV. `brokenAt` is the place of a quote that ordinary CSV doesn't allow. */
function splitOrdinary(content) {
  const rows = [];
  let row = [];
  let rowStart = 0;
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
    }
    row.push(cell);
    if (at < content.length && content[at] !== ',' && !isBreak(content[at])) {
      return { brokenAt: at };
    }
    if (content[at] !== ',') {
      const isEmptyLine = at === rowStart;
      if (!isEmptyLine) rows.push(row);
      row = [];
      if (content[at] === '\r' && content[at + 1] === '\n') at++;
      rowStart = at + 1;
    }
    at++;
  }
  return { rows };
}

/**
 * Reads a file in which every cell is quoted, which is how NARN writes. There only `","`
 * separates cells and only a line break between two quotes separates rows, so a text can hold
 * any other quote. Returns nothing when the file isn't like that.
 */
function splitAllQuoted(content) {
  const file = content.trimEnd();
  if (!/^"[^]*"$/.test(file)) return undefined;
  const body = file.slice(1, -1);
  const rowEnd = body.includes('"\r\n"') ? String.raw`\r\n` : String.raw`\n`;
  const separator = `(?:,|${rowEnd})`;
  // The last quote of a separator can be the first one of another, as in `"a",","b"`. Then
  // there are two ways to read the row, and the last group is set.
  const separators = new RegExp(`"(${separator})"(?=(${separator}(?:"|$))?)`, 'g');

  const rows = [];
  let row = { cells: [], unclear: false };
  let from = 0;
  for (const match of body.matchAll(separators)) {
    const [whole, kind, other] = match;
    row.cells.push(body.slice(from, match.index));
    from = match.index + whole.length;
    if (other !== undefined) row.unclear = true;
    if (kind !== ',') {
      rows.push(row);
      row = { cells: [], unclear: other !== undefined };
    }
  }
  row.cells.push(body.slice(from));
  rows.push(row);

  const columns = rows[0].cells.length;
  if (rows[0].cells.some((header) => header.includes('"'))) return undefined;
  // A text that holds a row separator itself leaves a short row behind, next to one that can
  // look complete.
  const isShort = (index) => rows[index]?.cells.length < columns;
  return rows.map(({ cells, unclear }, i) => ({
    cells,
    unclear: i > 0 && (unclear || cells.length > columns || [i - 1, i, i + 1].some(isShort)),
  }));
}

/**
 * Reads a CSV file into rows keyed by header. A row that can be read in more than one way is
 * left out and named in `unclearRows`, counted like in a spreadsheet, where the headers are
 * row 1. A file that isn't CSV at all has a `brokenLine`.
 */
export function parseCsv(file) {
  const content = file.replace(/^\ufeff/, '');
  const { rows: ordinary, brokenAt } = splitOrdinary(content);
  const quoted = splitAllQuoted(content);
  const isEven = ordinary?.every((cells) => cells.length === ordinary[0].length);

  let rows;
  if (quoted && !isEven) {
    // Text that came from the editor keeps its doubled quotes on the way through NARN.
    rows = quoted.map((row) => ({
      ...row,
      cells: row.cells.map((cell) => cell.replaceAll('""', '"')),
    }));
  } else if (ordinary) {
    const columns = ordinary[0]?.length;
    rows = ordinary.map((cells) => ({ cells, unclear: cells.length > columns }));
  } else {
    const brokenLine = content.slice(0, brokenAt).split(/\r\n|\r|\n/).length;
    return { headers: [], rows: [], unclearRows: [], everyCellQuoted: false, brokenLine };
  }

  const headers = rows[0]?.cells ?? [];
  const unclearRows = rows.flatMap(({ unclear }, i) => (unclear ? [i + 1] : []));
  return {
    headers,
    rows: rows.slice(1).flatMap(({ cells, unclear }) => {
      if (unclear) return [];
      const row = Object.create(null);
      headers.forEach((header, i) => (row[header] = cells[i] ?? ''));
      return [row];
    }),
    unclearRows,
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
