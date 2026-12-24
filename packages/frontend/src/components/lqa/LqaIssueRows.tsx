import { useId, useRef, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { CircleAlert, Eye, EyeOff, TriangleAlert } from 'lucide-react';
import type { LQAIssue, StringEntry } from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import { beyondTranslations, canWriteLanguage } from '@/lib/collab-locks';
import { isBlockingIssue, issueName, splitIssues } from '@/lib/lqa';
import { toast } from '@/lib/toast';
import { cn, errorMessage } from '@/lib/utils';
import { accessFor, useProjectStore } from '../../stores/project-store.js';
import { useStringStore } from '../../stores/string-store.js';

/** An overflow has its own switch, which covers the whole entry. */
function canBeIgnored(issue: LQAIssue): boolean {
  return !isBlockingIssue(issue) && issue.type !== 'overflow';
}

/** The second click of a double click, which would hit what has moved under the pointer. */
const isSecondClick = (event: MouseEvent): boolean => event.detail > 1;

/**
 * The check results of one translation: a row per open issue, then the ignored
 * warnings. Somebody who may edit the language can ignore a warning here and
 * bring it back.
 */
export function LqaIssueRows({
  entry,
  language,
  readOnly = false,
  className,
}: Readonly<{
  entry: StringEntry;
  language: string;
  readOnly?: boolean;
  className?: string;
}>): React.JSX.Element | null {
  const { t } = useTranslation('strings');
  const projectId = useProjectStore((s) => s.activeProjectId);
  const access = useProjectStore((s) => accessFor(s, projectId));
  const setWarningsIgnored = useStringStore((s) => s.setWarningsIgnored);
  const textId = useId();
  const list = useRef<HTMLUListElement>(null);

  const { open, ignored } = splitIssues(entry, language);
  if (open.length === 0 && ignored.length === 0) return null;

  const canEdit =
    !readOnly && projectId !== null && canWriteLanguage(beyondTranslations(access), language);
  const ignorable = canEdit ? open.filter(canBeIgnored) : [];
  const stored = entry.lqaResults[language].issues;

  const setIgnored = async (warnings: LQAIssue[], value: boolean) => {
    if (!projectId) return;
    try {
      await setWarningsIgnored(projectId, entry.id, language, warnings, value);
    } catch (err: unknown) {
      toast.error(errorMessage(err, t('contextMenu.updateFailed'), t));
    }
  };

  const ignoreAll = async () => {
    await setIgnored(ignorable, true);
    // The button is gone when it has done its work, and the focus with it.
    if (document.activeElement === document.body) {
      list.current?.querySelector<HTMLElement>('[data-lqa-variant="ignored"] button')?.focus();
    }
  };

  const renderRow = (issue: LQAIssue, isIgnored: boolean) => {
    const key = stored.indexOf(issue);
    const blocking = isBlockingIssue(issue);
    const color = isIgnored ? undefined : blocking ? 'text-status-fail' : 'text-status-warn';
    const Icon = blocking ? CircleAlert : TriangleAlert;
    return (
      <li
        key={key}
        className={cn('flex items-start gap-2', isIgnored && 'text-muted-foreground')}
        data-testid="lqa-issue-row"
        data-lqa-variant={isIgnored ? 'ignored' : blocking ? 'error' : 'warning'}
      >
        {isIgnored ? (
          <EyeOff className="mt-1 size-4 shrink-0" role="img" aria-label={t('warnings.ignored')} />
        ) : (
          <Icon
            className={cn('mt-1 size-4 shrink-0', color)}
            role="img"
            aria-label={t(blocking ? 'config:lqa.severityBlocking' : 'config:lqa.severityWarning')}
          />
        )}
        <span id={`${textId}-${key}`} className="min-w-0 flex-1 py-1 break-words">
          <span className={cn('font-medium', color)}>{issueName(issue.type, t)}</span>
          {' — '}
          <span data-content>{issue.detail}</span>
        </span>
        {(isIgnored ? canEdit : ignorable.includes(issue)) && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-describedby={`${textId}-${key}`}
            onClick={(event) => {
              if (!isSecondClick(event)) void setIgnored([issue], !isIgnored);
            }}
          >
            {isIgnored ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
            {isIgnored ? t('warnings.unignore') : t('warnings.ignore')}
          </Button>
        )}
      </li>
    );
  };

  // All rows are one list, keyed by their place in the stored result: a row that
  // moves down when it is ignored keeps its button, and the button the focus.
  const rows = open.map((issue) => renderRow(issue, false));
  if (ignorable.length > 1) {
    rows.push(
      <li key="ignore-all" className="flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={(event) => {
            if (!isSecondClick(event)) void ignoreAll();
          }}
        >
          <EyeOff aria-hidden />
          {t('warnings.ignoreAll')}
        </Button>
      </li>,
    );
  }
  rows.push(...ignored.map((issue) => renderRow(issue, true)));

  return (
    <ul
      ref={list}
      className={cn('w-fit max-w-full text-xs', className)}
      data-testid="lqa-issue-rows"
    >
      {rows}
    </ul>
  );
}
