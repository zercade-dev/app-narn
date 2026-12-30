import { useTranslation } from 'react-i18next';
import type { ApiKeySummary } from '@zercade-dev/narn-shared';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { deleteApiKey } from '../../lib/api-keys.js';
import { useApiKeyStore } from '../../stores/api-key-store.js';
import { useKeyRequest } from './use-key-request.js';

interface DeleteKeySheetProps {
  readonly apiKey: ApiKeySummary;
  readonly onClose: () => void;
}

export function DeleteKeySheet({ apiKey, onClose }: DeleteKeySheetProps) {
  const { t } = useTranslation('connect');
  const load = useApiKeyStore((s) => s.load);
  const { send, isBusy, problem } = useKeyRequest();

  const remove = async () => {
    const isDone = await send(() => deleteApiKey(apiKey.id), { other: t('problem.delete') });
    if (!isDone) return;
    void load();
    onClose();
  };

  return (
    <ConfirmSheet
      open
      onOpenChange={onClose}
      title={t('delete.title', { name: apiKey.name })}
      description={t('delete.body')}
      confirmLabel={t('delete.action')}
      confirmDisabled={isBusy}
      confirmTestId="api-key-delete-confirm"
      cancelLabel={t('common:cancel')}
      cancelTestId="api-key-delete-cancel"
      onConfirm={() => void remove()}
    >
      {problem && (
        <p role="alert" className="px-4 text-destructive">
          {problem}
        </p>
      )}
    </ConfirmSheet>
  );
}
