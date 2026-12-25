import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Loader2 } from 'lucide-react';
import type { CreateApiKeyResponse } from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAskBeforeLeaving } from '../../hooks/use-ask-before-leaving.js';
import { useApiKeyStore } from '../../stores/api-key-store.js';
import { CopyText } from './CopyText.js';

const LOOK_EVERY_MS = 3000;
const LOOK_AT_LEAST_EVERY_MS = 60_000;

/** Looks again and again whether the key was used, less often while the server refuses. */
function useIsConnected(id: string): boolean {
  const isConnected = useApiKeyStore(
    (s) => s.keys?.some((key) => key.id === id && key.lastUsedAt) ?? false,
  );
  const { isLoading, failures, load } = useApiKeyStore();
  const pause = Math.min(LOOK_EVERY_MS * 2 ** failures, LOOK_AT_LEAST_EVERY_MS);

  useEffect(() => {
    if (isConnected || isLoading) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, pause);
    return () => clearInterval(timer);
  }, [isConnected, isLoading, load, pause]);

  return isConnected;
}

interface NewKeyProps {
  readonly created: CreateApiKeyResponse;
  readonly onDone: () => void;
}

/** The link with the new key, this once, for the NARN on the person's computer. */
export function NewKey({ created, onDone }: NewKeyProps) {
  const { t } = useTranslation('connect');
  const id = useId();
  const isConnected = useIsConnected(created.apiKey.id);
  const canCheck = useApiKeyStore((s) => s.failures < 3);

  useAskBeforeLeaving(!isConnected);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('newKey.title')}</DialogTitle>
        <DialogDescription id={id}>{t('newKey.description')}</DialogDescription>
      </DialogHeader>
      <CopyText
        text={`${globalThis.location.origin}/#${created.key}`}
        describedBy={id}
        testId="new-key-copy"
        autoFocus
      />
      <DialogFooter className="items-center justify-between">
        <p role="status" className="flex items-center gap-2" data-testid="new-key-status">
          {isConnected ? (
            <Check className="size-4 text-status-pass" aria-hidden />
          ) : (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          )}
          {isConnected
            ? t('newKey.connected')
            : t(canCheck ? 'newKey.waiting' : 'newKey.cannotCheck')}
        </p>
        <Button
          // The second click of a double click on "Create key" can land here.
          onClick={(event) => event.detail < 2 && onDone()}
          data-testid="new-key-done"
        >
          {t('newKey.done')}
        </Button>
      </DialogFooter>
    </>
  );
}
