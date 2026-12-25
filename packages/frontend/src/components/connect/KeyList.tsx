import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApiKeySummary } from '@zercade-dev/narn-shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatDateAndTime } from '../../lib/project-display.js';
import { useApiKeyStore } from '../../stores/api-key-store.js';
import { useProjectStore } from '../../stores/project-store.js';
import { DeleteKeySheet } from './DeleteKeySheet.js';
import { ExtendKeyDialog } from './ExtendKeyDialog.js';
import { PERMISSIONS } from './permissions.js';
import { someNames, useKeyProjects } from './use-key-projects.js';

const isOver = (key: ApiKeySummary): boolean => Date.parse(key.expiresAt) <= Date.now();

/** The projects of a key by name. The ones the person can't open any more are only counted. */
function ProjectNames({ ids }: { readonly ids: string[] }) {
  const { t } = useTranslation('connect');
  const projects = useKeyProjects();
  const isLoaded = useProjectStore((s) => s.loaded);
  if (!isLoaded) return null;
  const names = projects.filter(({ id }) => ids.includes(id)).map(({ name }) => name);
  const gone = ids.length - names.length;
  return [someNames(names, t), gone > 0 && t('keys.gone', { count: gone })]
    .filter(Boolean)
    .join(', ');
}

interface KeyRowProps {
  readonly apiKey: ApiKeySummary;
  readonly onExtend: () => void;
  readonly onDelete: () => void;
}

function KeyRow({ apiKey, onExtend, onDelete }: KeyRowProps) {
  const { t } = useTranslation('connect');
  const { id, name, hint, permissions, projectIds, lastUsedAt } = apiKey;
  const over = isOver(apiKey);
  const end = formatDateAndTime(apiKey.expiresAt);
  const allowed = PERMISSIONS.filter((permission) => permissions.includes(permission));
  return (
    <li
      className="flex items-start justify-between gap-3 rounded-md border px-3 py-2"
      data-testid={`api-key-${id}`}
    >
      <div className="min-w-0 space-y-0.5 text-xs break-words">
        <p className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className="min-w-0 font-medium">{name}</span>
          <code className="text-xs text-muted-foreground">narn_api_…{hint}</code>
          {over && <Badge variant="destructive">{t('keys.ended')}</Badge>}
        </p>
        <p>
          {allowed.length > 0
            ? allowed.map((permission) => t(`permissions.${permission}`)).join(' · ')
            : t('keys.onlyRead')}
        </p>
        <p>{projectIds ? <ProjectNames ids={projectIds} /> : t('allProjects')}</p>
        <p className="text-muted-foreground">
          {lastUsedAt
            ? t('keys.lastUsed', { date: formatDateAndTime(lastUsedAt) })
            : t('keys.neverUsed')}
          {' · '}
          {over ? t('keys.endedOn', { date: end }) : t('keys.endsOn', { date: end })}
        </p>
      </div>
      <div className="flex shrink-0 gap-1">
        <Button variant="outline" size="sm" onClick={onExtend} data-testid={`api-key-extend-${id}`}>
          {t('extend.action')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive"
          onClick={onDelete}
          data-testid={`api-key-delete-${id}`}
        >
          {t('delete.action')}
        </Button>
      </div>
    </li>
  );
}

export function KeyList() {
  const { t } = useTranslation('connect');
  const { keys, failures, load, setIsCreating } = useApiKeyStore();
  const [extending, setExtending] = useState<ApiKeySummary | null>(null);
  const [deleting, setDeleting] = useState<ApiKeySummary | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('keys.title')}</CardTitle>
        <CardDescription>{t('keys.description')}</CardDescription>
        <CardAction>
          <Button onClick={() => setIsCreating(true)} data-testid="api-key-create">
            {t('keys.create')}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {keys === null && failures === 0 && (
          <p className="text-muted-foreground" data-testid="api-keys-loading">
            {t('common:loading')}
          </p>
        )}
        {failures > 0 && (
          <div className="flex items-center gap-3">
            <p role="alert" className="text-destructive">
              {t('keys.failed')}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void load()}
              data-testid="api-keys-retry"
            >
              {t('keys.tryAgain')}
            </Button>
          </div>
        )}
        {keys?.length === 0 && (
          <p className="text-muted-foreground" data-testid="api-keys-empty">
            {t('keys.empty')}
          </p>
        )}
        {keys !== null && keys.length > 0 && (
          <ul className="space-y-2">
            {keys.map((key) => (
              <KeyRow
                key={key.id}
                apiKey={key}
                onExtend={() => setExtending(key)}
                onDelete={() => setDeleting(key)}
              />
            ))}
          </ul>
        )}
      </CardContent>
      {extending && <ExtendKeyDialog apiKey={extending} onClose={() => setExtending(null)} />}
      {deleting && <DeleteKeySheet apiKey={deleting} onClose={() => setDeleting(null)} />}
    </Card>
  );
}
