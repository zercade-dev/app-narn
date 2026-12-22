import type { LQAIssue, LQAResult } from './types/lqa.js';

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
