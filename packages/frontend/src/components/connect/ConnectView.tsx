import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { PSEUDO_LANGUAGE_CODE } from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { languageName } from '../../lib/language-name.js';
import { useApiKeyStore } from '../../stores/api-key-store.js';
import { accessFor, useProjectStore } from '../../stores/project-store.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { useViewStore } from '../../stores/view-store.js';
import { KeyList } from './KeyList.js';
import { SetupSteps } from './SetupSteps.js';
import { useVersion } from './use-version.js';
import { WebProjects } from './WebProjects.js';

const RETRY_MS = 5_000;

/** Something to say to the agent, about the open project if it is translated into a language. */
function Example() {
  const { t } = useTranslation('connect');
  const project = useProjectStore((s) => s.projects.find(({ id }) => id === s.activeProjectId));
  const { role, writableLanguages } = useProjectStore((s) => accessFor(s, s.activeProjectId));
  const languages = role === 'collaborator' ? writableLanguages : (project?.activeLanguages ?? []);
  const language = languages.find(
    (code) => code !== project?.sourceLanguage && code !== PSEUDO_LANGUAGE_CODE,
  );
  return (
    <p className="rounded-md border border-dashed p-3 text-sm" data-testid="connect-example">
      {project && language
        ? t('example', { project: project.name, language: languageName(language) })
        : t('exampleAny')}
    </p>
  );
}

/** What to do in the web version, before the agent on the person's computer can start. */
function HowItWorks() {
  const { t } = useTranslation('connect');
  const openGuide = useViewStore((s) => s.openGuide);
  return (
    <Card data-testid="connect-steps">
      <CardHeader>
        <CardTitle>{t('steps.title')}</CardTitle>
        <CardDescription>{t('steps.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            {t('steps.install')}{' '}
            <Button
              variant="link"
              className="h-auto p-0"
              onClick={() => openGuide('usage-docker')}
              data-testid="connect-install-guide"
            >
              {t('steps.installGuide')}
            </Button>
          </li>
          <li>{t('steps.key')}</li>
          <li>{t('steps.paste')}</li>
        </ol>
      </CardContent>
    </Card>
  );
}

/** NARN couldn't be asked which version it is. Asks again until it can. */
function NotLoaded() {
  const { t } = useTranslation('connect');
  const refresh = useVaultStore((s) => s.refresh);
  useEffect(() => {
    // While it asks, this isn't shown, so the next try starts anew.
    const timer = setTimeout(() => void refresh().catch(() => {}), RETRY_MS);
    return () => clearTimeout(timer);
  }, [refresh]);
  return (
    <p role="alert" className="text-destructive" data-testid="connect-failed">
      {t('web.failed')}
    </p>
  );
}

/**
 * Connecting an agent. Agents work with a NARN on the same computer: there, this shows how
 * to set one up, and the projects of the web version it can work on. In the web version it
 * has the keys that let such a NARN in. `CreateKeyDialog` belongs to it, but is mounted in
 * the app shell.
 */
export function ConnectView() {
  const { t } = useTranslation('connect');
  const version = useVersion();
  const hasFailed = useVaultStore((s) => s.error !== null);
  const loadKeys = useApiKeyStore((s) => s.load);

  useEffect(() => {
    if (version === 'web') void loadKeys();
  }, [version, loadKeys]);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6" data-testid="connect-view">
      <header className="space-y-3">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
        <p className="text-sm text-muted-foreground" data-testid="connect-own-providers">
          {t('ownProviders')}
        </p>
        <Example />
      </header>

      {version === null && hasFailed && <NotLoaded />}
      {version === 'local' && (
        <>
          <Card data-testid="connect-setup">
            <CardHeader>
              <CardTitle>{t('setup.title')}</CardTitle>
              <CardDescription>{t('setup.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <SetupSteps />
            </CardContent>
          </Card>
          <WebProjects />
        </>
      )}
      {version === 'web' && (
        <>
          <HowItWorks />
          <KeyList />
        </>
      )}
    </div>
  );
}
