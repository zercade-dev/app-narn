import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { cn, getErrorMessage } from '@/lib/utils';
import { revokeInvite, type InviteRecord } from '../../lib/collab-api.js';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/table';
import { formatDateAndTime } from '../../lib/project-display.js';

interface InvitesSectionProps {
  readonly projectId: string;
  /** `null` when they couldn't be loaded. */
  readonly invites: InviteRecord[] | null;
  readonly onRevoked: (id: string) => void;
}

type InviteStatus = 'pending' | 'redeemed' | 'revoked' | 'expired';

function statusFor(invite: InviteRecord): InviteStatus {
  if (invite.redeemedAt) return 'redeemed';
  if (invite.revokedAt) return 'revoked';
  if (new Date(invite.expiresAt).getTime() < Date.now()) return 'expired';
  return 'pending';
}

/** The invite codes of a project so far. The ones nobody has used yet can be revoked. */
export function InvitesSection({ projectId, invites, onRevoked }: InvitesSectionProps) {
  const { t } = useTranslation('collab');
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const handleRevoke = async (invite: InviteRecord) => {
    setRevokingId(invite.id);
    try {
      await revokeInvite(projectId, invite.id);
      onRevoked(invite.id);
      toast.success(t('invites.inviteRevoked'));
    } catch (err) {
      toast.error(t('invites.revokeFailed', { message: getErrorMessage(err) }));
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('invites.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {invites ? (
          <Table data-testid="invites-table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('invites.columnCreated')}</TableHead>
                <TableHead>{t('invites.columnExpires')}</TableHead>
                <TableHead>{t('invites.columnStatus')}</TableHead>
                <TableHead className="text-right">{t('invites.columnActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invites.map((invite) => {
                const status = statusFor(invite);
                const isPending = status === 'pending';
                return (
                  <TableRow
                    key={invite.id}
                    data-testid={`invite-row-${invite.id}`}
                    className={cn(!isPending && 'opacity-50')}
                  >
                    <TableCell>{formatDateAndTime(invite.createdAt)}</TableCell>
                    <TableCell>{formatDateAndTime(invite.expiresAt)}</TableCell>
                    <TableCell data-testid={`invite-status-${invite.id}`}>
                      {t(`invites.status.${status}`)}
                    </TableCell>
                    <TableCell className="text-right">
                      {isPending && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() => void handleRevoke(invite)}
                          disabled={revokingId === invite.id}
                          data-testid={`invite-revoke-btn-${invite.id}`}
                        >
                          {revokingId === invite.id ? t('invites.revoking') : t('invites.revoke')}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-destructive" data-testid="invites-load-error">
            {t('invites.loadErrorState')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
