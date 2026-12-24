import { activeIssues, AGENT_NOTE, isBlockingIssue, type LQAIssue } from '@zercade-dev/narn-shared';

/**
 * Not worth an agent's time while they are warnings. The length ratio is off
 * for most short labels, official terms often don't fit the sentence, many
 * languages write "a" or "one" as a digit (a wrong number is missing as well),
 * and a remark is meant for a person.
 */
const QUIET_TYPES = new Set(['overflow', 'glossary-term-missing', 'number-added', AGENT_NOTE]);

/** The issues of a stored text that an agent should look at. */
export function issuesToFix(issues: readonly LQAIssue[] | undefined): LQAIssue[] {
  return activeIssues(issues).filter(
    (issue) => isBlockingIssue(issue) || !QUIET_TYPES.has(issue.type),
  );
}
