import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { MonitorSmartphone } from 'lucide-react';
import type { NarnKey } from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useHumanCheck } from '../../hooks/use-human-check.js';
import { useIsMobile } from '../../hooks/use-mobile-viewport.js';
import i18n from '../../i18n/index.js';
import { languageName } from '../../lib/log-presentation/registry.js';
import { openLink, problemOf, ShareError, type NewLink as About } from '../../lib/share-api.js';
import { buildLegalUrl, type LegalSlug } from '../legal/legal-links.js';
import { CopyLink } from './CopyLink.js';
import { HumanCheck } from './HumanCheck.js';
import { SharedFacts } from './SharedFrame.js';

const MIN_PASSPHRASE_LENGTH = 8;

/** What the person can do about an answer. Other failures are worth another try. */
const PROBLEMS: Record<string, string> = {
  // The first try worked, but its answer got lost or came too late.
  'wrong-passphrase': 'problem.otherPassphrase',
  'terms-changed': 'problem.termsChanged',
};
/** Answers after which this link can't be opened here any more. */
const OVER = new Set(['used', 'link-expired', 'ended', 'locked', 'invalid-key', 'not-saved']);

function LegalLink({ slug, children }: { readonly slug: LegalSlug; readonly children?: string }) {
  return (
    <a
      href={buildLegalUrl(slug, i18n.resolvedLanguage ?? 'en')}
      target="_blank"
      rel="noopener noreferrer"
      className="underline"
    >
      {children}
    </a>
  );
}

interface NewLinkProps {
  readonly link: NarnKey;
  readonly about: About;
  readonly onOpened: (keyId: string) => void;
  /** `code` says why the link can't be opened here any more. */
  readonly onOver: (code: string) => void;
}

/** A link nobody has used yet: what it is for, and the passphrase for later. */
export function NewLink({ link, about, onOpened, onOver }: NewLinkProps) {
  const { t } = useTranslation('shared');
  const id = useId();
  const [passphrase, setPassphrase] = useState('');
  const [repeated, setRepeated] = useState('');
  const [isAccepted, setIsAccepted] = useState(false);
  const [termsVersion, setTermsVersion] = useState(about.termsVersion);
  const [problem, setProblem] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  // On a phone this page is hidden.
  const check = useHumanCheck(!useIsMobile());
  // Somebody who has gone on to something else is not brought back by a late answer.
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);

  const missing = (): string | null => {
    if ([...passphrase].length < MIN_PASSPHRASE_LENGTH) return 'problem.tooShort';
    if (passphrase !== repeated) return 'problem.notTheSame';
    return isAccepted ? null : 'problem.accept';
  };

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (isBusy) return;
    const isMissing = missing();
    setProblem(isMissing);
    if (isMissing) return;
    setIsBusy(true);
    try {
      await openLink(link, { ...about, termsVersion }, passphrase, check);
      if (isShown.current) onOpened(link.id);
    } catch (err) {
      if (!isShown.current) return;
      setIsBusy(false);
      const { code, data } = err instanceof ShareError ? err : new ShareError('');
      if (OVER.has(code)) {
        onOver(code);
        return;
      }
      if (code === 'terms-changed') {
        setTermsVersion(String(data.termsVersion));
        setIsAccepted(false);
      }
      setProblem(PROBLEMS[code] ?? problemOf(err));
    }
  };

  return (
    <Card data-testid="shared-new-link">
      <CardHeader>
        <CardTitle className="text-lg break-words">{about.project.name}</CardTitle>
        <CardDescription>
          <SharedFacts owner={about.owner} endsAt={about.endsAt} />
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <p>{t('new.languages', { languages: about.languages.map(languageName).join(', ') })}</p>
        <div className="space-y-2 rounded-lg border border-border bg-muted/50 p-3">
          <p className="flex items-center gap-2 font-medium">
            <MonitorSmartphone className="size-4 shrink-0" aria-hidden />
            {t('new.oneBrowser')}
          </p>
          <p className="text-muted-foreground">{t('new.oneBrowserBody')}</p>
          <CopyLink accessKey={link} />
        </div>
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <input type="text" autoComplete="username" value={about.project.name} readOnly hidden />
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-first`}>{t('new.passphrase')}</Label>
            <Input
              id={`${id}-first`}
              type="password"
              autoComplete="new-password"
              readOnly={isBusy}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              aria-describedby={`${id}-hint`}
              data-testid="shared-new-passphrase"
            />
            <p id={`${id}-hint`} className="text-xs text-muted-foreground">
              {t('new.passphraseHint')}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-second`}>{t('new.repeat')}</Label>
            <Input
              id={`${id}-second`}
              type="password"
              autoComplete="new-password"
              readOnly={isBusy}
              value={repeated}
              onChange={(e) => setRepeated(e.target.value)}
              data-testid="shared-new-passphrase-again"
            />
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id={`${id}-accept`}
              checked={isAccepted}
              disabled={isBusy}
              onCheckedChange={(checked) => setIsAccepted(checked === true)}
              data-testid="shared-accept"
            />
            <label htmlFor={`${id}-accept`} className="leading-snug">
              <Trans
                t={t}
                i18nKey="new.accept"
                components={{
                  terms: <LegalLink slug="terms" />,
                  privacy: <LegalLink slug="privacy" />,
                  cookies: <LegalLink slug="cookies" />,
                }}
              />
            </label>
          </div>
          {problem && (
            <p role="alert" className="text-destructive" data-testid="shared-problem">
              {t(problem)}
            </p>
          )}
          <HumanCheck check={check} isWaiting={isBusy} />
          <Button type="submit" size="lg" disabled={isBusy} data-testid="shared-open">
            {isBusy ? t('new.opening') : t('new.open')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
