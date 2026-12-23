/**
 * The CSV files of the Miliastra Wonderland editor and of NARN.
 *
 * The editor writes ordinary CSV: a cell is quoted when it has to be, and a quote inside it
 * is doubled. NARN quotes every cell and leaves the quotes inside as they are. The editor
 * imports both, so both are read here, and files are written the way the editor writes them.
 */

const isBreak = (char) => char === '\n' || char === '\r';

/** Drops lines with nothing on them. */
const withContent = (rows) => rows.filter((row) => row.length > 1 || row[0] !== '');

/** Reads ordinary CSV. Returns nothing when the file isn't that, so the other reader can try. */
function splitOrdinary(content) {
  const rows = [];
  let row = [];
  let at = 0;
  while (at <= content.length) {
    let cell = '';
    if (content[at] === '"') {
      let from = at + 1;
      let end = content.indexOf('"', from);
      while (end !== -1 && content[end + 1] === '"') {
        cell += content.slice(from, end + 1);
        from = end + 2;
        end = content.indexOf('"', from);
      }
      if (end === -1) return undefined;
      cell += content.slice(from, end);
      at = end + 1;
    } else {
      const from = at;
      while (at < content.length && content[at] !== ',' && !isBreak(content[at])) at++;
      cell = content.slice(from, at);
    }
    row.push(cell);
    if (at < content.length && content[at] !== ',' && !isBreak(content[at])) return undefined;
    if (content[at] !== ',') {
      rows.push(row);
      row = [];
      if (content[at] === '\r' && content[at + 1] === '\n') at++;
    }
    at++;
  }
  const filled = withContent(rows);
  return filled.every((cells) => cells.length === filled[0].length) ? filled : undefined;
}

/**
 * Reads CSV with bare quotes inside cells: a quote ends its cell only right before a comma, a
 * line break or the end. Follows NARN's own reader, and a test keeps the two equal.
 */
export function splitBareQuotes(content) {
  const rows = [];
  let cells = [];
  let cell = '';
  let inQuotes = false;
  let atCellStart = true;
  let quoteReachedBreak = false;

  const closesAt = (index) => {
    let i = index + 1;
    while (content[i] === ' ' || content[i] === '\t') i++;
    return i >= content.length || content[i] === ',' || isBreak(content[i]) ? i : -1;
  };
  const endCell = () => {
    cells.push(cell);
    cell = '';
    atCellStart = true;
  };
  const endRow = (closedByQuote) => {
    endCell();
    rows.push(Object.assign(cells, { closedByQuote }));
    cells = [];
    quoteReachedBreak = false;
  };

  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    if (inQuotes) {
      const close = char === '"' ? closesAt(i) : -1;
      if (close === -1) {
        cell += char;
      } else {
        inQuotes = false;
        quoteReachedBreak = isBreak(content[close]);
        i = close - 1;
      }
    } else if (char === ',') {
      endCell();
    } else if (isBreak(char)) {
      if (char === '\r' && content[i + 1] === '\n') i++;
      endRow(quoteReachedBreak);
    } else if (char === '"' && atCellStart) {
      inQuotes = true;
      cell = '';
      atCellStart = false;
    } else {
      cell += char;
      if (char !== ' ' && char !== '\t') atCellStart = false;
    }
  }
  if (cell.length > 0 || cells.length > 0) endRow(false);

  const [headers = [], ...rest] = withContent(rows);
  // A text with a quote right before a comma or a line break splits its row in the wrong
  // place. Such a row has too many cells, or ends too early on a quote.
  const intact = rest.filter(
    (row) =>
      !row.slice(headers.length).some((c) => c !== '') &&
      !(row.closedByQuote && row.length < headers.length),
  );
  return { headers, rows: intact, malformedRows: rest.length - intact.length };
}

/** Reads a CSV file into rows keyed by header. */
export function parseCsv(file) {
  const content = file.replace(/^\ufeff/, '');
  const ordinary = splitOrdinary(content);
  const { headers, rows, malformedRows } = ordinary
    ? { headers: ordinary[0] ?? [], rows: ordinary.slice(1), malformedRows: 0 }
    : splitBareQuotes(content);
  // Text that came from the editor keeps its doubled quotes on the way through NARN.
  const clean = (cell = '') => (ordinary ? cell : cell.replaceAll('""', '"'));
  return {
    headers,
    rows: rows.map((cells) =>
      headers.reduce((row, header, i) => {
        row[header] = clean(cells[i]);
        return row;
      }, Object.create(null)),
    ),
    malformedRows,
  };
}

const writeCell = (value) =>
  /[",\r\n]|^ | $/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** Writes CSV byte for byte like the editor's own export. */
export function writeCsv(headers, rows) {
  const lines = [headers, ...rows.map((row) => headers.map((header) => row[header] ?? ''))];
  return `\ufeff${lines.map((cells) => `${cells.map(writeCell).join(',')}\r\n`).join('')}`;
}
