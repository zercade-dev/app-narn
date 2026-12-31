/**
 * The lower edge of the vault dialog, which saves: what would be saved, the password for
 * it, and what a save before left undone.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { beforeSaving } from './freeway.js';
import { sentence, type Sentence } from './sentence.js';
import { useSay } from './use-say.js';
import { countOf, unfinished, useVaultEditorStore } from './vault-editor-store.js';

/** What saving would do, such as "1 new key, 2 changed". */
function useCountText(): string {
  const { i18n } = useTranslation('vault');
  const say = useSay();
  const state = useVaultEditorStore();
  const counts = countOf(state);
  const parts = (['added', 'changed', 'removed'] as const)
    .filter((what) => counts[what] > 0)
    .map((what) => say(sentence(`changes.${what}`, { count: counts[what] })));
  // Not every language puts a comma and a space between them. The type "unit" would leave
  // out the comma in half of them, and in Chinese even the space.
  return new Intl.ListFormat(i18n.language, { type: 'conjunction', style: 'narrow' }).format(parts);
}

const Lines = ({ sentences }: Readonly<{ sentences: Sentence[] }>) => {
  const say = useSay();
  return [...new Set(sentences.map((one) => say(one)))].map((line) => <p key={line}>{line}</p>);
};

/** What "Try again" still has to do. The keys are saved. */
function Unfinished() {
  const { t: tConfig } = useTranslation('config');
  const tasks = useVaultEditorStore((s) => s.tasks);
  const refusal = useVaultEditorStore((s) => s.refusal);
  const isBusy = useVaultEditorStore((s) => s.isBusy);
  const tryAgain = useVaultEditorStore((s) => s.tryAgain);
  if (tasks.size === 0) return null;
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-status-warn/50 bg-status-warn/10 px-3 py-2 text-sm"
      data-testid="vault-editor-unfinished"
    >
      <div className="min-w-0 flex-1 basis-56">
        <Lines sentences={[...unfinished({ tasks }), ...(refusal ? [refusal] : [])]} />
      </div>
      <Button
        type="button"
        size="sm"
        aria-disabled={isBusy || undefined}
        className="aria-disabled:opacity-50"
        onClick={() => void tryAgain()}
        data-does="again"
        data-testid="vault-editor-try-again"
      >
        {tConfig('freeway.credentialRetryButton')}
      </Button>
    </div>
  );
}

/** The part with the password. What is typed there goes away together with it. */
function PasswordForm() {
  const say = useSay();
  const id = useId();
  const [password, setPassword] = useState('');
  const problem = useVaultEditorStore((s) => s.problem);
  const isBusy = useVaultEditorStore((s) => s.isBusy);
  const { save, undoAll } = useVaultEditorStore.getState();
  const problemRef = useRef<HTMLDivElement>(null);
  // In large letters it can be below the edge, and whoever presses "Save" again has to have
  // seen it. Later than the dialog moves the keyboard, because that scrolls too.
  useEffect(() => {
    if (problem) problemRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [problem]);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save(password);
      }}
      className="space-y-2"
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-48 space-y-1.5">
          <Label htmlFor={id} className="leading-tight">
            {say('changes.password')}
          </Label>
          <Input
            id={id}
            type="password"
            autoComplete="off"
            value={password}
            readOnly={isBusy}
            aria-invalid={problem?.isPassword || undefined}
            aria-describedby={problem ? `${id}-problem` : undefined}
            onChange={(e) => setPassword(e.target.value)}
            data-field="password"
            data-testid="vault-editor-password"
          />
        </div>
        <Button
          type="submit"
          aria-disabled={isBusy || undefined}
          className="aria-disabled:opacity-50"
          data-testid="vault-editor-save"
          data-tour="vault-editor-save"
        >
          {say(isBusy ? 'working' : 'save')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          aria-disabled={isBusy || undefined}
          className="aria-disabled:opacity-50"
          onClick={() => void undoAll()}
          data-testid="vault-editor-undo-all"
        >
          {say('changes.undoAll')}
        </Button>
      </div>
      <div
        ref={problemRef}
        id={`${id}-problem`}
        role="alert"
        className="text-sm text-destructive"
        data-testid={problem && 'vault-editor-error'}
      >
        {problem && <Lines sentences={problem.sentences} />}
      </div>
    </form>
  );
}

export function SaveBar() {
  const { overview, drafts, removed, tasks } = useVaultEditorStore();
  const count = useCountText();
  const isShown = count !== '' || tasks.size > 0;
  // It takes its place from the keys above, and the fields somebody types in could be there.
  useLayoutEffect(() => {
    if (isShown) {
      document.activeElement?.closest('[data-fields]')?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [isShown]);
  return (
    <div
      className={cn('shrink-0', isShown && 'space-y-2 border-t bg-popover px-4 py-3')}
      data-testid="vault-editor-bar"
    >
      <Unfinished />
      {/* Always there, or its first text would not be read out. */}
      <div role="status" className="space-y-1">
        {count && (
          <>
            <p className="text-sm font-medium" data-testid="vault-editor-pending">
              {count}
            </p>
            <div
              className="space-y-1 text-xs wrap-anywhere text-muted-foreground"
              data-testid="vault-editor-consequences"
            >
              <Lines sentences={beforeSaving(overview, { drafts, removed })} />
            </div>
          </>
        )}
      </div>
      {count && <PasswordForm />}
    </div>
  );
}
