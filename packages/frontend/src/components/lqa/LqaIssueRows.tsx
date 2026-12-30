import { useId, useRef, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { CircleAlert, Eye, EyeOff, Sparkles, TriangleAlert } from 'lucide-react';
import {
  checkableWarnings,
  projectTargetLanguages,
  type JudgeWarningAnswer,
  type LQAIssue,
  type StringEntry,
} from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import { beyondTranslations, canWriteLanguage } from '@/lib/collab-locks';
import { isBlockingIssue, issueName, matchAnswers, splitIssues } from '@/lib/lqa';
import { issueDetail } from '@/lib/lqa-detail';
import { toast } from '@/lib/toast';
import { cn, errorMessage } from '@/lib/utils';
import { useIsMobile } from '../../hooks/use-mobile-viewport.js';
import { accessFor, useProjectStore } from '../../stores/project-store.js';
import { useStringStore } from '../../stores/string-store.js';
import { useViewStore } from '../../stores/view-store.js';

/** An overflow has its own switch, which covers the whole entry. */
function canBeIgnored(issue: LQAIssue): boolean {
  return !isBlockingIssue(issue) && issue.type !== 'overflow';
}

/** The second click of a double click, which would hit what has moved under the pointer. */
const isSecondClick = (event: MouseEvent): boolean => event.detail > 1;

/** What the AI said about a warning in two words, and the colours of that. */
function answerLook({ correct }: JudgeWarningAnswer): { key: string; text: string; box: string } {
  if (correct === undefined) {
    return { key: 'warnings.noAnswer', text: '', box: 'border-border bg-muted/40' };
  }
  return correct
    ? {
        key: 'warnings.correct',
        text: 'text-status-warn',
        box: 'border-status-warn/50 bg-status-warn/5',
      }
    : {
        key: 'warnings.falseAlarm',
        text: 'text-status-pass',
        box: 'border-status-pass/50 bg-status-pass/5',
      };
}

/** The box around an answered warning. */
const answerBoxClass = (answer: JudgeWarningAnswer): string =>
  cn(
    'flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm',
    answerLook(answer).box,
  );

/** The answer is what the person came for, so it leads and the warning follows. */
function AnsweredWarning({
  answer,
  warningId,
}: Readonly<{ answer: JudgeWarningAnswer; warningId?: string }>): React.JSX.Element {
  const { t } = useTranslation('strings');
  const look = answerLook(answer);
  return (
    <div className="min-w-0 flex-1 space-y-1 break-words">
      <div data-testid="lqa-ai-answer">
        <h4 className={cn('flex items-center gap-2 text-base font-semibold', look.text)}>
          <Sparkles className="size-4 shrink-0" aria-hidden />
          {t(look.key)}
        </h4>
        {answer.reason && <p data-content>{answer.reason}</p>}
      </div>
      <p id={warningId} className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <TriangleAlert
          className="mt-0.5 size-3.5 shrink-0 text-status-warn"
          role="img"
          aria-label={t('config:lqa.severityWarning')}
        />
        <span className="min-w-0">
          {issueName(answer.type, t)}
          {' — '}
          <span data-content>{issueDetail(answer, t)}</span>
        </span>
      </p>
    </div>
  );
}

/**
 * Answers of the AI to warnings that the translation no longer has, or that it
 * had with another text: only to read, because there is nothing left to ignore.
 */
export function PastWarningAnswers({
  answers,
  className,
}: Readonly<{ answers: JudgeWarningAnswer[]; className?: string }>): React.JSX.Element {
  return (
    <ul className={className}>
      {answers.map((answer, i) => (
        // Two warnings can be the same, and the answers never change their order.
        <li key={`${answer.type}-${i}`} className={answerBoxClass(answer)}>
          <AnsweredWarning answer={answer} />
        </li>
      ))}
    </ul>
  );
}

/**
 * The check results of one translation: a row per open issue, then the ignored
 * warnings. Somebody who may edit the language can ignore a warning here and
 * bring it back. The project's owner can ask an AI whether the open warnings
 * are right.
 */
export function LqaIssueRows({
  entry,
  language,
  readOnly = false,
  className,
  check = 'offer',
  answers,
}: Readonly<{
  entry: StringEntry;
  language: string;
  readOnly?: boolean;
  className?: string;
  /** "Check with AI": offered, waiting for the text to be saved, or not on this screen. */
  check?: 'offer' | 'unsaved' | 'off';
  /** What the AI said about the warnings, matched by type and detail. */
  answers?: JudgeWarningAnswer[];
}>): React.JSX.Element | null {
  const { t } = useTranslation('strings');
  const projectId = useProjectStore((s) => s.activeProjectId);
  const project = useProjectStore((s) => s.projects.find((p) => p.id === projectId));
  const access = useProjectStore((s) => accessFor(s, projectId));
  const setWarningsIgnored = useStringStore((s) => s.setWarningsIgnored);
  const openWarningCheck = useViewStore((s) => s.openWarningCheck);
  const isMobile = useIsMobile();
  const textId = useId();
  const list = useRef<HTMLUListElement>(null);

  const { open, ignored } = splitIssues(entry, language);
  if (open.length === 0 && ignored.length === 0) return null;

  const canEdit =
    !readOnly && projectId !== null && canWriteLanguage(beyondTranslations(access), language);
  const ignorable = canEdit ? open.filter(canBeIgnored) : [];
  const stored = entry.lqaResults[language].issues;
  const answerTo = matchAnswers([...open, ...ignored], answers ?? []);
  const canCheck =
    canEdit &&
    check !== 'off' &&
    access.role === 'owner' &&
    !isMobile &&
    checkableWarnings(entry, language).length > 0 &&
    // A language the project no longer has keeps its translations, but no AI reviews them.
    project !== undefined &&
    projectTargetLanguages(project).includes(language);
  const isWaiting = check === 'unsaved';
  const waitingId = `${textId}-waiting`;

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
    const answer = answerTo.get(issue);
    const look = answer && answerLook(answer);
    const isBox = answer !== undefined && !isIgnored;
    // The key keeps the button, and the focus on it, when ignoring turns the box into a row.
    const toggle = (isIgnored ? canEdit : ignorable.includes(issue)) && (
      <Button
        key="toggle"
        type="button"
        variant={isBox ? 'outline' : 'ghost'}
        size={isBox ? 'sm' : 'xs'}
        aria-describedby={`${textId}-${key}`}
        onClick={(event) => {
          if (!isSecondClick(event)) void setIgnored([issue], !isIgnored);
        }}
      >
        {isIgnored ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
        {isIgnored ? t('warnings.unignore') : t('warnings.ignore')}
      </Button>
    );
    if (isBox) {
      return (
        <li
          key={key}
          className={answerBoxClass(answer)}
          data-testid="lqa-issue-row"
          data-lqa-variant="warning"
        >
          <AnsweredWarning answer={answer} warningId={`${textId}-${key}`} />
          {toggle}
        </li>
      );
    }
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
          <span data-content>{issueDetail(issue, t)}</span>
          {answer && look && (
            <span className="mt-0.5 flex items-start gap-1.5" data-testid="lqa-ai-answer">
              <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0">
                <span className={cn('font-medium', look.text)}>{t(look.key)}</span>
                {answer.reason && (
                  <>
                    {': '}
                    <span data-content>{answer.reason}</span>
                  </>
                )}
              </span>
            </span>
          )}
        </span>
        {toggle}
      </li>
    );
  };

  // All rows are one list, keyed by their place in the stored result: a row that
  // moves down when it is ignored keeps its button, and the button the focus.
  const rows = open.map((issue) => renderRow(issue, false));
  if (canCheck || ignorable.length > 1) {
    rows.push(
      <li key="actions" className={cn('flex flex-wrap gap-1', canCheck && 'mt-1')}>
        {canCheck && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            // It stays in the tab order while it waits, so that the keyboard finds out why.
            // It is no `:disabled` element then, and has to look like one by itself.
            focusableWhenDisabled
            className={cn(
              'peer',
              isWaiting &&
                'cursor-not-allowed opacity-50 hover:bg-background hover:text-inherit active:not-aria-[haspopup]:translate-y-0 dark:hover:bg-input/30',
            )}
            disabled={isWaiting}
            title={isWaiting ? t('warnings.saveFirst') : undefined}
            aria-describedby={isWaiting ? waitingId : undefined}
            data-testid="lqa-check-ai"
            onClick={(event) => {
              if (!isSecondClick(event)) openWarningCheck(projectId, entry.id, language);
            }}
          >
            <Sparkles aria-hidden />
            {t('warnings.checkAi')}
          </Button>
        )}
        {canCheck && isWaiting && (
          // The title is for the pointer; this shows while the keyboard is on the button.
          <span
            id={waitingId}
            className="sr-only self-center text-muted-foreground peer-focus-visible:not-sr-only"
          >
            {t('warnings.saveFirst')}
          </span>
        )}
        {ignorable.length > 1 && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="ml-auto"
            onClick={(event) => {
              if (!isSecondClick(event)) void ignoreAll();
            }}
          >
            <EyeOff aria-hidden />
            {t('warnings.ignoreAll')}
          </Button>
        )}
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
