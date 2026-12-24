import { useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { changeAccessKeyEnd, type AccessKey } from '../../lib/collab-api.js';
import { formatEnd } from '../../lib/project-display.js';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { DEFAULT_END, hoursFromNow } from './access-end.js';
import { EndField } from './EndField.js';
import { useAccessKeyRequest } from './use-access-key-request.js';

interface ChangeEndDialogProps {
  readonly projectId: string;
  readonly accessKey: AccessKey;
  readonly reload: () => void;
  readonly onClose: () => void;
}

export function ChangeEndDialog({ projectId, accessKey, reload, onClose }: ChangeEndDialogProps) {
  const { t } = useTranslation('collab');
  const [end, setEnd] = useState(DEFAULT_END);
  const { send, isBusy, problem, setProblem } = useAccessKeyRequest(reload);
  const { id, name, expiresAt } = accessKey;

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    const expiresInHours = hoursFromNow(end);
    if (expiresInHours === undefined) {
      setProblem(t('accessKeys.problem.day'));
      return;
    }
    void send(async () => {
      const changed = await changeAccessKeyEnd(projectId, id, expiresInHours);
      onClose();
      toast.success(t('accessKeys.changeEnd.done', { name, date: formatEnd(changed.expiresAt) }));
    });
  };

  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!isBusy) onClose();
      }}
    >
      <DialogContent data-testid="change-end-dialog">
        {/* The browser's own messages about the day would be in another style and language. */}
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle className="pr-8 break-words">
              {t('accessKeys.changeEnd.title', { name })}
            </DialogTitle>
            <DialogDescription>
              {t('accessKeys.changeEnd.body', { date: formatEnd(expiresAt) })}
            </DialogDescription>
          </DialogHeader>
          <EndField end={end} onChange={setEnd} />
          {problem && (
            <p role="alert" className="text-destructive">
              {problem}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isBusy}
              data-testid="change-end-cancel"
            >
              {t('common:cancel')}
            </Button>
            <Button type="submit" disabled={isBusy} data-testid="change-end-save">
              {isBusy ? t('common:saving') : t('common:save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
