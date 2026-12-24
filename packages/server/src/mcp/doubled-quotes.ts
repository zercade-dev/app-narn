const PLAIN_CELL = /[^",\r\n]*/y;
/** A file can have millions of cells and quotes. These many take about a millisecond. */
const STEPS_AT_ONCE = 10_000;

/**
 * Whether a library for CSV files wrote this one: it doubles the quotes inside cells. The game
 * editor writes them once, so one cell like `"Press "Start""` shows that a file is as it should be.
 */
export function* hasDoubledQuotes(csv: string): Generator<undefined, boolean> {
  const plainCell = new RegExp(PLAIN_CELL);
  let hasFound = false;
  let steps = 0;
  let at = 0;
  while (at < csv.length) {
    if (++steps % STEPS_AT_ONCE === 0) yield;
    if (csv[at] === '"') {
      let quote = csv.indexOf('"', at + 1);
      while (quote !== -1 && csv[quote + 1] === '"') {
        if (++steps % STEPS_AT_ONCE === 0) yield;
        hasFound = true;
        quote = csv.indexOf('"', quote + 2);
      }
      if (quote === -1) return false;
      at = quote + 1;
    } else {
      plainCell.lastIndex = at;
      plainCell.test(csv);
      at = plainCell.lastIndex;
    }
    if (at < csv.length && !',\r\n'.includes(csv[at]!)) return false;
    at += 1;
  }
  return hasFound;
}
