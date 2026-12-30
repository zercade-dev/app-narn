import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { extractNarnKey, parseNarnKey, type NarnKey } from '@zercade-dev/narn-shared';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useIsMobile } from '../../hooks/use-mobile-viewport.js';
import { redirectTo } from '../../lib/auth-redirect.js';
import {
  hasTheKey,
  inspectLink,
  problemOf,
  ShareError,
  type NewLink as About,
} from '../../lib/share-api.js';
import { canSaveKeys, getSavedKey } from '../../lib/share-storage.js';
import { sharedProjectPath, takeLinkFromAddress } from '../../lib/shared-project.js';
import { useUiSettings } from '../../stores/ui-settings-store.js';
import { CopyLink } from './CopyLink.js';
import { NewLink } from './NewLink.js';
import { SavedProjects } from './SavedProjects.js';
import { PageTitle, SharedFrame, SharedMessage, type MessageId } from './SharedFrame.js';

type View =
  | { is: 'home' }
  | { is: 'checking'; text: string }
  | { is: 'new'; text: string; link: NarnKey; about: About }
  | { is: 'message'; message: MessageId; link?: NarnKey; projectId?: string }
  | { is: 'failed'; text: string; problem: ReturnType<typeof problemOf> };

/** `opened`: nothing to show here, because the project can be opened. */
type Found = View | { is: 'opened'; keyId: string };

/** Invite codes have no form of their own, but this length is theirs. */
const INVITE_CODE = /^[A-Za-z0-9_-]{12}$/;

const showMessage = (message: MessageId, more: { link?: NarnKey; projectId?: string } = {}) =>
  ({ is: 'message', message, ...more }) as const;

function openProject(keyId: string): void {
  const { language } = useUiSettings.getState();
  redirectTo(`${sharedProjectPath(keyId, '/translate/strings')}?lang=${language}`);
}

/** What to show for a link, a key or whatever else somebody pasted. */
async function lookAt(text: string): Promise<Found> {
  const key = extractNarnKey(text);
  const parsed = key === undefined ? undefined : parseNarnKey(key);
  if (!parsed?.ok || parsed.key.kind !== 'access') {
    return showMessage(INVITE_CODE.test(text.trim()) ? 'invite-code' : 'invalid');
  }
  const link = parsed.key;
  try {
    const found = await inspectLink(key!);
    if (found.state === 'new') {
      if (found.member) return showMessage('member', { projectId: found.project.id });
      if (!(await canSaveKeys())) return showMessage('no-storage', { link });
      return { is: 'new', text, link, about: found };
    }
    if (found.state !== 'used') return showMessage(found.state);
    const saved = await getSavedKey(link.id).catch(() => undefined);
    if (await hasTheKey(link.id)) return { is: 'opened', keyId: link.id };
    // A key that is still there opened the project once, before there was a new link.
    return showMessage(found.here && !saved ? 'no-key' : 'used');
  } catch (err) {
    const code = err instanceof ShareError ? err.code : undefined;
    if (code === 'invalid-key') return showMessage('invalid');
    if (code === 'not-here') return showMessage('not-here');
    return { is: 'failed', text, problem: problemOf(err) };
  }
}

/** `/shared`: opens links and lists the shared projects of this browser. */
export default function SharedEntry({ firstLink }: { readonly firstLink: string | null }) {
  const { t } = useTranslation('shared');
  const id = useId();
  const isPhone = useIsMobile();
  const [view, setView] = useState<View>(
    firstLink === null ? { is: 'home' } : { is: 'checking', text: firstLink },
  );
  const [text, setText] = useState('');

  useEffect(() => {
    if (view.is !== 'checking') return;
    let isLate = false;
    void lookAt(view.text).then((found) => {
      // The person has gone on to something else, maybe to the same link once more.
      if (isLate) return;
      if (found.is === 'opened') openProject(found.keyId);
      else setView(found);
    });
    return () => {
      isLate = true;
    };
  }, [view]);

  useEffect(() => {
    // Another link, opened while this page is there, changes only the part after `#`.
    const onLink = (): void => {
      const link = takeLinkFromAddress();
      if (link !== null) setView({ is: 'checking', text: link });
    };
    globalThis.addEventListener('hashchange', onLink);
    return () => globalThis.removeEventListener('hashchange', onLink);
  }, []);

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (!text.trim()) return;
    setView({ is: 'checking', text });
    // Only the first key in it counts, so the next link must not be pasted behind it.
    setText('');
  };

  return (
    <SharedFrame>
      {view.is === 'home' && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                <PageTitle>{t('title')}</PageTitle>
              </CardTitle>
              <CardDescription>{t('description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-1.5">
                <Label htmlFor={id}>{t('linkLabel')}</Label>
                <div className="flex gap-2">
                  <Input
                    id={id}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    data-testid="shared-link-input"
                  />
                  <Button type="submit" disabled={!text.trim()} data-testid="shared-link-submit">
                    {t('continue')}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
          <SavedProjects onOpen={openProject} />
          <a href="/login" className="inline-block text-muted-foreground underline">
            {t('signIn')}
          </a>
        </>
      )}
      {view.is === 'checking' && (
        <p role="status" className="py-8 text-center text-muted-foreground">
          {t('checking')}
        </p>
      )}
      {view.is === 'new' && (
        <>
          {isPhone && (
            <SharedMessage id="phone">
              <CopyLink accessKey={view.link} />
            </SharedMessage>
          )}
          {/* Stays there, because the window may only be narrow for a moment. */}
          <div hidden={isPhone}>
            <NewLink
              link={view.link}
              about={view.about}
              onOpened={openProject}
              onOver={(code) =>
                setView(
                  code === 'not-saved'
                    ? showMessage('no-storage', { link: view.link })
                    : { is: 'checking', text: view.text },
                )
              }
            />
          </div>
        </>
      )}
      {view.is === 'message' && (
        <SharedMessage id={view.message}>
          {view.message === 'no-storage' && view.link && <CopyLink accessKey={view.link} />}
          {view.message === 'member' && (
            <a
              href={`/translate/strings?project=${view.projectId}`}
              className={buttonVariants()}
              data-testid="shared-open-with-account"
            >
              {t('openWithAccount')}
            </a>
          )}
          {view.message === 'invite-code' && (
            <a href="/join" className={buttonVariants()}>
              {t('signIn')}
            </a>
          )}
        </SharedMessage>
      )}
      {view.is === 'failed' && (
        <Card>
          <CardContent className="space-y-3">
            <p role="alert">{t(view.problem)}</p>
            <Button autoFocus onClick={() => setView({ is: 'checking', text: view.text })}>
              {t('tryAgain')}
            </Button>
          </CardContent>
        </Card>
      )}
      {view.is !== 'home' && (
        <Button
          variant="link"
          className="px-0"
          onClick={() => setView({ is: 'home' })}
          data-testid="shared-home"
        >
          {t('allProjects')}
        </Button>
      )}
    </SharedFrame>
  );
}
