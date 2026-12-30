import { useId, useRef, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useHumanCheck } from '../../hooks/use-human-check.js';
import { problemOf, ShareError } from '../../lib/share-api.js';
import { enterPassphrase, useSharedProject } from '../../stores/shared-project-store.js';
import { HumanCheck } from './HumanCheck.js';

/** Asks for the passphrase until it is right or the key can't be used any more. */
export function PassphraseForm() {
  const { t } = useTranslation('shared');
  const id = useId();
  const project = useSharedProject((s) => s.saved?.project);
  const [passphrase, setPassphrase] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [isWrong, setIsWrong] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const check = useHumanCheck();
  const field = useRef<HTMLInputElement>(null);

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (!passphrase || isBusy) return;
    setIsBusy(true);
    setProblem(null);
    setIsWrong(false);
    try {
      await enterPassphrase(passphrase, check);
    } catch (err) {
      // The button lost the focus while it was disabled.
      field.current?.focus();
      if (err instanceof ShareError && err.code === 'wrong-passphrase') {
        setProblem(t('problem.wrongPassphrase', { count: Number(err.data.triesLeft) }));
        setIsWrong(true);
        field.current?.select();
      } else {
        setProblem(t(problemOf(err)));
      }
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3">
      {/* Lets password managers tell several shared projects apart. */}
      <input type="text" autoComplete="username" value={project ?? ''} readOnly hidden />
      <div className="space-y-1.5">
        <Label htmlFor={id}>{t('passphrase.label')}</Label>
        <Input
          ref={field}
          id={id}
          type="password"
          autoComplete="current-password"
          autoFocus
          readOnly={isBusy}
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          aria-invalid={isWrong}
          aria-describedby={`${id}-problem`}
          data-testid="shared-passphrase"
        />
        <p id={`${id}-problem`} role="alert" className="text-destructive">
          {problem}
        </p>
      </div>
      <p className="text-xs text-muted-foreground">{t('passphrase.forgot')}</p>
      <HumanCheck check={check} isWaiting={isBusy} />
      <Button type="submit" disabled={!passphrase || isBusy} data-testid="shared-passphrase-submit">
        {isBusy ? t('new.opening') : t('new.open')}
      </Button>
    </form>
  );
}
