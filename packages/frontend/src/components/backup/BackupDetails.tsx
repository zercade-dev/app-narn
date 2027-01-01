import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatToTheSecond } from '../../lib/project-display.js';

export interface BackupManifest {
  projectId: string;
  createdAt: string;
  files: Array<{ path: string; size: number }>;
}

/** What is in a backup, for the question whether to restore it. */
export function BackupDetails({
  manifest,
  children,
}: Readonly<{ manifest: BackupManifest; children?: ReactNode }>) {
  const { t } = useTranslation('backup');
  return (
    <div className="px-4 py-2 text-sm space-y-1 border rounded-md mx-4 mt-2 bg-muted/40">
      {children}
      <p>
        <span className="font-medium">{t('previewProject')}</span> {manifest.projectId}
      </p>
      <p>
        <span className="font-medium">{t('previewFiles')}</span> {manifest.files.length}
      </p>
      <p>
        <span className="font-medium">{t('previewCreatedAt')}</span>{' '}
        {formatToTheSecond(manifest.createdAt)}
      </p>
    </div>
  );
}
