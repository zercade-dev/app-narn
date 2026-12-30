import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { endAccessKey, type AccessKey } from '../../lib/collab-api.js';
import { ConfirmSheet } from '../ui/confirm-sheet';
import { useAccessKeyRequest } from './use-access-key-request.js';

interface EndAccessSheetProps {
  readonly projectId: string;
  readonly accessKey: AccessKey;
  readonly reload: () => void;
  readonly onClose: () => void;
}

/** Asks before somebody loses their access, from the list of keys as well as from the members. */
export function EndAccessSheet({ projectId, accessKey, reload, onClose }: EndAccessSheetProps) {
  const { t } = useTranslation('collab');
  const { send, isBusy, problem } = useAccessKeyRequest(reload);
  const { id, name } = accessKey;

  const end = () =>
    send(async () => {
      await endAccessKey(projectId, id);
      onClose();
      toast.success(t('accessKeys.endAccess.done', { name }));
    });

  return (
    <ConfirmSheet
      open
      onOpenChange={() => {
        if (!isBusy) onClose();
      }}
      title={t('accessKeys.endAccess.title', { name })}
      description={t('accessKeys.endAccess.body')}
      confirmLabel={isBusy ? t('accessKeys.endAccess.busy') : t('accessKeys.endAccess.action')}
      confirmDisabled={isBusy}
      confirmTestId="end-access-confirm"
      cancelLabel={t('common:cancel')}
      cancelDisabled={isBusy}
      cancelTestId="end-access-cancel"
      onConfirm={() => void end()}
    >
      {problem && (
        <p role="alert" className="px-4 text-destructive">
          {problem}
        </p>
      )}
    </ConfirmSheet>
  );
}
