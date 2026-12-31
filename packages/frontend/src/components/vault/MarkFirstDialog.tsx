import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useMarkQuestion } from '../../lib/mark-first.js';
import { useSay } from './use-say.js';

/**
 * Says in the web version which key needs its mark, before the way to the vault page: that
 * is outside of the app, so whoever goes there has to know why. Mount once.
 */
export function MarkFirstDialog() {
  const { t } = useTranslation('vault');
  const say = useSay();
  const question = useMarkQuestion((s) => s.question);
  return (
    <Dialog
      open={question !== undefined}
      onOpenChange={(next) => {
        if (!next) question?.onCancel();
      }}
    >
      <DialogContent data-testid="mark-first">
        <DialogHeader>
          <DialogTitle>{t('key.askTier')}</DialogTitle>
          <DialogDescription>
            {question && say(question.why)}
            {question?.isLost && ` ${t('tier.thenAgain')}`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={question?.onCancel}>
            {t('cancel')}
          </Button>
          <Button onClick={question?.onLeave}>{t('goToVault')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
