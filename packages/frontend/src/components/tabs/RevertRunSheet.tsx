import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RunStatus } from '@zercade-dev/narn-shared';
import { ApiError } from '../../hooks/use-api.js';
import { hasBackup } from '@/lib/agent-run';
import { ConfirmSheet } from '../ui/confirm-sheet';
import { toast } from '@/lib/toast';

/** Why the server has refused, if no text of an agent's run can go back. */
function reasonOf(err: unknown): 'runs.revertNothing' | 'runs.revertGone' | undefined {
  const answer = err instanceof ApiError ? (err.data as { reverted?: number; total?: number }) : {};
  if (answer?.reverted !== 0) return undefined;
  // Without a list of texts, nobody has changed them. The list itself is gone.
  return answer.total === 0 ? 'runs.revertGone' : 'runs.revertNothing';
}

/** Asks before the texts of a run go back to what they were, and tells how many did. */
export function RevertRunSheet({
  run,
  onRevert,
  onClose,
}: Readonly<{
  run: RunStatus;
  onRevert: () => Promise<{ reverted: number; total: number }>;
  onClose: () => void;
}>) {
  const { t } = useTranslation('strings');
  const [isBusy, setIsBusy] = useState(false);
  const isByAgent = run.kind === 'agent';

  const revert = async () => {
    setIsBusy(true);
    try {
      const { reverted, total } = await onRevert();
      const others = total - reverted;
      toast.success(
        others === 0
          ? t('runs.revertSuccess', { count: reverted })
          : t('runs.revertPartly', { reverted, total, count: others }),
      );
    } catch (err) {
      const reason = reasonOf(err);
      if (reason) toast.info(t(reason));
      else toast.error((err as Error).message);
    }
    onClose();
  };

  return (
    <ConfirmSheet
      open
      onOpenChange={() => {
        if (!isBusy) onClose();
      }}
      title={t('runs.revertTitle')}
      description={[
        t(isByAgent ? 'runs.revertAgentBody' : 'runs.revertBody'),
        run.agentSummary?.changed && t('runs.revertAgentOthers'),
        hasBackup(run.agentSummary) && t('runs.restoreBackup'),
      ]
        .filter(Boolean)
        .join(' ')}
      confirmLabel={isBusy ? t('runs.reverting') : t('runs.revertConfirm')}
      confirmDisabled={isBusy}
      confirmTestId="revert-run-confirm"
      cancelLabel={t('common:cancel')}
      cancelDisabled={isBusy}
      cancelTestId="revert-run-cancel"
      onConfirm={() => void revert()}
    />
  );
}
