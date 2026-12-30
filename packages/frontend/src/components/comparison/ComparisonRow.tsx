/**
 * One row of the Comparison tab's grid: selection, source, translation, optional
 * reference and context cells.
 *
 * Memoized because the grid is drawn again for every update of a run, which
 * mostly changes other rows. Its props must therefore stay the same as long as
 * the row does: handlers take the entry id instead of being made per row.
 */
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { getSourceLabel, type StringEntry, type TagNode } from '@zercade-dev/narn-shared';
import { canUseAi } from '@/lib/shared-project';
import { cn } from '@/lib/utils';
import { Checkbox } from '../ui/checkbox';
import { ComparisonCell } from './ComparisonCell.js';
import { ContextEditor } from './ContextEditor.js';
import { ReadOnlyNote } from './ReadOnlyNote.js';
import { ToneEditor } from './ToneEditor.js';
import { StringTableContextMenu } from '../string-table/StringTableContextMenu.js';
import { RichRenderer } from './RichRenderer.js';
import { entryNeedsAttention } from './comparison-tab-types.js';

export interface ComparisonRowProps {
  /** Leaves only the translation to edit: the server lets only the owner change the rest. */
  readonly isCollaborator: boolean;
  readonly entry: StringEntry;
  readonly isSelected: boolean;
  readonly colTemplate: string;
  readonly gridMinWidth: number;
  readonly sourceLanguage: string;
  readonly targetLang: string;
  readonly referenceLanguage: string;
  readonly mode: 'raw' | 'rich';
  readonly onToggleSelected: (id: string) => void;
  readonly getNodes: (entryId: string, language: string, text: string) => TagNode[] | undefined;
  readonly onSaveTranslation: (
    entryId: string,
    language: string,
    text: string,
    over?: string,
  ) => Promise<void>;
  readonly onEdit: (entryId: string | null) => void;
  readonly onRetranslate: (entryId: string, language: string) => Promise<void>;
  readonly onMarkReviewed: (entryId: string, language: string) => Promise<void>;
  readonly onSaveContext: (entryId: string, value: string) => Promise<void>;
  readonly onSaveTone: (entryId: string, value: string) => Promise<void>;
  readonly knownTones: string[];
  readonly onOpenUndo: (entryId: string, language: string) => void;
  readonly projectId: string;
  readonly onToggleIgnored: (entryId: string) => Promise<void>;
}

export const ComparisonRow = memo(function ComparisonRow({
  isCollaborator,
  entry,
  isSelected,
  colTemplate,
  gridMinWidth,
  sourceLanguage,
  targetLang,
  referenceLanguage,
  mode,
  onToggleSelected,
  getNodes,
  onSaveTranslation,
  onEdit,
  onRetranslate,
  onMarkReviewed,
  onSaveContext,
  onSaveTone,
  knownTones,
  onOpenUndo,
  projectId,
  onToggleIgnored,
}: ComparisonRowProps) {
  const { t, i18n } = useTranslation('strings');
  const sourceNodes =
    mode === 'rich' && entry.sourceText
      ? getNodes(entry.id, sourceLanguage, entry.sourceText)
      : undefined;
  const needsAttention = targetLang ? entryNeedsAttention(entry, targetLang) : false;
  return (
    <StringTableContextMenu
      entry={entry}
      projectId={projectId}
      reviewStatus={{ targetLanguage: targetLang, record: entry.translations[targetLang] }}
    >
      <div
        className={cn(
          'group border-b border-border',
          // A ring (not a background fill) so selection stays visible
          // even on a row that also needsAttention — both would
          // otherwise fight over the same background-color utility.
          isSelected && 'ring-1 ring-inset ring-accent',
          needsAttention && 'border-l-2 border-l-status-warn/70 bg-status-warn/[0.04]',
        )}
        style={{
          display: 'grid',
          gridTemplateColumns: colTemplate,
          minWidth: gridMinWidth,
        }}
        data-testid="comparison-row"
        data-entry-id={entry.id}
        data-selected={isSelected ? 'true' : undefined}
        data-needs-attention={needsAttention ? 'true' : undefined}
      >
        {/* Sticky selection cell */}
        {canUseAi && (
          <div className="sticky left-0 z-10 bg-background border-r border-border flex items-start justify-center pt-2.5">
            <Checkbox
              checked={isSelected}
              onCheckedChange={() => onToggleSelected(entry.id)}
              aria-label={t('compare.selectRow')}
              className="cursor-pointer"
              data-testid="comparison-row-select"
            />
          </div>
        )}

        {/* Sticky source cell */}
        <div
          className={cn(
            'sticky z-10 bg-background border-r border-border px-3 py-2 text-sm min-w-0 flex flex-col gap-1',
            canUseAi ? 'left-9' : 'left-0',
          )}
          data-testid="comparison-source-cell"
        >
          <div className="whitespace-pre-wrap break-words leading-relaxed">
            {mode === 'rich' && sourceNodes ? (
              <RichRenderer nodes={sourceNodes} />
            ) : (
              entry.sourceText
            )}
          </div>
          <div className="flex items-center gap-1 flex-wrap shrink-0">
            {(entry.sources ?? []).map((src) => (
              <span
                key={src}
                className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground font-medium whitespace-nowrap"
              >
                {getSourceLabel(src, i18n.language)}
              </span>
            ))}
          </div>
          {canUseAi && entry.ignored ? (
            <div className="flex items-center gap-1" data-testid="comparison-ignored-badge">
              <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full font-medium whitespace-nowrap bg-muted text-muted-foreground ring-1 ring-border">
                {t('row.ignored')}
              </span>
              {!isCollaborator && (
                <button
                  type="button"
                  onClick={() => void onToggleIgnored(entry.id)}
                  aria-label={t('row.unignoreAction')}
                  data-testid="comparison-unignore-action"
                  className="inline-flex items-center justify-center size-4 rounded-full text-muted-foreground/50 hover:text-muted-foreground hover:bg-accent cursor-pointer"
                >
                  ×
                </button>
              )}
            </div>
          ) : (
            !isCollaborator && (
              <button
                type="button"
                onClick={() => void onToggleIgnored(entry.id)}
                aria-label={t('row.ignoreAction')}
                data-testid="comparison-ignore-action"
                className="self-start text-[10px] text-muted-foreground/50 hover:text-muted-foreground underline-offset-2 hover:underline cursor-pointer opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
              >
                {t('row.ignoreAction')}
              </button>
            )
          )}
        </div>

        {/* Translation cell */}
        {targetLang && (
          <div className="min-w-0">
            {/* The key: when this language leaves the project, another one takes its
                place, and what is being typed must not become a text of that one. */}
            <ComparisonCell
              key={targetLang}
              projectId={projectId}
              entry={entry}
              language={targetLang}
              mode={mode}
              getNodes={getNodes}
              onSave={onSaveTranslation}
              onEdit={onEdit}
              retranslateKey={`${entry.id}:${targetLang}`}
              onRetranslate={canUseAi ? () => onRetranslate(entry.id, targetLang) : undefined}
              onMarkReviewed={() => onMarkReviewed(entry.id, targetLang)}
              onClear={() => onSaveTranslation(entry.id, targetLang, '')}
              onOpenUndo={() => onOpenUndo(entry.id, targetLang)}
            />
          </div>
        )}

        {/* Reference cell (read-only) */}
        {referenceLanguage && (
          <div className="min-w-0">
            <ComparisonCell
              projectId={projectId}
              entry={entry}
              language={referenceLanguage}
              mode={mode}
              getNodes={getNodes}
              onSave={onSaveTranslation}
              retranslateKey={null}
              readOnly
            />
          </div>
        )}

        {/* Context cell */}
        <div
          className="border-r border-border px-3 py-2 text-sm min-w-0 overflow-hidden flex flex-col"
          data-testid="comparison-context-cell"
        >
          {isCollaborator ? (
            <>
              <ReadOnlyNote
                label={t('compare.contextLabel')}
                text={entry.context ?? ''}
                testId={`comparison-context-note-${entry.id}`}
              />
              <ReadOnlyNote
                label={t('filters.tone')}
                text={entry.metadata?.tone ?? ''}
                testId={`comparison-tone-note-${entry.id}`}
              />
            </>
          ) : (
            <>
              <ContextEditor
                entryId={entry.id}
                initialValue={entry.context ?? ''}
                onSave={onSaveContext}
                onEdit={onEdit}
              />
              <ToneEditor
                entryId={entry.id}
                initialValue={entry.metadata?.tone ?? ''}
                knownTones={knownTones}
                onSave={onSaveTone}
                onEdit={onEdit}
              />
            </>
          )}
        </div>
      </div>
    </StringTableContextMenu>
  );
});
