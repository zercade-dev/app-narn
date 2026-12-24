import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { API_KEY_DEFAULT_HOURS, type ApiKeySummary } from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { extendApiKey } from '../../lib/api-keys.js';
import { useApiKeyStore } from '../../stores/api-key-store.js';
import { endsAfter } from './key-ends.js';
import { KeyEndSelect } from './KeyEndSelect.js';
import { useKeyRequest } from './use-key-request.js';

interface ExtendKeyDialogProps {
  readonly apiKey: ApiKeySummary;
  readonly onClose: () => void;
}

export function ExtendKeyDialog({ apiKey, onClose }: ExtendKeyDialogProps) {
  const { t } = useTranslation('connect');
  const load = useApiKeyStore((s) => s.load);
  const [ends] = useState(() => endsAfter(apiKey.expiresAt));
  const [hours, setHours] = useState(
    () => (ends.find((end) => end.hours === API_KEY_DEFAULT_HOURS) ?? ends[0]).hours,
  );
  const { send, isBusy, problem } = useKeyRequest();

  const extend = async () => {
    const isDone = await send(() => extendApiKey(apiKey.id, { expiresInHours: hours }), {
      404: t('problem.keyGone'),
      other: t('problem.extend'),
    });
    void load();
    if (isDone) onClose();
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="pr-8 break-words">
            {t('extend.title', { name: apiKey.name })}
          </DialogTitle>
          <DialogDescription>{t('extend.description')}</DialogDescription>
        </DialogHeader>
        <KeyEndSelect ends={ends} hours={hours} onChange={setHours} />
        {problem && (
          <p role="alert" className="text-destructive">
            {problem}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} data-testid="api-key-extend-cancel">
            {t('common:cancel')}
          </Button>
          <Button
            onClick={() => void extend()}
            disabled={isBusy}
            data-testid="api-key-extend-confirm"
          >
            {t('extend.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
