import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { getErrorMessage } from '@/lib/utils';
import { apiRequest } from '../../hooks/use-api.js';
import { useProjectStore } from '../../stores/project-store.js';
import { useRunStore } from '../../stores/run-store.js';
import { useStringStore } from '../../stores/string-store.js';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { ConfirmSheet } from '../ui/confirm-sheet';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { BackupDetails, type BackupManifest } from './BackupDetails.js';
import { waitForVault } from './wait-for-vault.js';

/**
 * What an uploaded archive would land on, read from its manifest server-side
 * before anything is written. `projectName` is the CURRENT name of the project
 * the archive's `projectId` resolves to, and is null when no such project
 * exists here — the restore then creates it instead of overwriting anything.
 */
interface RestorePreview extends BackupManifest {
  projectName: string | null;
}

interface RestoreResponse {
  projectId: string;
  filesRestored: number;
}

/**
 * Restores a project from an archive on the person's computer. The archive names
 * its own project, so this also works while none is open, which is how a project
 * gets from one NARN to another. The restored one is opened then.
 */
export function RestoreFromFile({ projectId }: Readonly<{ projectId?: string }>) {
  const { t } = useTranslation('backup');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isNew = preview?.projectName === null;

  const resetPreview = () => {
    setPreview(null);
    setPreviewFailed(false);
  };

  // An uploaded archive names its own target project, which need not be the open
  // one, so the confirmation waits for the server to read the manifest and say
  // what the restore would land on.
  const handleOpenConfirm = async () => {
    if (!selectedFile) return;
    resetPreview();
    setConfirmOpen(true);
    setLoadingPreview(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      setPreview(
        await apiRequest<RestorePreview>('/backup/restore/preview', {
          method: 'POST',
          body: formData,
        }),
      );
    } catch {
      setPreviewFailed(true);
    } finally {
      setLoadingPreview(false);
    }
  };

  // A restore overwrites the restored project's config/languages/strings
  // server-side; without this, those stay stale in the client stores until
  // a manual reload. Best-effort: a failed refresh here must not turn an
  // already-successful restore into a reported failure.
  const refresh = async (restoredId: string) => {
    void useStringStore.getState().fetchEntries(restoredId);
    // The restore brings back the project's runs as they were too.
    void useRunStore.getState().fetchRuns(restoredId);
    await useProjectStore.getState().fetchProjects();
    if (!projectId) await useProjectStore.getState().activateProject(restoredId);
  };

  const handleConfirm = async () => {
    if (!selectedFile) {
      setConfirmOpen(false);
      return;
    }
    setRestoring(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      const result = await apiRequest<RestoreResponse>('/backup/restore', {
        method: 'POST',
        body: formData,
        ...waitForVault,
      });
      toast.success(t('toastRestoreSuccess'));
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      refresh(result.projectId).catch(() => {});
    } catch (err) {
      toast.error(t('toastRestoreFailed', { message: getErrorMessage(err) }));
    } finally {
      setRestoring(false);
      setConfirmOpen(false);
      resetPreview();
    }
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t('restoreSection')}</CardTitle>
          <CardDescription>{t('restoreDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="backup-restore-file">{t('restoreSelectFile')}</Label>
            <Input
              id="backup-restore-file"
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip"
              onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
              data-testid="backup-restore-input"
            />
          </div>
          <Button
            onClick={() => void handleOpenConfirm()}
            disabled={!selectedFile || restoring}
            data-testid="backup-restore-btn"
          >
            {restoring ? t('restoring') : t('restoreButton')}
          </Button>
        </CardContent>
      </Card>

      <ConfirmSheet
        open={confirmOpen}
        onOpenChange={(open) => {
          setConfirmOpen(open);
          if (!open) resetPreview();
        }}
        title={t(isNew ? 'restoreSection' : 'confirmTitle')}
        description={t(isNew ? 'previewCreates' : 'confirmBody')}
        confirmLabel={t('confirmConfirm')}
        confirmDisabled={restoring || loadingPreview}
        cancelDisabled={restoring}
        onConfirm={handleConfirm}
        cancelLabel={t('confirmCancel')}
        cancelTestId="backup-restore-cancel"
        confirmTestId="backup-restore-confirm"
      >
        {loadingPreview && (
          <p className="px-4 py-2 text-sm text-muted-foreground">{t('previewLoading')}</p>
        )}
        {!loadingPreview && previewFailed && (
          <p
            className="px-4 py-2 text-sm text-destructive"
            data-testid="backup-restore-preview-failed"
          >
            {t('previewUnavailable')}
          </p>
        )}
        {!loadingPreview && preview && (
          <BackupDetails manifest={preview}>
            {preview.projectName && (
              <p className="font-medium" data-testid="backup-restore-target">
                {t('previewOverwrites', { project: preview.projectName })}
              </p>
            )}
            {projectId && preview.projectId !== projectId && (
              <p className="text-destructive" data-testid="backup-restore-target-mismatch">
                {t('previewDifferentProject')}
              </p>
            )}
          </BackupDetails>
        )}
      </ConfirmSheet>
    </>
  );
}
