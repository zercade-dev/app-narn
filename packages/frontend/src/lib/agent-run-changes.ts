import type { AgentRunSummary } from '@zercade-dev/narn-shared';
import type { Translate } from './log-presentation/types.js';
import { formatNumber } from './project-display.js';

/** In the order they are listed. */
const LABELS = {
  approved: 'strings:runs.agentApproved',
  strings: 'strings:runs.agentStrings',
  notes: 'strings:runs.agentNotes',
  terms: 'strings:runs.agentTerms',
  stageDetails: 'strings:runs.agentStageDetails',
  settings: 'strings:runs.agentSettings',
  warnings: 'strings:runs.agentWarnings',
} as const;

/** What an agent did in a run besides saving texts, like "Approved texts: 30". */
export function agentRunChanges(
  { approved, changed }: Pick<AgentRunSummary, 'approved' | 'changed'>,
  t: Translate,
): string[] {
  const amounts: Partial<Record<keyof typeof LABELS, number>> = { ...changed, approved };
  return (Object.keys(LABELS) as (keyof typeof LABELS)[]).flatMap((what) =>
    amounts[what] ? t(LABELS[what], { amount: formatNumber(amounts[what]) }) : [],
  );
}
