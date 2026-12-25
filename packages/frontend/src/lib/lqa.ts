import type { TFunction } from 'i18next';
import {
  ignoredIssues,
  isBlockingIssue,
  openIssues,
  type JudgeIssueType,
  type JudgeWarningAnswer,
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
  return {
    open: openIssues(entry, language),
    ignored: ignoredIssues(entry?.lqaResults[language]?.issues),
  };
}

/**
 * The answer of the AI to each warning, matched by type and detail. Equal
 * warnings get their answers in the same order. Blocking issues never have one.
 */
export function matchAnswers(
  issues: readonly LQAIssue[],
  answers: readonly JudgeWarningAnswer[],
): Map<LQAIssue, JudgeWarningAnswer> {
  const left = [...answers];
  const matched = new Map<LQAIssue, JudgeWarningAnswer>();
  for (const issue of issues) {
    if (isBlockingIssue(issue)) continue;
    const at = left.findIndex((a) => a.type === issue.type && a.detail === issue.detail);
    if (at >= 0) matched.set(issue, left.splice(at, 1)[0]);
  }
  return matched;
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
