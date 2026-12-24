import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import App from '../../App.js';
import {
  sharedSessionIsBack,
  startShareRenewal,
  useSharedProject,
  type OverReason,
} from '../../stores/shared-project-store.js';
import { PassphraseForm } from './PassphraseForm.js';
import {
  AllProjectsLink,
  PageTitle,
  SharedFacts,
  SharedFrame,
  SharedMessage,
  type MessageId,
} from './SharedFrame.js';

const MESSAGES: Record<OverReason, MessageId> = {
  ended: 'ended',
  expired: 'ended',
  removed: 'ended',
  replaced: 'replaced',
  locked: 'locked',
  invalid: 'invalid',
  'no-key': 'no-key',
};

/** The app at `/shared/<key id>/…`, once this browser has shown that it may open it. */
export default function SharedProjectPage() {
  const { t } = useTranslation('shared');
  const { status, over, shared, saved } = useSharedProject();

  useEffect(() => {
    void sharedSessionIsBack();
    return startShareRenewal();
  }, []);

  // While the passphrase is asked for again, the app stays there with whatever was typed.
  if (shared && status !== 'over') {
    return (
      <>
        <App />
        <Dialog open={status === 'passphrase'}>
          {/* On a phone held sideways it is higher than the screen. Not centered with a
              transform, because that would also move the windows the check opens. */}
          <DialogContent
            showCloseButton={false}
            className="inset-0 m-auto h-fit translate-none overflow-y-auto"
            data-testid="shared-passphrase-dialog"
          >
            <DialogHeader>
              <DialogTitle>{t('passphrase.title')}</DialogTitle>
              <DialogDescription>{t('passphrase.goOn')}</DialogDescription>
            </DialogHeader>
            <PassphraseForm />
            <AllProjectsLink />
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <SharedFrame>
      {status === 'starting' && (
        <p role="status" className="py-8 text-center text-muted-foreground">
          {t('new.opening')}
        </p>
      )}
      {status === 'over' && <SharedMessage id={MESSAGES[over!]} />}
      {status === 'unreachable' && (
        <Card>
          <CardContent className="space-y-3">
            <p role="alert">{t('problem.unreachable')}</p>
            <Button autoFocus onClick={() => void sharedSessionIsBack()}>
              {t('tryAgain')}
            </Button>
          </CardContent>
        </Card>
      )}
      {status === 'passphrase' && saved && (
        <Card>
          <CardHeader>
            <CardTitle className="break-words">
              <PageTitle>{saved.project}</PageTitle>
            </CardTitle>
            <CardDescription>
              <SharedFacts owner={saved.owner} endsAt={saved.endsAt} />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PassphraseForm />
          </CardContent>
        </Card>
      )}
      <AllProjectsLink />
    </SharedFrame>
  );
}
