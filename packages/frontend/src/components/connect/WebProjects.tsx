import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { WebConnectionInfo, WebCopyState } from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmSheet } from '@/components/ui/confirm-sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDateAndTime } from '../../lib/project-display.js';
import {
  connectToWeb,
  disconnectFromWeb,
  fetchWebProject,
  syncCopy,
} from '../../lib/web-connection.js';
import { useProjectStore } from '../../stores/project-store.js';
import { useViewStore } from '../../stores/view-store.js';
import { useWebConnection, useWebState } from '../../stores/web-connection-store.js';
import { copyStatus } from './copy-status.js';
import { StopSyncSheet } from './StopSyncSheet.js';
import { useWebRequest } from './use-web-request.js';

const LOOK_EVERY_MS = 15_000;

function Problem({ children }: { readonly children: string | null | undefined }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-destructive" data-testid="web-problem">
      {children}
    </p>
  );
}

/** Takes the link that the web version shows with a new key. */
function LinkForm({ onDone }: { readonly onDone?: () => void }) {
  const { t } = useTranslation('connect');
  const id = useId();
  const show = useWebConnection((s) => s.show);
  const [link, setLink] = useState('');
  const { send, isBusy, problem } = useWebRequest();

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (await send(async () => show(await connectToWeb(link)))) onDone?.();
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-3">
      <p>{t('web.how')}</p>
      <div className="space-y-1.5">
        <Label htmlFor={id}>{t('web.link')}</Label>
        <div className="flex gap-2">
          <Input
            id={id}
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder="https://…/#narn_api_…"
            autoComplete="off"
            spellCheck={false}
            data-testid="web-link"
          />
          <Button type="submit" disabled={isBusy || !link.trim()} data-testid="web-connect">
            {isBusy ? t('web.connecting') : t('web.connect')}
          </Button>
        </div>
      </div>
      <Problem>{problem}</Problem>
      <p className="text-xs text-muted-foreground">{t('web.keyNote')}</p>
    </form>
  );
}

/** Which web version this NARN is connected to, and until when. */
function Connection({ connection }: { readonly connection: WebConnectionInfo }) {
  const { t } = useTranslation('connect');
  const load = useWebConnection((s) => s.load);
  const { send, isBusy, problem } = useWebRequest();
  const [isLeaving, setIsLeaving] = useState(false);
  const [isChanging, setIsChanging] = useState(false);
  const { address, key } = connection;

  const disconnect = async (): Promise<void> => {
    if (await send(disconnectFromWeb)) await load();
  };

  return (
    <div className="space-y-3">
      <p data-testid="web-connected">
        {t('web.connected', {
          address: new URL(address).host,
          name: key.name,
          date: formatDateAndTime(key.expiresAt),
        })}
      </p>
      {connection.problem && <Problem>{t(`problem.${connection.problem}`)}</Problem>}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          aria-expanded={isChanging}
          onClick={() => setIsChanging(!isChanging)}
          data-testid="web-other-key"
        >
          {t('web.otherKey')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setIsLeaving(true)}
          data-testid="web-disconnect"
        >
          {t('web.disconnect')}
        </Button>
      </div>
      {isChanging && <LinkForm onDone={() => setIsChanging(false)} />}
      <ConfirmSheet
        open={isLeaving}
        onOpenChange={setIsLeaving}
        title={t('web.disconnectTitle')}
        description={t('web.disconnectBody')}
        confirmLabel={t('web.disconnect')}
        confirmDisabled={isBusy}
        confirmTestId="web-disconnect-confirm"
        cancelLabel={t('common:cancel')}
        onConfirm={() => void disconnect()}
      >
        {problem && <div className="px-4">{<Problem>{problem}</Problem>}</div>}
      </ConfirmSheet>
    </div>
  );
}

function CopyRow({ copy, onStop }: { readonly copy: WebCopyState; readonly onStop: () => void }) {
  const { t } = useTranslation('connect');
  const { projectId, conflicts, syncedAt } = copy;
  const name = useProjectStore((s) => s.projects.find(({ id }) => id === projectId)?.name);
  const open = useProjectStore((s) => s.activateProject);
  const setActiveTab = useViewStore((s) => s.setActiveTab);
  const { load, show } = useWebConnection();
  const { send, isBusy, problem } = useWebRequest();

  // NARN keeps trying by itself, so what went wrong is over once it has synced again.
  const [failedAfter, setFailedAfter] = useState(syncedAt);
  const failure = !copy.problem && failedAfter === syncedAt ? problem : null;

  const sync = async (): Promise<void> => {
    setFailedAfter(syncedAt);
    if (!(await send(async () => show(await syncCopy(projectId))))) await load();
  };

  return (
    <li
      className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2"
      data-testid={`web-copy-${projectId}`}
    >
      <div className="min-w-0 flex-1 basis-48 text-xs break-words">
        <p className="text-sm font-medium">{name}</p>
        <p className="text-muted-foreground">{failure ?? copyStatus(copy, t)}</p>
        {conflicts > 0 && (
          <p className="font-medium">{t('conflicts.open', { count: conflicts })}</p>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setActiveTab('strings');
          void open(projectId);
        }}
        data-testid={`web-copy-open-${projectId}`}
      >
        {t('webCopy.open')}
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={isBusy}
        onClick={() => void sync()}
        data-testid={`web-copy-sync-${projectId}`}
      >
        {isBusy ? t('webCopy.syncing') : t('webCopy.sync')}
      </Button>
      <Button variant="ghost" size="sm" onClick={onStop} data-testid={`web-copy-stop-${projectId}`}>
        {t('webCopy.stop')}
      </Button>
    </li>
  );
}

function ProjectRow({ project }: { readonly project: { id: string; name: string } }) {
  const { t } = useTranslation('connect');
  const load = useWebConnection((s) => s.load);
  const loadProjects = useProjectStore((s) => s.fetchProjects);
  const { send, isBusy, problem } = useWebRequest();

  const fetchIt = async (): Promise<void> => {
    await send(async () => {
      await fetchWebProject(project.id);
      await loadProjects();
    });
    await load();
  };

  return (
    <li className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
      <div className="min-w-0 flex-1 basis-48 break-words">
        <p className="font-medium">{project.name}</p>
        <Problem>{problem}</Problem>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={isBusy}
        onClick={() => void fetchIt()}
        data-testid={`web-fetch-${project.id}`}
      >
        {isBusy ? t('web.fetching') : t('web.fetch')}
      </Button>
    </li>
  );
}

/** The projects of the web version in a NARN on somebody's computer. */
export function WebProjects() {
  const { t } = useTranslation('connect');
  const state = useWebState({ ask: true, everyMs: LOOK_EVERY_MS });
  const hasFailed = useWebConnection((s) => s.hasFailed);
  const projects = useProjectStore((s) => s.projects);
  const refreshProjects = useProjectStore((s) => s.refreshProjects);
  const [clicked, setClicked] = useState<WebCopyState | null>(null);
  const { connection, copies = [] } = state ?? {};
  // A copy that is gone stays here until the person has seen what went wrong at the end.
  const stopping = copies.find((copy) => copy.projectId === clicked?.projectId) ?? clicked;

  // An agent can fetch a project while this page is open.
  const unknown = copies
    .filter(({ projectId }) => projects.every(({ id }) => id !== projectId))
    .map(({ projectId }) => projectId)
    .join(' ');
  useEffect(() => {
    if (unknown) void refreshProjects(true);
  }, [unknown, refreshProjects]);

  return (
    <Card data-testid="web-projects">
      <CardHeader>
        <CardTitle>{t('web.title')}</CardTitle>
        <CardDescription>{t('web.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!state && !hasFailed && <p className="text-muted-foreground">{t('common:loading')}</p>}
        {hasFailed && <Problem>{t('web.failed')}</Problem>}
        {connection === null && <LinkForm />}
        {connection && <Connection connection={connection} />}
        {copies.length > 0 && (
          <section className="space-y-2">
            <h3 className="font-medium">{t('web.copies')}</h3>
            <ul className="space-y-2">
              {copies.map((copy) => (
                <CopyRow key={copy.projectId} copy={copy} onStop={() => setClicked(copy)} />
              ))}
            </ul>
          </section>
        )}
        {connection && connection.withoutCopy.length > 0 && (
          <section className="space-y-2">
            <h3 className="font-medium">{t('web.others')}</h3>
            <p className="text-xs text-muted-foreground">{t('web.othersHint')}</p>
            <ul className="space-y-2">
              {connection.withoutCopy.map((project) => (
                <ProjectRow key={project.id} project={project} />
              ))}
            </ul>
          </section>
        )}
        {connection && copies.length + connection.withoutCopy.length === 0 && (
          <p className="text-muted-foreground" data-testid="web-no-projects">
            {t('web.noProjects')}
          </p>
        )}
      </CardContent>
      {stopping && (
        <StopSyncSheet
          copy={stopping}
          name={projects.find(({ id }) => id === stopping.projectId)?.name ?? ''}
          onClose={() => setClicked(null)}
        />
      )}
    </Card>
  );
}
