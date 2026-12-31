/**
 * The API keys in the vault of the local version, in two views: Simple shows one key per
 * provider and the one of NARN Freeway, Advanced all of them with who uses each.
 *
 * What it shows and what a save does is in `vault-editor-store.ts`. The vault file is
 * encrypted again with the password on every save, because the server never keeps it.
 *
 * In the web version the keys have a page of their own, and this only leads there.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { useAskBeforeLeaving } from '../../hooks/use-ask-before-leaving.js';
import { useUiMode } from '../../hooks/use-ui-mode.js';
import { goToVaultSetup } from '../../lib/auth-redirect.js';
import { useCloseOnGuideBack } from '../../lib/tour/close-form.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { ChangePassword } from './ChangePassword.js';
import { watchComposition } from './composition.js';
import { ProviderCards } from './ProviderCards.js';
import { ProviderKeys } from './ProviderKeys.js';
import { SaveBar } from './SaveBar.js';
import { sentence, type Sentence } from './sentence.js';
import { useSay } from './use-say.js';
import { useVaultEditorStore, wouldLose, type FocusTarget } from './vault-editor-store.js';

interface VaultEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The key whose fields are open right away. */
  focusKey?: string;
  /** Leave a saved `focusKey` as it is and go to its mark. Without it, the field for a new key. */
  showSaved?: boolean;
  /** Said at that mark: why somebody is sent there. */
  why?: Sentence;
}

/** The element that the keyboard goes to, once it is drawn. */
function findTarget(within: HTMLElement, target: FocusTarget): HTMLElement | null {
  const find = (selector: string) => within.querySelector<HTMLElement>(selector);
  const inFieldsOf = (vaultKey: string, selector: string) =>
    find(`[data-fields="${CSS.escape(vaultKey)}"] ${selector}`);
  switch (target.to) {
    case 'field': {
      const mark =
        target.field === 'mark'
          ? (inFieldsOf(target.vaultKey, '[data-field="mark"]:checked') ??
            inFieldsOf(target.vaultKey, '[data-field="mark"]'))
          : null;
      return mark ?? inFieldsOf(target.vaultKey, '[data-field="key"]');
    }
    case 'button': {
      const ofKey = `[data-slot-key="${CSS.escape(target.vaultKey)}"]`;
      return (
        find(`${ofKey}[data-does="${target.does}"]`) ??
        // The question about the mark is gone once it has one.
        find(`${ofKey}[data-does="open"]`) ??
        find(ofKey)
      );
    }
    case 'wrong':
      return find('[data-fields] [aria-invalid="true"]');
    case 'password':
      return find('[data-field="password"]');
    case 'again':
      return find('[data-does="again"]');
    case 'title':
      return null;
  }
}

function ViewSwitch() {
  const { t } = useTranslation('settings');
  const say = useSay();
  const view = useVaultEditorStore((s) => s.view);
  const setView = useVaultEditorStore((s) => s.setView);
  return (
    <div role="group" aria-label={say('view.label')} className="flex flex-wrap items-center gap-1">
      {(['simple', 'advanced'] as const).map((one) => (
        <Button
          key={one}
          type="button"
          size="sm"
          variant={view === one ? 'default' : 'outline'}
          aria-pressed={view === one}
          onClick={() => setView(one)}
          data-testid={`vault-view-${one}`}
        >
          {t(one === 'simple' ? 'uiModeSimple' : 'uiModeAdvanced')}
        </Button>
      ))}
    </div>
  );
}

/** What there is to say about all of the keys. */
function Notices() {
  const { t: tConfig } = useTranslation('config');
  const say = useSay();
  const notice = useVaultEditorStore((s) => s.notice);
  const isAsking = useVaultEditorStore((s) => s.isAsking);
  const { complete, freewayKnown } = useVaultEditorStore((s) => s.overview);
  const askAgain = useVaultEditorStore((s) => s.askAgain);
  const isIncomplete = !isAsking && !(complete && freewayKnown);
  return (
    <>
      {/* Always there, or its first text would not be read out. */}
      <div role="status">
        {notice && (
          <div
            className={cn(
              'space-y-1 rounded-md border px-3 py-2 text-sm',
              notice.isProblem ? 'border-destructive/50 text-destructive' : 'bg-muted',
            )}
            data-testid="vault-editor-notice"
          >
            {notice.sentences.map((one) => (
              <p key={one.key + JSON.stringify(one.values)}>{say(one)}</p>
            ))}
          </div>
        )}
      </div>
      {isIncomplete && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
          data-testid="vault-editor-incomplete"
        >
          <p className="min-w-0 flex-1 basis-56">
            {say(complete ? 'incomplete.freeway' : 'incomplete.instances')}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => void askAgain()}>
            {tConfig('freeway.credentialRetryButton')}
          </Button>
        </div>
      )}
    </>
  );
}

/** Asks before something that was typed goes away, or before NARN Freeway forgets its key. */
function QuestionDialog() {
  const say = useSay();
  const question = useVaultEditorStore((s) => s.question);
  const answer = useVaultEditorStore((s) => s.answer);
  const isUnsure = useVaultEditorStore((s) => s.unsure !== undefined);
  const isLetGo = question?.about === 'let-go';
  const about = isLetGo && { provider: question.provider.name };
  return (
    <Dialog
      open={question !== undefined}
      onOpenChange={(next) => {
        if (!next) answer(false);
      }}
    >
      {question && (
        <DialogContent showCloseButton={false} data-testid="vault-editor-question">
          <DialogHeader>
            <DialogTitle>
              {about ? say('freeway.removeTitle', about) : say('close.title')}
            </DialogTitle>
            <DialogDescription>
              {(isLetGo && about
                ? [sentence('changes.freewayKeyGoes', about), ...question.next]
                : [sentence(isUnsure ? 'close.unsure' : 'close.text')]
              )
                .map((one) => say(one))
                .join(' ')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-wrap">
            <Button
              variant="outline"
              onClick={() => answer(false)}
              data-testid="vault-editor-question-no"
            >
              {say('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => answer(true)}
              data-testid="vault-editor-question-yes"
            >
              {say(isLetGo ? 'key.remove' : 'discard')}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

function AboutFreeway() {
  const say = useSay();
  return (
    <details className="rounded-lg border" data-testid="vault-about-freeway">
      <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        {say('freeway.title')}
      </summary>
      <p className="px-3 pb-3 text-sm text-muted-foreground">{say('freeway.about')}</p>
    </details>
  );
}

export function VaultEditorDialog({
  open,
  onOpenChange,
  focusKey,
  showSaved = false,
  why,
}: Readonly<VaultEditorDialogProps>) {
  const { t } = useTranslation('vault');
  const say = useSay();
  const cloudManaged = useVaultStore((s) => s.cloudManaged) === true;
  const mode = useUiMode();
  const view = useVaultEditorStore((s) => s.view);
  const focus = useVaultEditorStore((s) => s.focus);
  const said = useVaultEditorStore((s) => s.said);
  const isClosingLater = useVaultEditorStore((s) => s.isClosingLater);
  const contentRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const askToClose = () => {
    if (cloudManaged) onOpenChange(false);
    else useVaultEditorStore.getState().close();
  };
  // The guide's Back from its paste step: closed as somebody would close it by hand.
  useCloseOnGuideBack(open, 'vault-editor-value', askToClose);

  const latest = useRef({ mode, onOpenChange, why });
  useEffect(() => {
    latest.current = { mode, onOpenChange, why };
  });
  const isEditing = open && !cloudManaged;
  useAskBeforeLeaving(useVaultEditorStore(wouldLose) && isEditing);
  useEffect(() => {
    if (!isEditing) return;
    const stopWatching = watchComposition();
    const onFocus = () => void useVaultEditorStore.getState().lookAgain();
    globalThis.addEventListener('focus', onFocus);
    const unsubscribe = useVaultEditorStore.subscribe((now, before) => {
      if (before.isOpen && !now.isOpen) latest.current.onOpenChange(false);
    });
    return () => {
      unsubscribe();
      stopWatching();
      globalThis.removeEventListener('focus', onFocus);
      useVaultEditorStore.getState().closeNow();
    };
  }, [isEditing]);
  useEffect(() => {
    if (!isEditing) return;
    const { mode: view, why: reason } = latest.current;
    void useVaultEditorStore.getState().open({ view, focusKey, showSaved, why: reason });
  }, [isEditing, focusKey, showSaved]);

  useLayoutEffect(() => {
    if (!focus || !contentRef.current) return;
    const element = findTarget(contentRef.current, focus) ?? titleRef.current;
    element?.focus();
    if (focus.to === 'password' && focus.select && element instanceof HTMLInputElement) {
      element.select();
    }
  }, [focus]);

  // Once the dialog is closed, nothing in it is read out any more.
  useEffect(() => {
    if (said && !useVaultEditorStore.getState().isOpen) {
      toast.success(said.sentences.map((one) => say(one)).join(' '));
      useVaultEditorStore.setState({ said: undefined });
    }
  }, [said, say]);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) askToClose();
      }}
    >
      <SheetContent
        ref={contentRef}
        side="bottom"
        className="mx-auto max-h-[85vh] max-w-2xl gap-0 overflow-auto rounded-t-xl"
        // Later the store says where the keyboard goes, and that may be right away.
        initialFocus={() => {
          const inside = contentRef.current?.contains(document.activeElement);
          return cloudManaged || (inside ? false : titleRef.current);
        }}
      >
        <SheetHeader className="shrink-0 pr-12">
          <SheetTitle
            ref={titleRef}
            tabIndex={-1}
            className="outline-none"
            data-testid="vault-editor-title"
          >
            {t('editorTitle')}
          </SheetTitle>
          <SheetDescription>{t('editorDescription')}</SheetDescription>
          {/* Always there, or its first text would not be read out. */}
          <p role="status" className="text-sm" data-testid="vault-editor-busy">
            {isClosingLater && say('close.busy')}
          </p>
        </SheetHeader>
        {cloudManaged ? (
          <div className="px-4 py-3 space-y-3" data-testid="vault-manage-on-page-panel">
            <p className="text-sm text-muted-foreground">{t('manageOnVaultPage')}</p>
            <SheetFooter className="px-0">
              <Button
                type="button"
                data-testid="vault-manage-on-page"
                onClick={() => goToVaultSetup(focusKey ? { key: focusKey } : { stay: true })}
              >
                {t('manageOnVaultPage')}
              </Button>
            </SheetFooter>
          </div>
        ) : (
          <>
            <div role="status" className="sr-only" data-testid="vault-editor-said">
              {said && <p key={said.id}>{said.sentences.map((one) => say(one)).join(' ')}</p>}
            </div>
            {/* In large letters or a low window the whole sheet scrolls instead of only this. */}
            <div className="min-h-48 flex-1 space-y-3 overflow-auto px-4 pb-4">
              <ViewSwitch />
              <Notices />
              {view === 'simple' ? <ProviderCards /> : <ProviderKeys />}
              <AboutFreeway />
              <ChangePassword />
            </div>
            <SaveBar />
            <QuestionDialog />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
