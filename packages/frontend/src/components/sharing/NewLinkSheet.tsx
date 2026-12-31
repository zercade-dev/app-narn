import { useTranslation } from 'react-i18next';
import { replaceAccessKey, type AccessKey, type NewAccessKey } from '../../lib/collab-api.js';
import { ConfirmSheet } from '../ui/confirm-sheet';
import { useAccessKeyRequest } from './use-access-key-request.js';

interface NewLinkSheetProps {
  readonly projectId: string;
  readonly accessKey: AccessKey;
  readonly reload: () => void;
  readonly onCreated: (created: NewAccessKey) => void;
  readonly onClose: () => void;
}

/** Asks before somebody gets a new link, because the one from before stops working. */
export function NewLinkSheet({
  projectId,
  accessKey,
  reload,
  onCreated,
  onClose,
}: NewLinkSheetProps) {
  const { t } = useTranslation('collab');
  const { send, isBusy, problem } = useAccessKeyRequest(reload);
  const { id, name } = accessKey;

  const replace = () =>
    send(async () => {
      onCreated(await replaceAccessKey(projectId, id));
    });

  return (
    <ConfirmSheet
      open
      onOpenChange={() => {
        if (!isBusy) onClose();
      }}
      title={t('accessKeys.newLink.title', { name })}
      description={t('accessKeys.newLink.body')}
      confirmLabel={t('accessKeys.newLink.confirm')}
      confirmVariant="default"
      confirmDisabled={isBusy}
      confirmTestId="new-link-confirm"
      cancelLabel={t('common:cancel')}
      cancelDisabled={isBusy}
      cancelTestId="new-link-cancel"
      onConfirm={() => void replace()}
    >
      {problem && (
        <p role="alert" className="px-4 text-destructive">
          {problem}
        </p>
      )}
    </ConfirmSheet>
  );
}
