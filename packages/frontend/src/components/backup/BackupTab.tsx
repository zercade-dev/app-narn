import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { Download } from 'lucide-react';
import { cn, getErrorMessage } from '@/lib/utils';
import { apiRequest } from '../../hooks/use-api.js';
import { useUiMode } from '../../hooks/use-ui-mode.js';
import { RESTORE_CONFIRM_ANCHOR, RESTORE_POINT_ANCHOR } from '../../lib/tour/first-run.js';
import { useCloseOnGuideBack } from '../../lib/tour/close-form.js';
import { useGuideStore } from '../../stores/guide-store.js';
import { useProjectStore } from '../../stores/project-store.js';
import { useRunStore } from '../../stores/run-store.js';
import { useStringStore } from '../../stores/string-store.js';
import { NoProjectEmptyState } from '../common/NoProjectEmptyState.js';
import { useProjectScopedFetch } from '../orphans/use-project-scoped-fetch.js';
import { Button, buttonVariants } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { ConfirmSheet } from '../ui/confirm-sheet';
import { BackupDetails, type BackupManifest } from './BackupDetails.js';
import { RestoreFromFile } from './RestoreFromFile.js';
import { waitForVault } from './wait-for-vault.js';
import { formatToTheSecond } from '../../lib/project-display.js';

interface CreateBackupResponse {
  id: string;
  filename: string;
  downloadUrl: string;
  createdAt: string;
}

/** Mirrors the server's backup trigger taxonomy (modules/backup-trigger.ts). */
const TRIGGER_ORDER = [
  'manual',
  'pre-import',
  'pre-retranslate',
  'pre-accept',
  'pre-agent',
] as const;
type BackupTrigger = (typeof TRIGGER_ORDER)[number];

const TRIGGER_LABEL_KEYS: Record<BackupTrigger, string> = {
  manual: 'triggerManual',
  'pre-import': 'triggerPreImport',
  'pre-retranslate': 'triggerPreRetranslate',
  'pre-accept': 'triggerPreAccept',
  'pre-agent': 'triggerPreAgent',
};

interface BackupEntry {
  /** Opaque store id — the addressing key for manifest/restore/delete. */
  id: string;
  /** Cosmetic, server-generated name for the download link + testids only. */
  filename: string;
  downloadUrl: string;
  createdAt: string;
  /** Absent on responses from older servers — treated as manual. */
  trigger?: BackupTrigger;
}

interface ListBackupsResponse {
  files: BackupEntry[];
}

interface RestoreResponse {
  projectId: string;
  filesRestored: number;
}

/** The page while no project is open. A backup from a file brings its own one along. */
export function BackupWithoutProject() {
  const { t } = useTranslation(['backup', 'strings']);
  return (
    <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col gap-4">
      <h2 className="text-xl font-semibold">{t('title')}</h2>
      <RestoreFromFile />
      <NoProjectEmptyState message={t('strings:tabPlaceholder.backup')} />
    </div>
  );
}

interface BackupTabProps {
  readonly projectId: string;
}

export function BackupTab({ projectId }: Readonly<BackupTabProps>) {
  const { t } = useTranslation('backup');
  const [creating, setCreating] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [serverRestoreEntry, setServerRestoreEntry] = useState<BackupEntry | null>(null);
  const [serverRestoreManifest, setServerRestoreManifest] = useState<BackupManifest | null>(null);
  const [loadingManifest, setLoadingManifest] = useState(false);
  const [deleteEntry, setDeleteEntry] = useState<BackupEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Simple shows a short view: make a backup, and restore or download one.
  const simple = useUiMode() === 'simple';
  // The restore point of the guide's retranslate test, which the guide points at.
  const guideBackupId = useGuideStore((s) =>
    s.quickTest?.projectId === projectId &&
    s.quickTest.retranslate === true &&
    s.quickTest.decision === 'pending'
      ? (s.quickTest.backupId ?? null)
      : null,
  );

  // Backups list fetch is project-scoped: a project change re-fetches and the
  // explicit reloads after create/delete pass nothing (never stale). List fetch
  // errors are swallowed — the backups directory may not exist yet.
  const fetchBackups = useCallback(
    (id: string) => apiRequest<ListBackupsResponse>(`/projects/${id}/backups`).then((r) => r.files),
    [],
  );
  const {
    data: backups,
    loading: loadingList,
    setLoading: setLoadingList,
    reload: loadBackups,
  } = useProjectScopedFetch<BackupEntry[]>(projectId, fetchBackups, []);

  const handleCreateBackup = async () => {
    setCreating(true);
    try {
      await apiRequest<CreateBackupResponse>(`/projects/${projectId}/backups`, {
        method: 'POST',
        ...waitForVault,
      });
      toast.success(t('toastBackupCreated'));
      setLoadingList(true);
      await loadBackups();
    } catch (err) {
      toast.error(t('toastBackupFailed', { message: getErrorMessage(err) }));
    } finally {
      setCreating(false);
    }
  };

  const handleOpenServerRestore = async (entry: BackupEntry) => {
    setServerRestoreManifest(null);
    setServerRestoreEntry(entry);
    setLoadingManifest(true);
    try {
      const manifest = await apiRequest<BackupManifest>(
        `/projects/${projectId}/backups/${entry.id}/manifest`,
      );
      setServerRestoreManifest(manifest);
    } catch {
      // Preview is best-effort — open confirmation without details
    } finally {
      setLoadingManifest(false);
    }
  };

  // The guide's Back from "Confirm to restore" closes the confirmation.
  useCloseOnGuideBack(serverRestoreEntry !== null, RESTORE_CONFIRM_ANCHOR, () => {
    setServerRestoreEntry(null);
    setServerRestoreManifest(null);
  });

  const handleConfirmServerRestore = async () => {
    if (!serverRestoreEntry) {
      setServerRestoreEntry(null);
      return;
    }
    setRestoring(true);
    try {
      await apiRequest<RestoreResponse>(
        `/projects/${projectId}/backups/${serverRestoreEntry.id}/restore`,
        { method: 'POST', ...waitForVault },
      );
      if (serverRestoreEntry.id === guideBackupId) {
        useGuideStore.getState().decideQuickTest('restored');
        toast.success(t('toastGuideRestored'));
      } else {
        toast.success(t('toastRestoreSuccess'));
      }
      // Same client-state refresh as after a restore from a file (see
      // RestoreFromFile), but always scoped to the current `projectId`.
      void useProjectStore.getState().fetchProjects();
      void useStringStore.getState().fetchEntries(projectId);
      void useRunStore.getState().fetchRuns(projectId);
    } catch (err) {
      toast.error(t('toastRestoreFailed', { message: getErrorMessage(err) }));
    } finally {
      setRestoring(false);
      setServerRestoreEntry(null);
      setServerRestoreManifest(null);
    }
  };

  // Group snapshots by trigger: manual backups first, then the automatic
  // safety snapshots.
  const groupedBackups = TRIGGER_ORDER.map((trigger) => ({
    trigger,
    items: backups.filter((b) => (b.trigger ?? 'manual') === trigger),
  })).filter((group) => group.items.length > 0);

  // "Restore to just before the import of <date>" affordance for auto snapshots.
  const itemLabel = (b: BackupEntry): string => {
    const date = formatToTheSecond(b.createdAt);
    if (b.trigger === 'pre-import') return t('itemPreImport', { date });
    if (b.trigger === 'pre-retranslate') return t('itemPreRetranslate', { date });
    if (b.trigger === 'pre-agent') return t('itemPreAgent', { date });
    return date;
  };

  const handleConfirmDelete = async () => {
    if (!deleteEntry) {
      setDeleteEntry(null);
      return;
    }
    setDeleting(true);
    try {
      await apiRequest(`/projects/${projectId}/backups/${deleteEntry.id}`, {
        method: 'DELETE',
        ...waitForVault,
      });
      toast.success(t('toastDeleteSuccess'));
      setLoadingList(true);
      await loadBackups();
    } catch (err) {
      toast.error(t('toastDeleteFailed', { message: getErrorMessage(err) }));
    } finally {
      setDeleting(false);
      setDeleteEntry(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <h2 className="text-xl font-semibold">{t('title')}</h2>

      <div className={cn('grid gap-4', !simple && 'lg:grid-cols-2')}>
        <Card>
          <CardHeader>
            <CardTitle>{t('createSection')}</CardTitle>
            <CardDescription>{t('createDescription')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              onClick={handleCreateBackup}
              disabled={creating}
              data-testid="backup-create-btn"
            >
              {creating ? t('creating') : t('createButton')}
            </Button>
          </CardContent>
        </Card>

        {!simple && <RestoreFromFile projectId={projectId} />}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('backupsListSection')}</CardTitle>
          <CardDescription>{t('backupsListDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {loadingList && (
            <p className="text-sm text-muted-foreground">{t('backupsListLoading')}</p>
          )}
          {!loadingList && backups.length === 0 && (
            <p className="text-sm text-muted-foreground" data-testid="backup-no-backups">
              {t('backupsListEmpty')}
            </p>
          )}
          {!loadingList && backups.length > 0 && (
            <div className="space-y-4" data-testid="backup-list" data-tour="backup-list">
              {groupedBackups.map(({ trigger, items }) => (
                <div key={trigger} data-testid={`backup-group-${trigger}`}>
                  <h4 className="mb-2 text-sm font-medium">{t(TRIGGER_LABEL_KEYS[trigger])}</h4>
                  <ul className="space-y-2">
                    {items.map((b) => (
                      <li
                        key={b.id}
                        className="flex items-center justify-between gap-4 rounded-md border px-3 py-2 text-sm"
                        data-testid="backup-list-item"
                      >
                        <span className="truncate text-muted-foreground">{itemLabel(b)}</span>
                        <div className="flex shrink-0 items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleOpenServerRestore(b)}
                            disabled={restoring}
                            data-testid="backup-server-restore-btn"
                            data-tour={
                              b.id === guideBackupId
                                ? RESTORE_POINT_ANCHOR
                                : `backup-restore-${b.id}`
                            }
                          >
                            {t('restoreButton')}
                          </Button>
                          <a
                            href={b.downloadUrl}
                            download={b.filename}
                            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
                            data-testid="backup-download-link"
                            aria-label={t('downloadAria', { filename: b.filename })}
                            title={t('downloadAria', { filename: b.filename })}
                          >
                            <Download className="size-3.5" />
                            {t('download')}
                          </a>
                          {!simple && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              onClick={() => setDeleteEntry(b)}
                              disabled={deleting}
                              data-testid="backup-delete-btn"
                            >
                              {t('deleteButton')}
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmSheet
        open={serverRestoreEntry !== null}
        onOpenChange={(open) => {
          if (!open) {
            setServerRestoreEntry(null);
            setServerRestoreManifest(null);
          }
        }}
        title={t('confirmTitle')}
        description={t('confirmBody')}
        confirmLabel={t('confirmConfirm')}
        confirmDisabled={restoring}
        cancelDisabled={restoring}
        onConfirm={handleConfirmServerRestore}
        cancelLabel={t('confirmCancel')}
        cancelTestId="backup-server-restore-cancel"
        confirmTestId="backup-server-restore-confirm"
        confirmTourId={
          serverRestoreEntry !== null && serverRestoreEntry.id === guideBackupId
            ? RESTORE_CONFIRM_ANCHOR
            : undefined
        }
      >
        {loadingManifest && (
          <p className="px-4 py-2 text-sm text-muted-foreground">{t('previewLoading')}</p>
        )}
        {!loadingManifest && serverRestoreManifest && (
          <BackupDetails manifest={serverRestoreManifest} />
        )}
      </ConfirmSheet>

      <ConfirmSheet
        open={deleteEntry !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteEntry(null);
        }}
        title={t('deleteConfirmTitle')}
        description={t('deleteConfirmBody')}
        confirmLabel={deleting ? t('deleting') : t('deleteConfirm')}
        confirmDisabled={deleting}
        cancelDisabled={deleting}
        onConfirm={handleConfirmDelete}
        cancelLabel={t('confirmCancel')}
        cancelTestId="backup-delete-cancel"
        confirmTestId="backup-delete-confirm"
      />
    </div>
  );
}
