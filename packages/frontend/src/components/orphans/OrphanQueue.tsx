import { useEffect, useId, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { OrphanReviewGroup, OrphanReviewPair } from '@zercade-dev/narn-shared';
import { cn } from '@/lib/utils';
import { Badge } from '../ui/badge';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { GROUP_ORDER, matchesOrphanQuery, queueOrder } from './use-orphan-review.js';

export interface OrphanQueueProps {
  pairs: OrphanReviewPair[];
  selectedId: string | null;
  onSelect(orphanId: string): void;
  /** Orphans ticked for the bulk delete. */
  selectedForDelete: Set<string>;
  onToggleDelete(orphanId: string): void;
  /** The practice orphan while the Orphans tour holds it: its box cannot be ticked. */
  heldId: string | null;
  /** The practice orphan, which the tour's practice step points at. */
  practiceId: string | null;
  query: string;
  onQuery(query: string): void;
}

/**
 * What changed, in one short line: the numbers of a numbers-only pair
 * ("25 → 30, 1.5 → 2", as written in the source), or how similar a paired
 * entry's text is when similarity is what found it.
 */
function changeHint(pair: OrphanReviewPair, percent: (value: number) => string): string | null {
  if (pair.group === 'numbers-only') {
    const changes = pair.numberChanges ?? [];
    if (changes.length === 0) return null;
    return changes.map((change) => `${change.from} → ${change.to}`).join(', ');
  }
  const similarity = pair.target?.similarity;
  if (pair.matchReason !== 'similar' || typeof similarity !== 'number') return null;
  return percent(similarity);
}

/** Formats a similarity between 0 and 1 as a whole percentage in the UI language. */
export function percentFormatter(language: string): (value: number) => string {
  try {
    const format = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 0 });
    return (value) => format.format(value);
  } catch {
    return (value) => `${Math.round(value * 100)}%`;
  }
}

/**
 * The orphan queue: a search box over the orphans' source texts and keys,
 * then the orphans grouped by what changed, in queue order. Choosing a row
 * makes its pair the active one; the box beside it ticks it for the bulk delete.
 */
export function OrphanQueue({
  pairs,
  selectedId,
  onSelect,
  selectedForDelete,
  onToggleDelete,
  heldId,
  practiceId,
  query,
  onQuery,
}: Readonly<OrphanQueueProps>) {
  const { t, i18n } = useTranslation('orphans');
  const baseId = useId();
  // Each row's box is named by this text followed by the row's own source text.
  const selectLabelId = `${baseId}-select`;
  const percent = useMemo(() => percentFormatter(i18n.language), [i18n.language]);
  const visible = useMemo(
    () => queueOrder(pairs).filter((pair) => matchesOrphanQuery(pair, query)),
    [pairs, query],
  );
  const groups = GROUP_ORDER.map((group) => ({
    group,
    rows: visible.filter((pair) => pair.group === group),
  })).filter(({ rows }) => rows.length > 0);
  const groupLabel: Record<OrphanReviewGroup, string> = {
    'numbers-only': t('queue.groups.numbersOnly'),
    'text-changed': t('queue.groups.textChanged'),
    'no-match': t('queue.groups.noMatch'),
    'not-paired': t('queue.groups.notPaired'),
  };

  // Keyboard moves through the queue, so the active row is kept in view.
  const activeRow = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    activeRow.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId]);

  return (
    <div className="flex min-h-0 flex-col gap-2">
      <span id={selectLabelId} className="sr-only">
        {t('queue.selectForDelete')}
      </span>
      <Input
        type="search"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder={t('queue.searchPlaceholder')}
        aria-label={t('queue.searchPlaceholder')}
        data-testid="orphan-queue-search"
      />
      {/* The guide's list step points here only when there are rows to show. */}
      <div
        className="min-h-0 flex-1 space-y-3 overflow-y-auto"
        aria-label={t('queue.label')}
        role="region"
        data-tour={visible.length > 0 ? 'orphans-list' : undefined}
      >
        {groups.map(({ group, rows }) => (
          <div key={group} role="group" aria-label={groupLabel[group]}>
            <h3
              className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-card px-2 py-1 text-xs font-medium text-muted-foreground"
              data-testid={`orphan-group-${group}`}
            >
              <span>{groupLabel[group]}</span>
              <span className="tabular-nums" data-testid={`orphan-queue-count-${group}`}>
                {rows.length}
              </span>
            </h3>
            <ul className="space-y-0.5">
              {rows.map((pair, index) => {
                const { id, sourceText, textKey, translationCount } = pair.orphan;
                const active = id === selectedId;
                const hint = changeHint(pair, percent);
                const sourceId = `${baseId}-${group}-${index}`;
                return (
                  <li
                    key={id}
                    ref={active ? activeRow : undefined}
                    data-testid={`orphan-row-${id}`}
                    data-tour={id === practiceId ? 'orphan-practice-row' : undefined}
                    className={cn(
                      'flex items-start gap-2 rounded-md border px-2 py-1.5 transition-colors',
                      active
                        ? 'border-primary/40 bg-primary/10'
                        : 'border-transparent hover:bg-accent',
                    )}
                  >
                    <Checkbox
                      className="mt-0.5"
                      checked={selectedForDelete.has(id)}
                      onCheckedChange={() => onToggleDelete(id)}
                      disabled={id === heldId}
                      aria-labelledby={`${selectLabelId} ${sourceId}`}
                    />
                    <button
                      type="button"
                      className="min-w-0 flex-1 cursor-pointer rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => onSelect(id)}
                    >
                      {textKey !== undefined && textKey !== '' && (
                        <span className="block truncate font-mono text-[11px] text-muted-foreground">
                          {textKey}
                        </span>
                      )}
                      <span
                        id={sourceId}
                        className="block truncate text-sm"
                        title={sourceText}
                        data-content
                      >
                        {sourceText}
                      </span>
                      <span className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                        {hint !== null && (
                          <span className="min-w-0 truncate font-mono tabular-nums">{hint}</span>
                        )}
                        {pair.matchReason === 'same-key' && (
                          <Badge variant="outline" className="shrink-0">
                            {t('queue.sameKey')}
                          </Badge>
                        )}
                        <span className="ml-auto shrink-0">
                          {translationCount === 0
                            ? t('queue.noTranslations')
                            : t('queue.translationCount', { count: translationCount })}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {visible.length === 0 && pairs.length > 0 && (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            {t('queue.noResults')}
          </p>
        )}
      </div>
    </div>
  );
}
