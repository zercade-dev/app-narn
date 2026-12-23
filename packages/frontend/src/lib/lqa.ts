import type { TFunction } from 'i18next';
import {
  activeIssues,
  ignoredIssues,
  type JudgeIssueType,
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

/** The names of what the AI review stores on a translation. No check stands behind these. */
const AI_REVIEW_KEYS: Partial<Record<string, string>> = {
  'judge-accuracy': 'strings:runs.judgeIssueAccuracy',
  'judge-fluency': 'strings:runs.judgeIssueFluency',
  'judge-terminology': 'strings:runs.judgeIssueTerminology',
  'judge-tone': 'strings:runs.judgeIssueTone',
  'judge-mistranslation': 'strings:runs.judgeIssueMistranslation',
  'judge-typo': 'strings:runs.judgeIssueTypo',
  'judge-grammar': 'strings:runs.judgeIssueGrammar',
  'judge-clarity': 'strings:runs.judgeIssueClarity',
  'judge-unsafe': 'strings:runs.judgeIssueUnsafe',
  'judge-suggestion': 'strings:runs.judgeSuggestionLabel',
} satisfies Record<`judge-${JudgeIssueType | 'suggestion'}`, string>;

/** The translated name of an issue type, or the type itself when it has none. */
export function issueName(type: string, t: TFunction): string {
  return t(AI_REVIEW_KEYS[type] ?? `quality:checkLabels.${type}`, { defaultValue: type });
}
