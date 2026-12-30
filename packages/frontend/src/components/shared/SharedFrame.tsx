import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import i18n from '../../i18n/index.js';
import { formatEnd } from '../../lib/project-display.js';
import type { SavedKey } from '../../lib/share-storage.js';
import { useUiSettings, type UiLanguage } from '../../stores/ui-settings-store.js';
import { buildLegalUrl, LEGAL_PAGES } from '../legal/legal-links.js';
import { UiLanguageSelect } from '../settings/UiLanguageSelect.js';

/** Around everything somebody sees before the shared project itself is open. */
export function SharedFrame({ children }: { readonly children: ReactNode }) {
  const { t } = useTranslation('legal');
  const { t: tSettings } = useTranslation('settings');
  return (
    <div className="flex min-h-svh flex-col text-sm">
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
        <a href="/" className="font-heading text-base font-semibold">
          NARN
        </a>
        <UiLanguageSelect label={tSettings('languageTitle')} />
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 space-y-4 px-4 py-8">{children}</main>
      <footer className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-4 py-3 text-xs text-muted-foreground">
        {LEGAL_PAGES.slice(0, 3).map(({ slug, labelKey }) => (
          <a
            key={slug}
            href={buildLegalUrl(slug, i18n.resolvedLanguage ?? 'en')}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:underline"
          >
            {t(labelKey)}
          </a>
        ))}
      </footer>
    </div>
  );
}

/**
 * The heading of what is shown. It takes the focus when that has replaced whatever had it,
 * so that people who don't see the page notice it, too, and go on from there.
 */
export function PageTitle({ children }: { readonly children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) title.current!.focus();
  }, []);
  return (
    <h1 ref={title} tabIndex={-1} className="outline-none">
      {children}
    </h1>
  );
}

export type MessageId =
  | 'used'
  | 'no-key'
  | 'link-expired'
  | 'ended'
  | 'invalid'
  | 'invite-code'
  | 'member'
  | 'no-storage'
  | 'phone'
  | 'replaced'
  | 'locked'
  | 'not-here';

/** Why it doesn't go on here, and what the person can do. */
export function SharedMessage({
  id,
  children,
}: {
  readonly id: MessageId;
  readonly children?: ReactNode;
}) {
  const { t } = useTranslation('shared');
  return (
    <Card role="status" data-testid={`shared-message-${id}`}>
      <CardHeader>
        <CardTitle>
          <PageTitle>{t(`message.${id}.title`)}</PageTitle>
        </CardTitle>
        <CardDescription>{t(`message.${id}.body`)}</CardDescription>
      </CardHeader>
      {children && <CardContent className="space-y-3">{children}</CardContent>}
    </Card>
  );
}

/** Who shares the project, and until when. */
export function SharedFacts({ owner, endsAt }: Readonly<Pick<SavedKey, 'owner' | 'endsAt'>>) {
  const { t } = useTranslation('shared');
  return (
    <>
      {owner ? t('sharedBy', { owner }) : t('sharedByOwner')} ·{' '}
      {t('endsOn', { date: formatEnd(endsAt) })}
    </>
  );
}

export const allProjectsPath = (language: UiLanguage): string => `/shared?lang=${language}`;

/** From a shared project to the page that lists all of this browser. */
export function AllProjectsLink() {
  const { t } = useTranslation('shared');
  const language = useUiSettings((s) => s.language);
  return (
    <a
      href={allProjectsPath(language)}
      className="inline-block text-sm text-muted-foreground underline"
    >
      {t('allProjects')}
    </a>
  );
}
