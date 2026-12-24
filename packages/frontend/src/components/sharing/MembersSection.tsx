import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { getErrorMessage } from '@/lib/utils';
import { apiRequest } from '../../hooks/use-api.js';
import { resolveNicknames, type AccessKey } from '../../lib/collab-api.js';
import { personLabel } from '../../lib/project-display.js';
import { useProjectStore } from '../../stores/project-store.js';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/table';
import { ConfirmSheet } from '../ui/confirm-sheet';
import { LanguageChecks } from './LanguageChecks.js';

/** Mirrors the server's `ProjectMember` (`packages/server/src/storage/types.ts`). */
export interface ProjectMember {
  projectId: string;
  userId: string;
  role: 'owner' | 'collaborator';
  writableLanguages: string[];
  joinedAt: string; // ISO 8601
}

interface MembersSectionProps {
  readonly projectId: string;
  readonly members: ProjectMember[];
  /** Some of the members are people with one of these. */
  readonly accessKeys: AccessKey[];
  /** The ones a collaborator can be allowed to edit. */
  readonly languages: string[];
  /** Loads members and access keys again, and answers whether that worked. */
  readonly reload: () => Promise<boolean>;
  readonly onEndAccess: (accessKey: AccessKey) => void;
}

/** Fallback display when a member has no resolved nickname: a short id prefix. */
function shortenUserId(id: string): string {
  return id.length <= 8 ? id : `${id.slice(0, 8)}…`;
}

export function MembersSection({
  projectId,
  members,
  accessKeys,
  languages,
  reload,
  onEndAccess,
}: MembersSectionProps) {
  const { t } = useTranslation('collab');
  const selfUserId = useProjectStore((s) => s.selfUserId);
  const [nicknames, setNicknames] = useState<Record<string, string>>({});
  // Locally-edited (unsaved) writable-language sets, keyed by member userId.
  // Absent entries fall back to the member's own `writableLanguages`.
  const [pendingLanguages, setPendingLanguages] = useState<Record<string, string[]>>({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ProjectMember | null>(null);
  const [removing, setRemoving] = useState(false);

  const keyOf = (member: ProjectMember) => accessKeys.find((key) => key.guestId === member.userId);

  // As one text, so that nicknames are only looked up again when somebody joins or leaves.
  const accounts = members
    .filter((member) => !keyOf(member))
    .map((member) => member.userId)
    .join(',');
  useEffect(() => {
    if (!accounts) return;
    // Best-effort: without an answer the members keep their shortened user id.
    resolveNicknames(accounts.split(','))
      .then((resolved) => setNicknames((known) => ({ ...known, ...resolved })))
      .catch((err: unknown) => {
        console.error('[MembersSection] resolveNicknames failed:', err);
      });
  }, [accounts]);

  const nicknameFor = (member: ProjectMember): string =>
    nicknames[member.userId] ?? shortenUserId(member.userId);

  // The stored list can still have a language that was removed from the project, and
  // the server would refuse to save that one.
  const languagesFor = (member: ProjectMember): string[] =>
    (pendingLanguages[member.userId] ?? member.writableLanguages).filter((language) =>
      languages.includes(language),
    );

  const handleSave = async (member: ProjectMember) => {
    setSavingUserId(member.userId);
    try {
      await apiRequest(`/projects/${projectId}/members/${member.userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ writableLanguages: languagesFor(member) }),
      });
      // Otherwise the member would seem to have the old languages.
      if (await reload()) {
        setPendingLanguages((prev) => {
          const next = { ...prev };
          delete next[member.userId];
          return next;
        });
      }
      toast.success(t('sharing.memberUpdated'));
    } catch (err) {
      toast.error(t('sharing.memberUpdateFailed', { message: getErrorMessage(err) }));
    } finally {
      setSavingUserId(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await apiRequest(`/projects/${projectId}/members/${removeTarget.userId}`, {
        method: 'DELETE',
      });
      await reload();
      toast.success(t('sharing.memberRemoved'));
    } catch (err) {
      toast.error(t('sharing.memberRemoveFailed', { message: getErrorMessage(err) }));
    } finally {
      setRemoving(false);
      setRemoveTarget(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('sharing.membersTitle')}</CardTitle>
        <CardDescription>{t('sharing.membersDescription')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table data-testid="members-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('sharing.columnMember')}</TableHead>
              <TableHead>{t('sharing.columnJoined')}</TableHead>
              <TableHead>{t('sharing.columnLanguages')}</TableHead>
              <TableHead className="text-right">{t('sharing.columnActions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => {
              const isSelf = member.userId === selfUserId;
              const accessKey = keyOf(member);
              return (
                <TableRow key={member.userId} data-testid={`member-row-${member.userId}`}>
                  <TableCell
                    className="whitespace-normal"
                    data-testid={`member-nickname-${member.userId}`}
                  >
                    {isSelf && t('sharing.you')}
                    {!isSelf && !accessKey && personLabel(member.userId, nicknameFor(member))}
                    {accessKey && (
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 break-words">{accessKey.name}</span>
                        <Badge variant="secondary">{t('sharing.accessKeyBadge')}</Badge>
                      </span>
                    )}
                  </TableCell>
                  <TableCell>{new Date(member.joinedAt).toLocaleDateString()}</TableCell>
                  <TableCell>
                    {isSelf ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <LanguageChecks
                        of={member.userId}
                        languages={languages}
                        chosen={languagesFor(member)}
                        onChange={(chosen) =>
                          setPendingLanguages((prev) => ({ ...prev, [member.userId]: chosen }))
                        }
                        disabled={savingUserId === member.userId}
                      />
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {!isSelf && (
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleSave(member)}
                          disabled={savingUserId !== null}
                          data-testid={`member-save-btn-${member.userId}`}
                        >
                          {savingUserId === member.userId ? t('sharing.saving') : t('sharing.save')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          onClick={() =>
                            accessKey ? onEndAccess(accessKey) : setRemoveTarget(member)
                          }
                          data-testid={`member-remove-btn-${member.userId}`}
                        >
                          {t('sharing.remove')}
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>

      <ConfirmSheet
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title={t('sharing.removeConfirmTitle')}
        description={t('sharing.removeConfirmBody', {
          name: removeTarget ? nicknameFor(removeTarget) : '',
        })}
        confirmLabel={removing ? t('sharing.removing') : t('sharing.removeConfirm')}
        confirmDisabled={removing}
        cancelDisabled={removing}
        onConfirm={() => void handleConfirmRemove()}
        cancelLabel={t('sharing.removeCancel')}
        cancelTestId="member-remove-cancel"
        confirmTestId="member-remove-confirm"
      />
    </Card>
  );
}
