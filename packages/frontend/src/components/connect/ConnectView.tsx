import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { PSEUDO_LANGUAGE_CODE } from '@zercade-dev/narn-shared';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { languageName } from '../../lib/log-presentation/registry.js';
import { useApiKeyStore } from '../../stores/api-key-store.js';
import { accessFor, useProjectStore } from '../../stores/project-store.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { KeyList } from './KeyList.js';
import { SetupSteps } from './SetupSteps.js';

/** Stands where the key goes, once the key itself can't be shown any more. */
const PLACEHOLDER = 'YOUR_NARN_API_KEY';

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

/**
 * Connecting an agent: the person's NARN API keys and how to set an agent up with
 * one. `CreateKeyDialog` belongs to it, but is mounted in the app shell.
 */
export function ConnectView() {
  const { t } = useTranslation('connect');
  const load = useApiKeyStore((s) => s.load);
  // Which version this is comes with the vault status.
  const isLocal = useVaultStore(
    (s) => s.statusFetched && !s.loading && !s.error && !s.cloudManaged,
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6" data-testid="connect-view">
      <header className="space-y-3">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
        <Example />
      </header>

      <KeyList />
      {isLocal && (
        <p className="text-sm text-muted-foreground" data-testid="connect-local-note">
          {t('local')}
        </p>
      )}

      <Collapsible>
        <Card>
          <CardHeader>
            <CollapsibleTrigger
              className="group flex cursor-pointer items-start gap-2 text-left"
              data-testid="connect-setup-toggle"
            >
              <ChevronDown className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-panel-open:rotate-180" />
              <div className="min-w-0">
                <CardTitle>{t('setup.title')}</CardTitle>
                <CardDescription>{t('setup.description')}</CardDescription>
              </div>
            </CollapsibleTrigger>
          </CardHeader>
          <CollapsibleContent>
            <CardContent className="space-y-3">
              <p>{t('setup.placeholder', { placeholder: PLACEHOLDER })}</p>
              <SetupSteps apiKey={PLACEHOLDER} />
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>
    </div>
  );
}
