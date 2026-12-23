/**
 * The String table's scroll grid: the sticky header row (select-all checkbox,
 * config column, source-language column, and one header per target language)
 * plus the paginated body of {@link StringTableRow}s (or the empty state).
 *
 * Split out of StringTable.tsx as a purely presentational grid — it owns no
 * state; column geometry, selection, page data, and the per-row callbacks are
 * prop-drilled from the parent. The grid is drawn again for every update of a
 * run, so a row must only get props that stay the same as long as it does.
 */
import { useTranslation } from 'react-i18next';
import { LANG_NAMES, type GlossarySummary, type StringEntry } from '@zercade-dev/narn-shared';
import { Checkbox } from '@/components/ui/checkbox';
import type { TranslatingCell } from '../../stores/logger-store.js';
import { getLangName } from './string-table-helpers.js';
import { StringTableRow, type CellSelection } from './StringTableRow.js';
import { HEADER_HEIGHT, type Selection } from './string-table-view-types.js';

interface StringTableGridProps {
  readonly sourceLanguage: string;
  readonly columns: string[];
  readonly totalWidth: number;
  readonly checkboxColWidth: number;
  readonly classificationColWidth: number;
  readonly sourceColWidth: number;
  readonly colWidth: number;
  readonly allPageSelected: boolean;
  readonly somePageSelected: boolean;
  readonly onSelectAll: (checked: boolean) => void;
  readonly isEmpty: boolean;
  readonly pageEntries: StringEntry[];
  readonly selection: Selection;
  readonly onSelect: (selection: CellSelection) => void;
  readonly selectedIds: ReadonlySet<string>;
  readonly onToggleRow: (id: string) => void;
  readonly translatingCells: ReadonlyMap<string, TranslatingCell>;
  readonly fillingRuns: ReadonlySet<string>;
  readonly glossarySummaries: GlossarySummary[];
}

export function StringTableGrid({
  sourceLanguage,
  columns,
  totalWidth,
  checkboxColWidth,
  classificationColWidth,
  sourceColWidth,
  colWidth,
  allPageSelected,
  somePageSelected,
  onSelectAll,
  isEmpty,
  pageEntries,
  selection,
  onSelect,
  selectedIds,
  onToggleRow,
  translatingCells,
  fillingRuns,
  glossarySummaries,
}: Readonly<StringTableGridProps>): React.JSX.Element {
  const { t } = useTranslation('strings');

  // The languages with a circle in a row, as one text: `translatingCells` is
  // new for every cell that starts or ends, on whatever page.
  const translatingLanguages = (entry: StringEntry): string =>
    columns
      .filter((lang) => {
        const cell = translatingCells.get(`${entry.id}:${lang}`);
        // The same text has the same id in every project, and the log goes back
        // to runs that are long over.
        if (!cell || !fillingRuns.has(cell.runId)) return false;
        if (cell.doneAt === undefined) return true;
        // Done, and the text comes with the next refresh of the row. A row that
        // changed later had the text, and somebody has emptied the cell since.
        return !entry.translations[lang]?.text && entry.updatedAt <= cell.doneAt;
      })
      .join(',');

  return (
    <div className="flex-1 min-h-0 overflow-auto border rounded-md">
      {/* Sticky header */}
      <div
        className="sticky top-0 z-10 flex bg-muted border-b-2 border-border items-center"
        style={{ minWidth: totalWidth, height: HEADER_HEIGHT }}
      >
        {/* Select-all checkbox */}
        <div
          className="self-stretch flex items-center justify-center shrink-0 bg-muted"
          style={{ width: checkboxColWidth, position: 'sticky', left: 0, zIndex: 2 }}
        >
          <Checkbox
            checked={allPageSelected}
            indeterminate={somePageSelected && !allPageSelected}
            onCheckedChange={(checked) => onSelectAll(checked === true)}
            aria-label={t('table.selectAllAria')}
            className="cursor-pointer"
            data-testid="string-table-select-all"
            data-tour="string-table-select-all"
          />
        </div>

        {/* CONFIG column header */}
        <div
          className="self-stretch px-3 flex items-center shrink-0 bg-muted"
          style={{
            width: classificationColWidth,
            position: 'sticky',
            left: checkboxColWidth,
            zIndex: 2,
          }}
        >
          <span className="font-semibold text-xs text-muted-foreground">{t('columns.config')}</span>
        </div>

        {/* flex-wrap only makes content-center work: it keeps the one line in the
            middle, where items-baseline alone would put it at the top. */}
        <div
          className="self-stretch px-3 flex flex-wrap content-center items-baseline gap-1.5 shrink-0 bg-muted border-r border-border"
          style={{
            width: sourceColWidth,
            position: 'sticky',
            left: checkboxColWidth + classificationColWidth,
            zIndex: 2,
          }}
        >
          <span className="font-semibold text-xs text-muted-foreground">
            {getLangName(sourceLanguage).toUpperCase()}
          </span>
          {sourceLanguage in LANG_NAMES && (
            <span className="font-mono text-xs uppercase tracking-wide text-muted-foreground/70">
              {sourceLanguage}
            </span>
          )}
        </div>
        {columns.map((lang) => (
          <div
            key={lang}
            className="px-3 flex items-baseline gap-1.5"
            style={{ flex: `1 1 ${colWidth}px`, minWidth: colWidth }}
          >
            <span className="font-semibold text-xs text-muted-foreground">
              {getLangName(lang).toUpperCase()}
            </span>
            {lang in LANG_NAMES && (
              <span className="font-mono text-xs uppercase tracking-wide text-muted-foreground/70">
                {lang}
              </span>
            )}
          </div>
        ))}
      </div>

      {/* Rows */}
      {isEmpty ? (
        // data-testid added for E2E: empty-state shown both for a zero-entry
        // project and when active filters/search match no rows (entries is the
        // filtered set). Display-only, no behavior change.
        <div className="text-muted-foreground p-6" data-testid="string-table-empty">
          {t('empty.noStrings')}
        </div>
      ) : (
        // The guide's "tick 3 entries" spotlight: the rows only, so the header's
        // select-all box stays outside it.
        <div style={{ minWidth: totalWidth }} data-tour="string-table-rows">
          {pageEntries.map((entry, index) => (
            <StringTableRow
              key={entry.id}
              entry={entry}
              languages={columns}
              sourceColWidth={sourceColWidth}
              classificationColWidth={classificationColWidth}
              colWidth={colWidth}
              checkboxColWidth={checkboxColWidth}
              index={index}
              selection={selection}
              onSelect={onSelect}
              isSelected={selectedIds.has(entry.id)}
              onToggleSelect={onToggleRow}
              translatingLanguages={translatingLanguages(entry)}
              glossarySummaries={glossarySummaries}
            />
          ))}
        </div>
      )}
    </div>
  );
}
