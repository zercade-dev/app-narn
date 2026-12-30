/**
 * The Comparison tab's scroll grid: the sticky header row plus the paginated
 * body of {@link ComparisonRow}s.
 *
 * Split out of ComparisonTab.tsx as a purely presentational grid — it owns no
 * state; the parse cache, selection, page data and every save/retranslate
 * handler are prop-drilled from the parent so the rich-mode parse effect and
 * run-tracking keep their original wiring and timing.
 */
import { useTranslation } from 'react-i18next';
import { languageLabel } from '@/lib/language-name';
import { type StringEntry } from '@zercade-dev/narn-shared';
import { canUseAi } from '@/lib/shared-project';
import { cn } from '@/lib/utils';
import { Checkbox } from '../ui/checkbox';
import { LangCode } from '../ui/lang-code-chip';
import { ComparisonRow, type ComparisonRowProps } from './ComparisonRow.js';
import { HEADER_HEIGHT, type ReviewStats } from './comparison-tab-types.js';

interface ComparisonGridProps extends Omit<ComparisonRowProps, 'entry' | 'isSelected'> {
  readonly reviewStats: ReviewStats;
  readonly pageEntries: StringEntry[];
  readonly pageIds: string[];
  readonly allPageSelected: boolean;
  readonly somePageSelected: boolean;
  readonly onPageSelectedChange: (ids: string[], checked: boolean) => void;
  readonly effectiveSelection: ReadonlySet<string>;
}

export function ComparisonGrid({
  reviewStats,
  pageEntries,
  pageIds,
  allPageSelected,
  somePageSelected,
  onPageSelectedChange,
  effectiveSelection,
  ...row
}: Readonly<ComparisonGridProps>): React.JSX.Element {
  const { t } = useTranslation('strings');
  const { colTemplate, gridMinWidth, sourceLanguage, targetLang, referenceLanguage } = row;

  return (
    <div
      className="flex-1 min-h-0 overflow-auto relative"
      style={{ scrollbarGutter: 'stable' }}
      data-testid="comparison-scroll"
    >
      {/* Header */}
      <div
        className="sticky top-0 z-20 bg-muted border-b border-border w-full"
        style={{
          height: HEADER_HEIGHT,
          display: 'grid',
          gridTemplateColumns: colTemplate,
          minWidth: gridMinWidth,
        }}
      >
        {canUseAi && (
          <div className="sticky left-0 z-30 bg-muted flex items-center justify-center border-r border-border">
            <Checkbox
              checked={allPageSelected}
              indeterminate={somePageSelected && !allPageSelected}
              onCheckedChange={(checked) => onPageSelectedChange(pageIds, checked === true)}
              aria-label={t('compare.selectPage')}
              className="cursor-pointer"
              data-testid="comparison-select-all"
            />
          </div>
        )}
        <div
          className={cn(
            'sticky z-30 bg-muted flex items-center px-3 text-xs font-semibold border-r border-border min-w-0 overflow-hidden',
            canUseAi ? 'left-9' : 'left-0',
          )}
          data-testid="comparison-header-source"
        >
          {t('runs.detailsSourceColumn')} (
          <LangCode code={sourceLanguage || '—'} className="font-mono tracking-wide" />)
        </div>
        {targetLang && (
          <div
            className="flex flex-col justify-center px-3 text-xs font-semibold border-r border-border min-w-0 overflow-hidden h-full gap-0.5"
            data-testid={`comparison-header-${targetLang}`}
          >
            <span>
              {languageLabel(targetLang)} (
              <LangCode code={targetLang} className="font-mono tracking-wide" />)
            </span>
            {(reviewStats.translatedCount > 0 || reviewStats.reviewedCount > 0) && (
              <span className="font-normal text-muted-foreground text-[10px]">
                {reviewStats.translatedCount > 0 && (
                  <span className="text-status-info">
                    {t('compare.translatedCount', { number: reviewStats.translatedCount })}
                  </span>
                )}
                {reviewStats.translatedCount > 0 && reviewStats.reviewedCount > 0 && ' · '}
                {reviewStats.reviewedCount > 0 && (
                  <span className="text-status-pass">
                    {t('compare.reviewedCount', { number: reviewStats.reviewedCount })}
                  </span>
                )}
              </span>
            )}
          </div>
        )}
        {referenceLanguage && (
          <div
            className="flex items-center px-3 text-xs font-semibold border-r border-border min-w-0 overflow-hidden h-full"
            data-testid={`comparison-header-ref-${referenceLanguage}`}
          >
            {t('compare.reference')} (
            <LangCode code={referenceLanguage} className="font-mono tracking-wide" />)
          </div>
        )}
        <div
          className="flex items-center px-3 text-xs font-semibold border-r border-border min-w-0 overflow-hidden"
          data-testid="comparison-header-context"
        >
          {t('compare.context')}
        </div>
      </div>

      {/* Body */}
      <div data-testid="comparison-body">
        {pageEntries.map((entry) => (
          <ComparisonRow
            key={entry.id}
            entry={entry}
            isSelected={effectiveSelection.has(entry.id)}
            {...row}
          />
        ))}
      </div>
    </div>
  );
}
