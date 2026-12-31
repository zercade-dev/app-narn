import type { AgentRunSummary } from '@zercade-dev/narn-shared';

/**
 * Whether a backup from before the run can undo something that Revert leaves. NARN makes
 * one before an agent changes anything besides texts, except for ignoring warnings.
 */
export const hasBackup = (summary: Pick<AgentRunSummary, 'changed'> | undefined): boolean =>
  Object.keys(summary?.changed ?? {}).some((what) => what !== 'warnings');
