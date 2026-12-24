import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/lib/utils';
import { toast } from '@/lib/toast';
import { useProjectStore, accessFor } from '../../stores/project-store.js';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../ui/card';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';

/**
 * The manual-edit-audit toggle: owner-only, PATCHes
 * `/projects/:id/manual-edit-audit` via the project store's
 * `setManualEditAuditEnabled`. Disabled — with an explanatory hint — while the
 * project has never been shared (`!access.sharedEver`): there's no one but
 * the owner to make manual edits, so there is nothing to audit yet.
 */
export function ManualEditAuditCard({ projectId }: { readonly projectId: string }) {
  const { t } = useTranslation('collab');
  const access = useProjectStore((s) => accessFor(s, projectId));
  const manualEditAuditEnabled = useProjectStore(
    (s) => s.projects.find((p) => p.id === projectId)?.manualEditAuditEnabled ?? false,
  );
  const setManualEditAuditEnabled = useProjectStore((s) => s.setManualEditAuditEnabled);
  const [savingAudit, setSavingAudit] = useState(false);

  if (access.role !== 'owner') return null;

  const handleAuditToggle = async (checked: boolean) => {
    setSavingAudit(true);
    try {
      await setManualEditAuditEnabled(projectId, checked);
    } catch (err) {
      toast.error(t('sharing.auditToggleFailed', { message: getErrorMessage(err) }));
    } finally {
      setSavingAudit(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('sharing.auditToggleLabel')}</CardTitle>
        <CardDescription>{t('sharing.auditToggleHelp')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <span className="inline-flex items-center gap-2">
          <Checkbox
            id="manual-edit-audit-toggle"
            checked={manualEditAuditEnabled}
            onCheckedChange={(checked) => void handleAuditToggle(checked === true)}
            disabled={savingAudit || !access.sharedEver}
            data-testid="manual-edit-audit-toggle"
          />
          <Label
            htmlFor="manual-edit-audit-toggle"
            className="cursor-pointer select-none font-normal"
          >
            {t('sharing.auditToggleCheckboxLabel')}
          </Label>
        </span>
        {!access.sharedEver && (
          <p
            className="text-xs text-muted-foreground"
            data-testid="manual-edit-audit-unshared-hint"
          >
            {t('sharing.auditToggleUnsharedHint')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
