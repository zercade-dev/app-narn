import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RunStatus } from '@zercade-dev/narn-shared';
import { ApiError } from '../../hooks/use-api.js';
import { ConfirmSheet } from '../ui/confirm-sheet';
import { toast } from '@/lib/toast';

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
  const agent = run.agentSummary;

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
      // The server refuses an agent run only when none of its texts can go back.
      if (agent && err instanceof ApiError && err.status === 409) {
        toast.info(t('runs.revertNothing'));
      } else {
        toast.error((err as Error).message);
      }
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
      description={
        agent ? t('runs.revertAgentBody', { name: agent.keyName }) : t('runs.revertBody')
      }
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
