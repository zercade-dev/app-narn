import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { getErrorMessage } from '@/lib/utils';
import { apiRequest } from '../../hooks/use-api.js';
import {
  listAccessKeys,
  listInvites,
  type AccessKey,
  type InviteRecord,
  type NewAccessKey,
} from '../../lib/collab-api.js';
import { useAccessKeyLinkStore } from '../../stores/access-key-link-store.js';
import { useNotificationStore } from '../../stores/notification-store.js';
import { useProjectStore } from '../../stores/project-store.js';
import { useProjectScopedFetch } from '../orphans/use-project-scoped-fetch.js';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { AccessKeysSection } from './AccessKeysSection.js';
import { ChangeEndDialog } from './ChangeEndDialog.js';
import { CreateAccessKeyDialog } from './CreateAccessKeyDialog.js';
import { EndAccessSheet } from './EndAccessSheet.js';
import { InviteByCode } from './InviteByCode.js';
import { InvitesSection } from './InvitesSection.js';
import { ManualEditAuditCard } from './ManualEditAuditCard.js';
import { MembersSection, type ProjectMember } from './MembersSection.js';
import { NewLinkSheet } from './NewLinkSheet.js';

interface SharingTabProps {
  readonly projectId: string;
  readonly activeLanguages: string[];
  readonly sourceLanguage: string;
}

/**
 * Owner-only Sharing tab: who has access to this project and how to give access
 * to more people, with an invite code or an access key. Reachability is gated
 * upstream by `lib/tab-gating.ts` (owner + cloud-managed only) and `AppShell`
 * double-guards the render slot with `accessFor(...).role === 'owner'`.
 */
export function SharingTab(props: SharingTabProps) {
  // A fresh start for every project, so that no open dialog and no late answer of the
  // one before ends up in the next. Only the link of a new access key is kept.
  return <ProjectSharing key={props.projectId} {...props} />;
}

/** Everybody with access. People with an access key are in both lists. */
interface People {
  members: ProjectMember[];
  accessKeys: AccessKey[];
}

async function loadPeople(projectId: string): Promise<People> {
  const [members, accessKeys] = await Promise.all([
    apiRequest<ProjectMember[]>(`/projects/${projectId}/members`),
    listAccessKeys(projectId),
  ]);
  return { members, accessKeys };
}

/** The one dialog that can be open. */
type OpenDialog =
  | { is: 'create'; previous?: AccessKey }
  | { is: 'newLink' | 'changeEnd' | 'end'; accessKey: AccessKey };

function ProjectSharing({ projectId, activeLanguages, sourceLanguage }: SharingTabProps) {
  const { t } = useTranslation('collab');
  const setManualEditAuditEnabled = useProjectStore((s) => s.setManualEditAuditEnabled);
  const fetchProjects = useProjectStore((s) => s.fetchProjects);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const showLink = useAccessKeyLinkStore((s) => s.show);

  const [loadFailed, setLoadFailed] = useState(false);
  const noteLoaded = useCallback(() => setLoadFailed(false), []);
  const noteFailure = useCallback(() => setLoadFailed(true), []);
  const { data: people, reload } = useProjectScopedFetch<People | null>(
    projectId,
    loadPeople,
    null,
    { onLoad: noteLoaded, onError: noteFailure },
  );
  // The other person may open their link while the owner is still here.
  useEffect(() => {
    const look = () => void reload();
    window.addEventListener('focus', look);
    const stopWaitingForNews = useNotificationStore.subscribe((now, before) => {
      if (now.notifications !== before.notifications) look();
    });
    return () => {
      window.removeEventListener('focus', look);
      stopWaitingForNews();
    };
  }, [reload]);

  const reportInvites = useCallback(
    (err: unknown) => {
      toast.error(t('invites.invitesLoadFailed', { message: getErrorMessage(err) }));
    },
    [t],
  );
  const {
    data: invites,
    setData: setInvites,
    loading: isLoadingInvites,
    reload: reloadInvites,
  } = useProjectScopedFetch<InviteRecord[] | null>(projectId, listInvites, null, {
    onError: reportInvites,
  });

  // The server lets nobody but the owner edit the source language.
  const languages = activeLanguages.filter((language) => language !== sourceLanguage);

  const loadPeopleAgain = () => {
    setLoadFailed(false);
    void reload();
  };

  const handleRevoked = (id: string) => {
    const revokedAt = new Date().toISOString();
    setInvites(
      (all) => all && all.map((invite) => (invite.id === id ? { ...invite, revokedAt } : invite)),
    );
  };

  const handleCreated = async (created: NewAccessKey, recordEdits: boolean) => {
    setDialog(null);
    showLink(created);
    if (recordEdits) {
      try {
        await setManualEditAuditEnabled(projectId, true);
      } catch {
        toast.error(t('accessKeys.create.recordFailed'));
      }
    }
    // With its first key a project counts as shared, also outside of this tab.
    await fetchProjects();
  };

  const dialogProps = { projectId, reload, onClose: () => setDialog(null) };

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold">{t('sharing.pageTitle')}</h2>
      <Card>
        <CardHeader>
          <CardTitle>{t('share.title')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <WayToShare title={t('share.account')} hint={t('share.accountHint')}>
            <InviteByCode projectId={projectId} reload={reloadInvites} />
          </WayToShare>
          <WayToShare title={t('share.noAccount')} hint={t('share.noAccountHint')}>
            <Button onClick={() => setDialog({ is: 'create' })} data-testid="create-access-key-btn">
              {t('accessKeys.create.action')}
            </Button>
          </WayToShare>
        </CardContent>
      </Card>

      {people === null && !loadFailed && (
        <p className="text-sm text-muted-foreground">{t('sharing.membersLoading')}</p>
      )}
      {loadFailed && (
        <div className="flex items-center gap-3 text-sm">
          <p role="alert" className="text-destructive">
            {t('sharing.loadFailed')}
          </p>
          <Button variant="outline" size="sm" onClick={loadPeopleAgain} data-testid="people-retry">
            {t('shared:tryAgain')}
          </Button>
        </div>
      )}
      {people && (
        <>
          {people.accessKeys.length > 0 && (
            <AccessKeysSection
              accessKeys={people.accessKeys}
              onNewLink={(accessKey) => setDialog({ is: 'newLink', accessKey })}
              onChangeEnd={(accessKey) => setDialog({ is: 'changeEnd', accessKey })}
              onEnd={(accessKey) => setDialog({ is: 'end', accessKey })}
              onNewKey={(previous) => setDialog({ is: 'create', previous })}
            />
          )}
          <MembersSection
            projectId={projectId}
            members={people.members}
            accessKeys={people.accessKeys}
            languages={languages}
            reload={reload}
            onEndAccess={(accessKey) => setDialog({ is: 'end', accessKey })}
          />
        </>
      )}
      {!isLoadingInvites && invites?.length !== 0 && (
        <InvitesSection projectId={projectId} invites={invites} onRevoked={handleRevoked} />
      )}
      <ManualEditAuditCard projectId={projectId} />

      {dialog?.is === 'create' && (
        <CreateAccessKeyDialog
          {...dialogProps}
          languages={languages}
          previous={dialog.previous}
          isFirst={people?.accessKeys.length === 0}
          onCreated={(created, recordEdits) => void handleCreated(created, recordEdits)}
        />
      )}
      {dialog?.is === 'newLink' && (
        <NewLinkSheet
          {...dialogProps}
          accessKey={dialog.accessKey}
          onCreated={(created) => {
            setDialog(null);
            showLink(created);
          }}
        />
      )}
      {dialog?.is === 'changeEnd' && (
        <ChangeEndDialog {...dialogProps} accessKey={dialog.accessKey} />
      )}
      {dialog?.is === 'end' && <EndAccessSheet {...dialogProps} accessKey={dialog.accessKey} />}
    </div>
  );
}

interface WayToShareProps {
  readonly title: string;
  readonly hint: string;
  readonly children: ReactNode;
}

/** One answer to the question whether the other person has an account. */
function WayToShare({ title, hint, children }: WayToShareProps) {
  return (
    <section className="flex flex-col items-start justify-between gap-3 rounded-lg border p-4">
      <div className="space-y-1">
        <h3 className="font-medium">{title}</h3>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
  );
}
