import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { agentPrograms } from './agent-programs.js';
import { CopyText } from './CopyText.js';

/** What to paste where, for each program, with this key already in it. */
export function SetupSteps({ apiKey }: { readonly apiKey: string }) {
  const { t } = useTranslation('connect');
  const id = useId();
  const programs = agentPrograms(globalThis.location.origin, apiKey);
  return (
    <Tabs defaultValue={programs[0].id} data-testid="agent-setup">
      <TabsList className="flex-wrap justify-start group-data-horizontal/tabs:h-fit">
        {programs.map((program) => (
          <TabsTrigger
            key={program.id}
            value={program.id}
            className="h-7 flex-none px-2"
            data-testid={`agent-setup-${program.id}`}
          >
            {program.name ?? t('setup.other')}
          </TabsTrigger>
        ))}
      </TabsList>
      {programs.map((program) => (
        <TabsContent key={program.id} value={program.id} className="space-y-3 pt-1">
          {program.steps.map(({ say, text, file }) => (
            <div key={say} className="space-y-1.5">
              <p id={`${id}-${say}`}>{t(`setup.${say}`, { file })}</p>
              <CopyText
                text={text}
                describedBy={`${id}-${say}`}
                testId={`agent-setup-copy-${say}`}
              />
            </div>
          ))}
          {program.hints?.map((hint) => (
            <p key={hint} className="text-xs text-muted-foreground">
              {t(`setup.${hint}`)}
            </p>
          ))}
          <p>{t('setup.restart')}</p>
        </TabsContent>
      ))}
    </Tabs>
  );
}
