import type { TFunction } from 'i18next';
import {
  activeIssues,
  ignoredIssues,
  type LQAIssue,
  type StringEntry,
} from '@zercade-dev/narn-shared';

export { isBlockingIssue } from '@zercade-dev/narn-shared';

/**
 * One language's issues as the screens list them: the open ones, and the
 * warnings somebody ignored. An overflow is neither while the entry ignores
 * overflow, because that setting covers it.
 */
export function splitIssues(
  entry: StringEntry | undefined,
  language: string,
): { open: LQAIssue[]; ignored: LQAIssue[] } {
  const issues = entry?.lqaResults[language]?.issues;
  const open = activeIssues(issues);
  return {
    open: entry?.ignoreOverflow ? open.filter((issue) => issue.type !== 'overflow') : open,
    ignored: ignoredIssues(issues),
  };
}

/** The translated name of the check behind an issue, or its raw type when it has none. */
export function issueName(type: string, t: TFunction): string {
  return t(`quality:checkLabels.${type}`, { defaultValue: type });
}
