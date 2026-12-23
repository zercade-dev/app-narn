import { useMemo, useState } from 'react';
import type { StringEntry } from '@zercade-dev/narn-shared';
import { orderByReviewSort, type EntryFilters } from '../lib/filter-entries.js';

/**
 * Rows as a run left them. Changed by hand or loaded again, a row is another
 * object, so nothing has to be taken out of here.
 */
const runResults = new WeakSet<StringEntry>();

export const isRunResult = (row: StringEntry): boolean => runResults.has(row);

export function markRunResults(rows: readonly StringEntry[]): void {
  for (const row of rows) runResults.add(row);
}

const NO_IDS: ReadonlySet<string> = new Set();

interface PageRowsOptions {
  /** Every row of the project. */
  readonly all: StringEntry[];
  /** Those the filters let through, in the order they are shown. */
  readonly matching: StringEntry[];
  readonly orderMode: EntryFilters['orderMode'];
  /** Stands for what the reader chose to see: filters, languages, page size, project. */
  readonly viewKey: string;
  readonly pageSize: number;
}

/**
 * The page of rows to show. Another view starts at page 1 again; rows that come
 * and go leave the page alone.
 *
 * A row that was on the page and stops matching only because a run changed it is
 * still shown until the reader changes the view or the page. Otherwise a list of
 * untranslated rows would run away under the pointer. Counts and bulk actions go
 * by `matching`, which does not hold these rows.
 */
export function usePageRows({ all, matching, orderMode, viewKey, pageSize }: PageRowsOptions) {
  const [page, setPage] = useState(1);
  const [prevViewKey, setPrevViewKey] = useState(viewKey);
  if (prevViewKey !== viewKey) {
    setPrevViewKey(viewKey);
    setPage(1);
  }

  const seenKey = `${page} ${viewKey}`;
  const [seen, setSeen] = useState({ key: seenKey, ids: NO_IDS });
  const seenIds = seen.key === seenKey ? seen.ids : NO_IDS;

  const rows = useMemo(() => {
    const matches = new Set(matching);
    const shown = all.filter((e) => matches.has(e) || (seenIds.has(e.id) && isRunResult(e)));
    if (shown.length === matching.length) return matching;
    return orderMode === 'custom' ? orderByReviewSort(shown) : shown;
  }, [all, matching, orderMode, seenIds]);

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageEntries = useMemo(
    () => rows.slice((safePage - 1) * pageSize, safePage * pageSize),
    [rows, safePage, pageSize],
  );
  if (pageEntries.some((e) => !seenIds.has(e.id))) {
    setSeen({ key: seenKey, ids: new Set([...seenIds, ...pageEntries.map((e) => e.id)]) });
  }

  return { rows, pageEntries, page: safePage, totalPages, setPage };
}
