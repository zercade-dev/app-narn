import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { closeSession } from '../../lib/share-api.js';
import { forgetSharedProject, type SavedKey } from '../../lib/share-storage.js';
import { SharedFacts } from './SharedFrame.js';
import { useSavedKeys } from './use-saved-keys.js';

/** The projects this browser has a key for. Nothing at all when there are none. */
export function SavedProjects({ onOpen }: { readonly onOpen: (keyId: string) => void }) {
  const { t } = useTranslation('shared');
  const { keys, list } = useSavedKeys();
  const [isLeaving, setIsLeaving] = useState<SavedKey | null>(null);

  const remove = async (key: SavedKey): Promise<void> => {
    setIsLeaving(null);
    // Not first: without a connection it takes a while until that has failed.
    void closeSession(key.id).catch(() => {});
    await forgetSharedProject(key.id).catch(() => {});
    await list();
  };

  if (keys.length === 0) return null;
  return (
    <Card data-testid="shared-saved">
      <CardHeader>
        <CardTitle>{t('saved.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {keys.map((key) => {
            const { ended } = key;
            return (
              <li key={key.id} className="flex flex-wrap items-center gap-2 py-2">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium break-words">{key.project}</p>
                  <p className="text-xs text-muted-foreground">
                    {ended ? (
                      t('saved.ended')
                    ) : (
                      <SharedFacts owner={key.owner} endsAt={key.endsAt} />
                    )}
                  </p>
                </div>
                {!ended && (
                  <Button onClick={() => onOpen(key.id)} data-testid={`shared-open-${key.id}`}>
                    {t('saved.open')}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  onClick={() => (ended ? void remove(key) : setIsLeaving(key))}
                  data-testid={`shared-remove-${key.id}`}
                >
                  {t('saved.remove')}
                </Button>
              </li>
            );
          })}
        </ul>
      </CardContent>
      <ConfirmSheet
        open={isLeaving !== null}
        onOpenChange={(open) => !open && setIsLeaving(null)}
        title={t('saved.removeTitle')}
        description={t('saved.removeBody', { name: isLeaving?.project })}
        confirmLabel={t('saved.remove')}
        cancelLabel={t('saved.cancel')}
        confirmTestId="shared-remove-confirm"
        onConfirm={() => isLeaving && void remove(isLeaving)}
      />
    </Card>
  );
}
