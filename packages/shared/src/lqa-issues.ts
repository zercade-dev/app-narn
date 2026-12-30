import { isExcludedFromAi } from './entry-exclusion.js';
import type { JudgeVerdict, JudgeWarning } from './types/judge.js';
import { PSEUDO_LANGUAGE_CODE } from './types/language.js';
import type { LQAIssue, LQAResult } from './types/lqa.js';
import type { StringEntry } from './types/string-entry.js';

/** `checkId` of the issues the AI review stores on a translation. Part of the stored data. */
export const LLM_JUDGE_CHECK_ID = 'llm-judge';

/** Type and `checkId` of a remark that an agent left for the reviewer. */
export const AGENT_NOTE = 'agent-note';
/** Type and `checkId` of a problem that an agent reported in a text. */
export const AGENT_REPORT = 'agent-report';

/** Whose issues no automatic check has found. */
const NOT_A_CHECK = new Set<string | undefined>([LLM_JUDGE_CHECK_ID, AGENT_NOTE, AGENT_REPORT]);

/** Issue types that were blocking before issues carried an explicit severity. */
const LEGACY_BLOCKING_TYPES = new Set(['placeholder-missing', 'tag-mismatch', 'mask-mismatch']);

/** Its detail is one fixed sentence, so an equal one says nothing about which rewrite it means. */
const LARGE_REWRITE_ISSUE_TYPE = 'large-rewrite';

/** The part of an issue that decides whether it is still open. */
type IssueState = Pick<LQAIssue, 'type' | 'severity' | 'ignored'>;

/**
 * True when the issue fails the LQA gate. Pipeline-produced issues carry an
 * explicit severity; legacy persisted results fall back to the historical
 * type set (everything except `overflow` was blocking).
 */
export function isBlockingIssue(issue: IssueState): boolean {
  if (issue.severity) return issue.severity === 'blocking';
  return LEGACY_BLOCKING_TYPES.has(issue.type);
}

/** Only warnings can be ignored, so the flag means nothing on a blocking issue. */
function isIgnored(issue: IssueState): boolean {
  return issue.ignored === true && !isBlockingIssue(issue);
}

/** The issues that still need a look: every blocking one, and the warnings nobody ignored. */
export function activeIssues<T extends IssueState>(issues: readonly T[] | undefined): T[] {
  return (issues ?? []).filter((issue) => !isIgnored(issue));
}

/** The warnings somebody chose to ignore. */
export function ignoredIssues<T extends IssueState>(issues: readonly T[] | undefined): T[] {
  return (issues ?? []).filter(isIgnored);
}

/**
 * One language's open issues of an entry. An overflow is left out while the
 * entry ignores overflow, because that setting covers it.
 */
export function openIssues(
  entry: Pick<StringEntry, 'lqaResults' | 'ignoreOverflow'> | undefined,
  language: string,
): LQAIssue[] {
  const open = activeIssues(entry?.lqaResults[language]?.issues);
  return entry?.ignoreOverflow ? open.filter((issue) => issue.type !== 'overflow') : open;
}

/**
 * The warnings of one translation that the AI review can be asked about: the
 * open ones of the automatic checks. Blocking issues are never up to the AI,
 * and neither its own findings nor the remarks of an agent are warnings of a
 * check. Empty for a translation the AI review never looks at: a missing or
 * empty one, one of an entry that is excluded from AI, and every
 * pseudo-localized one.
 */
export function checkableWarnings(
  entry:
    | Pick<StringEntry, 'lqaResults' | 'ignoreOverflow' | 'translations' | 'ignored' | 'orphanedAt'>
    | undefined,
  language: string,
): JudgeWarning[] {
  if (!entry || isExcludedFromAi(entry)) return [];
  if (language === PSEUDO_LANGUAGE_CODE || !entry.translations[language]?.text) return [];
  return openIssues(entry, language)
    .filter((issue) => !isBlockingIssue(issue) && !NOT_A_CHECK.has(issue.checkId))
    .map(({ type, detail }) => ({ type, detail }));
}

/**
 * True when the AI was asked about warnings and found nothing wrong, so its
 * suggestion is only a second way to write the text that the automatic checks
 * accept. Nobody has to use it. A failed verdict always asks for a correction,
 * even when the AI names no issue.
 */
export function isOptionalVersion({
  verdict,
  issues,
  warnings,
}: Pick<JudgeVerdict, 'verdict' | 'issues' | 'warnings'>): boolean {
  return (
    verdict === 'pass' &&
    issues.length === 0 &&
    !!warnings?.length &&
    !warnings.some((w) => w.correct)
  );
}

/**
 * Keeps warnings ignored when `next` replaces `previous`: a warning of `next`
 * with the type and detail of an ignored one is ignored too. Returns `next`
 * itself when there is nothing to keep.
 */
export function carryIgnored(previous: LQAResult | undefined, next: LQAResult): LQAResult {
  const ignored = ignoredIssues(previous?.issues);
  if (ignored.length === 0) return next;
  const wasIgnored = (issue: LQAIssue): boolean =>
    !isBlockingIssue(issue) &&
    issue.type !== LARGE_REWRITE_ISSUE_TYPE &&
    ignored.some((i) => i.type === issue.type && i.detail === issue.detail);
  if (!next.issues.some(wasIgnored)) return next;
  return {
    ...next,
    issues: next.issues.map((issue) => (wasIgnored(issue) ? { ...issue, ignored: true } : issue)),
  };
}
