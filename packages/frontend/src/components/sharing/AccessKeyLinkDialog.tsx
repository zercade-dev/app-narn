import { useTranslation } from 'react-i18next';
import { parseNarnKey } from '@zercade-dev/narn-shared';
import { useAskBeforeLeaving } from '../../hooks/use-ask-before-leaving.js';
import type { NewAccessKey } from '../../lib/collab-api.js';
import { formatEnd } from '../../lib/project-display.js';
import { useAccessKeyLinkStore } from '../../stores/access-key-link-store.js';
import { CopyLink } from '../shared/CopyLink.js';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

interface OpenDialogProps {
  readonly created: NewAccessKey;
  readonly onClose: () => void;
}

/**
 * The link of a new access key. Nobody can look it up later, so only the button
 * closes the dialog.
 */
function OpenDialog({ created, onClose }: OpenDialogProps) {
  const { t } = useTranslation('collab');
  useAskBeforeLeaving(true);
  const { name, linkEndsAt } = created.accessKey;
  const parsed = parseNarnKey(created.key);
  return (
    <Dialog open>
      <DialogContent showCloseButton={false} data-testid="access-link-dialog">
        <DialogHeader>
          <DialogTitle className="break-words">{t('accessKeys.link.title', { name })}</DialogTitle>
          <DialogDescription>
            {t('accessKeys.link.body', { date: linkEndsAt && formatEnd(linkEndsAt) })}
          </DialogDescription>
        </DialogHeader>
        {parsed.ok && <CopyLink accessKey={parsed.key} />}
        <p className="text-muted-foreground">{t('accessKeys.link.onlyNow')}</p>
        <DialogFooter>
          <Button onClick={onClose} data-testid="access-link-done">
            {t('invites.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Mounted in the app shell and not in the Sharing tab, which goes away in a narrow
 * window and with the browser's Back button. The link has to survive both.
 */
export function AccessKeyLinkDialog() {
  const { created, close } = useAccessKeyLinkStore();
  return created && <OpenDialog created={created} onClose={close} />;
}
