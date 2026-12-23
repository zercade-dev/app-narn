import type { StringEntry } from '@zercade-dev/narn-shared';

/**
 * Rows as a run left them, or as the load at its end brought them. Changed by
 * hand or loaded again, a row is another object, so nothing has to be taken out
 * of here.
 */
const runResults = new WeakSet<StringEntry>();

export const isRunResult = (row: StringEntry): boolean => runResults.has(row);

export function markRunResults(rows: readonly StringEntry[]): void {
  for (const row of rows) runResults.add(row);
}
