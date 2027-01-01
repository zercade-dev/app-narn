import { useTranslation } from 'react-i18next';
import type { AgentRunSummary } from '@zercade-dev/narn-shared';
import { cn } from '@/lib/utils';
import { agentRunChanges } from '../../lib/agent-run-changes.js';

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
  const parts = agentRunChanges({ approved, changed }, t);
  if (parts.length === 0) return null;
  return (
    <p className={cn('text-xs whitespace-normal text-muted-foreground', className)} {...rest}>
      {parts.join(' · ')}
    </p>
  );
}
