import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy } from 'lucide-react';
import { toast } from '@/lib/toast';
import { getErrorMessage } from '@/lib/utils';
import { CollabApiError, createInvite, getNickname } from '../../lib/collab-api.js';
import { useViewStore } from '../../stores/view-store.js';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../ui/dialog';

interface InviteByCodeProps {
  readonly projectId: string;
  /** Loads the list of invite codes again. */
  readonly reload: () => void;
}

/** Makes one-use invite codes, each shown exactly once. The owner needs a nickname for it. */
export function InviteByCode({ projectId, reload }: InviteByCodeProps) {
  const { t } = useTranslation('collab');
  const setView = useViewStore((s) => s.setView);
  /** `null` until the server has answered. */
  const [needsNickname, setNeedsNickname] = useState<boolean | null>(null);
  const [generating, setGenerating] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);
  const shownCode = useRef<HTMLElement>(null);

  useEffect(() => {
    getNickname().then(
      (nickname) => setNeedsNickname(nickname === null),
      // Making a code fails with the same hint if there is none.
      () => setNeedsNickname(false),
    );
  }, []);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const { code } = await createInvite(projectId);
      setNewCode(code);
      reload();
    } catch (err) {
      const code = err instanceof CollabApiError ? err.code : undefined;
      if (code === 'nickname_required') {
        toast.error(t('invites.errorNicknameRequired'));
      } else if (code === 'too_many_pending_invites') {
        toast.error(t('invites.errorTooManyPendingInvites'));
      } else {
        toast.error(t('invites.generateFailed', { message: getErrorMessage(err) }));
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!newCode) return;
    try {
      await navigator.clipboard.writeText(newCode);
      toast.success(t('invites.codeCopied'));
    } catch {
      getSelection()?.selectAllChildren(shownCode.current!);
      toast.error(t('errors:copyRefused'));
    }
  };

  return (
    <>
      {needsNickname ? (
        <div
          className="rounded-md border border-dashed p-3 text-sm text-muted-foreground"
          data-testid="nickname-required-callout"
        >
          {t('invites.nicknameRequiredBody')}{' '}
          <button
            type="button"
            className="text-foreground underline"
            onClick={() => setView('account')}
            data-testid="nickname-required-link"
          >
            {t('invites.nicknameRequiredLink')}
          </button>
        </div>
      ) : (
        <Button
          onClick={() => void handleGenerate()}
          disabled={generating || needsNickname === null}
          data-testid="generate-invite-btn"
        >
          {generating ? t('invites.generating') : t('invites.generateButton')}
        </Button>
      )}

      <Dialog open={newCode !== null} onOpenChange={(open) => !open && setNewCode(null)}>
        <DialogContent data-testid="invite-code-dialog">
          <DialogHeader>
            <DialogTitle>{t('invites.codeDialogTitle')}</DialogTitle>
            <DialogDescription>{t('invites.codeShownOnce')}</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2">
            <code
              ref={shownCode}
              className="flex-1 font-mono text-sm"
              data-testid="invite-code-value"
            >
              {newCode}
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleCopy()}
              data-testid="invite-code-copy"
            >
              <Copy className="size-3.5" />
              {t('invites.copy')}
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setNewCode(null)} data-testid="invite-code-dialog-close">
              {t('invites.done')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
