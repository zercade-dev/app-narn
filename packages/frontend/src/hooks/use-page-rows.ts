import { useEffect, useMemo, useState } from 'react';
import type { StringEntry } from '@zercade-dev/narn-shared';
import { orderByReviewSort, type EntryFilters } from '../lib/filter-entries.js';
import { isRunResult } from '../lib/run-results.js';

interface PageRowsOptions {
  /** Every row of the project. */
  readonly all: StringEntry[];
  /** Those the filters let through, in the order they are shown. */
  readonly matching: StringEntry[];
  /** The one with an open editor: it stays on the page, whatever is stored for it. */
  readonly editedId?: string | null;
  readonly orderMode: EntryFilters['orderMode'];
  /** Stands for what the reader chose to see: filters, languages, page size, project. */
  readonly viewKey: string;
  readonly pageSize: number;
}

/** Where the reader is. */
interface Place extends Pick<PageRowsOptions, 'viewKey' | 'orderMode'> {
  /** How many matching rows come before the page. */
  readonly start: number;
  /** What the page showed last. */
  readonly shown: StringEntry[];
}

const NO_ROWS: StringEntry[] = [];

/** The page that began at `start` and showed `shown`, with the rows of now. */
function cutPage(
  { all, matching, editedId, orderMode, pageSize }: Omit<PageRowsOptions, 'viewKey'>,
  { start, shown }: Pick<Place, 'start' | 'shown'>,
) {
  const last = new Map(shown.map((e) => [e.id, e]));
  const matches = new Set(matching);
  const mayStay = (e: StringEntry) => isRunResult(e) || e.id === editedId;
  let rows = all.filter((e) => matches.has(e) || (last.has(e.id) && mayStay(e)));
  if (rows.length === matching.length) rows = matching;
  else if (orderMode === 'custom') rows = orderByReviewSort(rows);

  let kept = rows.filter((e) => last.has(e.id));
  // None of them is as it was, no run did it and none has an open editor: the list was
  // loaded again, perhaps in another order, so the page is cut at the same place.
  if (!kept.some((e) => mayStay(e) || last.get(e.id) === e)) kept = [];
  const lastStart = Math.floor(Math.max(0, rows.length - 1) / pageSize) * pageSize;
  const from = kept.length > 0 ? rows.indexOf(kept[0]) : Math.min(start, lastStart);
  const end = kept.length > 0 ? rows.indexOf(kept[kept.length - 1]) + 1 : from;
  const page = [...kept, ...rows.slice(end, end + pageSize - kept.length)];

  const onPage = new Set(page);
  const next = matching.findIndex((e, i) => i >= from && !onPage.has(e));
  return {
    start: from,
    shown: page.length === shown.length && page.every((e, i) => e === shown[i]) ? shown : page,
    /** Where the page after this one begins: with a row that is not on this one. */
    next: next < 0 ? matching.length : next,
  };
}

/**
 * The page of rows to show. Another view starts at page 1 again.
 *
 * While a run changes the list, a row on the page stays where it is, so that an
 * open editor is not taken away and nothing moves under the pointer. That holds
 * for the rows a run finished as well, until the reader changes the view or the
 * page. Free places are filled at the end, and Next and Previous go on from the
 * rows on screen. Counts and bulk actions go by `matching`, which does not hold
 * the finished rows.
 */
export function usePageRows(options: PageRowsOptions) {
  const { all, matching, editedId, orderMode, viewKey, pageSize } = options;
  const [place, setPlace] = useState<Place>({ viewKey, orderMode, start: 0, shown: NO_ROWS });
  const sameView = place.viewKey === viewKey;
  const start = sameView ? place.start : 0;
  const shown = sameView && place.orderMode === orderMode ? place.shown : NO_ROWS;

  const cut = useMemo(
    () => cutPage({ all, matching, editedId, orderMode, pageSize }, { start, shown }),
    [all, matching, editedId, orderMode, pageSize, start, shown],
  );
  if (
    cut.start !== place.start ||
    cut.shown !== place.shown ||
    place.orderMode !== orderMode ||
    !sameView
  ) {
    setPlace({ viewKey, orderMode, start: cut.start, shown: cut.shown });
  }

  const page = 1 + Math.ceil(cut.start / pageSize);
  const totalPages = page + Math.ceil((matching.length - cut.next) / pageSize);

  const cutAt = (at: number) =>
    setPlace({ viewKey, orderMode, start: Math.max(0, at), shown: NO_ROWS });

  const setPage = (n: number) => {
    const ahead = Math.min(n, totalPages) - page;
    cutAt(ahead > 0 ? cut.next + (ahead - 1) * pageSize : cut.start + ahead * pageSize);
  };

  /** Open the page of this row, unless it is on screen. */
  const showRow = (id: string) => {
    const at = matching.findIndex((e) => e.id === id);
    if (at >= 0 && !cut.shown.some((e) => e.id === id)) cutAt(at - (at % pageSize));
  };

  return { pageEntries: cut.shown, page, totalPages, setPage, showRow };
}

/** For the editors in a row: `onEdit` gets its id while one is open, and null when it closes. */
export function useEditedRow(
  isOpen: boolean,
  id: string,
  onEdit?: (id: string | null) => void,
): void {
  useEffect(() => {
    if (!isOpen || !onEdit) return;
    onEdit(id);
    return () => onEdit(null);
  }, [isOpen, id, onEdit]);
}
