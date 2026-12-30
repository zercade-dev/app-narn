import { useTranslation } from 'react-i18next';
import type { AgentRunSummary } from '@zercade-dev/narn-shared';
import { cn } from '@/lib/utils';

/** Their keys in namespace `strings`, in the order they are listed. */
const LABELS = {
  approved: 'runs.agentApproved',
  strings: 'runs.agentStrings',
  notes: 'runs.agentNotes',
  terms: 'runs.agentTerms',
  stageDetails: 'runs.agentStageDetails',
  settings: 'runs.agentSettings',
  warnings: 'runs.agentWarnings',
} as const;

/**
 * What an agent did in a run besides saving texts, on one line: "Approved texts: 30 ·
 * Glossary terms: 4". Nothing if there was nothing else.
 */
export function AgentRunChanges({
  approved,
  changed,
  className,
  ...rest
}: Readonly<
  Pick<AgentRunSummary, 'approved' | 'changed'> & { className?: string; 'data-testid'?: string }
>) {
  const { t } = useTranslation('strings');
  const amounts: Partial<Record<keyof typeof LABELS, number>> = { ...changed, approved };
  const parts = (Object.keys(LABELS) as (keyof typeof LABELS)[]).flatMap((what) =>
    amounts[what] ? t(LABELS[what], { amount: amounts[what].toLocaleString() }) : [],
  );
  if (parts.length === 0) return null;
  return (
    <p className={cn('text-xs whitespace-normal text-muted-foreground', className)} {...rest}>
      {parts.join(' · ')}
    </p>
  );
}
