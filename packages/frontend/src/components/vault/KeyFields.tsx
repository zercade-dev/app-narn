/**
 * The fields for one key: the key, its name, and whether it's free tier or billed. A saved
 * key is never shown, it can only be replaced.
 */
import { useId } from 'react';
import { MAX_KEY_NAME_LENGTH, type KeyTier } from '@zercade-dev/narn-shared';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { keyFacts } from '../../lib/key-facts.js';
import { nameIfEmpty, tierOf, withoutBreaks, type Draft } from './drafts.js';
import { KeyActions, KeyButton, SmallText } from './key-parts.js';
import { isLeftAlone, isSavedKey, type VaultKey, type VaultProvider } from './overview.js';
import { useSay } from './use-say.js';
import { takenNames, useVaultEditorStore } from './vault-editor-store.js';

const TIERS: readonly KeyTier[] = ['free', 'billed'];
const TIER_TEXTS: Readonly<Record<KeyTier, string>> = { free: 'tierFree', billed: 'tierBilled' };

/** The sentence that says when a key like this is billed, if there is anything to say. */
function billedWhen(vaultKey: string): string | undefined {
  const { ask, base } = keyFacts(vaultKey);
  if (ask === 'preset-billed') return 'billedWhen.account';
  return base && `billedWhen.${base}`;
}

interface MarkProps {
  of: VaultKey;
  draft: Draft;
  /** The ID of what is said about the mark. */
  notesId: string;
}

/** Below the mark: when a key is billed, and that Freeway leaves this one alone. */
function MarkNotes({ of, draft, notesId }: Readonly<MarkProps>) {
  const say = useSay();
  const when = billedWhen(of.vaultKey);
  const isLeft = !draft.forFreeway && isLeftAlone(of.vaultKey, tierOf(of, draft));
  const isStillBilled = draft.forFreeway && isSavedKey(of) && of.tier === 'billed';
  return (
    <div id={notesId} className="space-y-1">
      {isStillBilled && <SmallText>{say('fields.freewayOnlyFree')}</SmallText>}
      {when && <SmallText>{say(when)}</SmallText>}
      <div role="status">{isLeft && <SmallText>{say('billedNotForFreeway')}</SmallText>}</div>
    </div>
  );
}

/** The kind of key that the key itself tells. */
function ToldMark({ of, draft, notesId }: Readonly<MarkProps>) {
  const say = useSay();
  const tier = tierOf(of, draft);
  return (
    <div className="space-y-1">
      <p role="status" className="flex min-h-5 items-center gap-2 text-sm">
        {tier && (
          <>
            {say('fields.kind')}{' '}
            <Badge variant={tier === 'free' ? 'secondary' : 'outline'}>
              {say(TIER_TEXTS[tier])}
            </Badge>
          </>
        )}
      </p>
      <MarkNotes of={of} draft={draft} notesId={notesId} />
    </div>
  );
}

function ChosenMark({ of, draft, notesId }: Readonly<MarkProps>) {
  const say = useSay();
  const id = useId();
  const { vaultKey } = of;
  const isMissing = useVaultEditorStore((s) => s.wrong.has(vaultKey));
  const isBusy = useVaultEditorStore((s) => s.isBusy);
  const type = useVaultEditorStore((s) => s.type);
  const tier = tierOf(of, draft);
  const why = useVaultEditorStore((s) =>
    s.sentTo?.vaultKey === vaultKey ? s.sentTo.why : undefined,
  );
  const errorId = `${id}-error`;
  const whyId = `${id}-why`;
  return (
    <fieldset
      className="space-y-1"
      aria-describedby={cn(why && whyId, isMissing && errorId, notesId)}
      data-testid="vault-key-tier"
    >
      <legend className="mb-1 text-sm font-medium">{say('fields.kind')}</legend>
      {why && (
        <p id={whyId} className="text-sm" data-testid="vault-key-why">
          {say(why)}
        </p>
      )}
      <div className="flex min-h-7 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {TIERS.map((option) => (
          <label key={option} className="flex cursor-pointer items-center gap-2">
            <input
              type="radio"
              name={`${id}-tier`}
              // Without the dark scheme an option nobody chose is a filled white
              // disc there, which looks chosen.
              className={cn(
                'size-4 accent-primary dark:scheme-dark',
                isMissing && 'rounded-full outline-2 outline-offset-2 outline-destructive',
              )}
              checked={tier === option}
              aria-disabled={isBusy || undefined}
              aria-invalid={isMissing || undefined}
              onChange={() => type(vaultKey, { ...draft, tier: option })}
              data-field="mark"
              data-testid={`vault-key-tier-${option}`}
            />
            {say(TIER_TEXTS[option])}
          </label>
        ))}
      </div>
      {isMissing && (
        <p id={errorId} className="text-xs text-destructive" data-testid="vault-key-tier-error">
          {say('tier.choose')}
        </p>
      )}
      <MarkNotes of={of} draft={draft} notesId={notesId} />
    </fieldset>
  );
}

interface KeyFieldsProps {
  /** Absent for a key of a provider that the app doesn't know. */
  provider?: VaultProvider;
  of: VaultKey;
  draft: Draft;
  /** The IDs of the elements that say which key it is. */
  about: string;
}

/**
 * The fields with their two buttons. The first one only leads on to the password: a key is
 * saved with that, together with everything else that is unsaved.
 */
export function KeyFields({ provider, of, draft, about }: Readonly<KeyFieldsProps>) {
  const say = useSay();
  const id = useId();
  const { vaultKey } = of;
  const isMoved = useVaultEditorStore((s) => s.moved.has(vaultKey));
  const isBusy = useVaultEditorStore((s) => s.isBusy);
  const placeholder = useVaultEditorStore((s) => nameIfEmpty(s.overview, vaultKey, s.drafts));
  // Only since somebody tried to save it, and until it has another name.
  const isTaken = useVaultEditorStore(
    (s) => s.misnamed.has(vaultKey) && takenNames(s).includes(vaultKey),
  );
  // The guide points at the fields that were opened first.
  const isFirst = useVaultEditorStore((s) => s.drafts.keys().next().value === vaultKey);
  const { type, submit, cancel } = useVaultEditorStore.getState();

  const label = () => {
    if (isSavedKey(of) && !draft.forFreeway) return say('fields.newKey');
    if (!provider) return vaultKey;
    return say(draft.forFreeway ? 'fields.freewayKey' : 'fields.key', { provider: provider.name });
  };
  const isTold = keyFacts(vaultKey).ask === 'from-key';
  const notesId = `${id}-notes`;
  const mark = { of, draft, notesId };
  const markOf = () => {
    if (draft.forFreeway) return <MarkNotes {...mark} />;
    return isTold ? <ToldMark {...mark} /> : <ChosenMark {...mark} />;
  };

  return (
    <form
      noValidate
      aria-labelledby={about}
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit(vaultKey);
      }}
      data-fields={vaultKey}
      data-testid="vault-key-fields"
    >
      {isMoved && provider && (
        <p className="rounded-md border bg-muted px-3 py-2 text-xs">
          {say('view.moved', { provider: provider.name })}
        </p>
      )}
      <div className="space-y-3" data-tour={isFirst ? 'vault-editor-value' : undefined}>
        <div className="grid gap-3 @md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-value`} className="leading-tight">
              {label()}
            </Label>
            <Input
              id={`${id}-value`}
              type="password"
              autoComplete="off"
              placeholder={say(of.state === 'saved' ? 'fields.keep' : 'fields.paste')}
              value={draft.value}
              readOnly={isBusy}
              aria-describedby={draft.forFreeway || isTold ? notesId : undefined}
              onChange={(e) => type(vaultKey, { ...draft, value: e.target.value })}
              data-field="key"
              data-testid="vault-key-value"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-name`} className="leading-tight">
              {say('fields.name')}
            </Label>
            <Input
              id={`${id}-name`}
              autoComplete="off"
              maxLength={MAX_KEY_NAME_LENGTH}
              placeholder={placeholder}
              value={draft.name}
              readOnly={isBusy}
              aria-invalid={isTaken || undefined}
              aria-describedby={isTaken ? `${id}-taken` : undefined}
              onChange={(e) => type(vaultKey, { ...draft, name: withoutBreaks(e.target.value) })}
              data-field="name"
              data-testid="vault-key-name"
            />
            {isTaken && provider && (
              <p id={`${id}-taken`} className="text-xs text-destructive">
                {say('fields.nameTaken', { provider: provider.name })}
              </p>
            )}
          </div>
        </div>
        {markOf()}
      </div>
      <KeyActions>
        <KeyButton type="submit" variant="default" vaultKey={vaultKey} does="submit" about={about}>
          {say(isSavedKey(of) ? 'save' : 'key.addThis')}
        </KeyButton>
        <KeyButton
          variant="ghost"
          vaultKey={vaultKey}
          does="cancel"
          about={about}
          onClick={() => void cancel(vaultKey)}
        >
          {say('cancel')}
        </KeyButton>
      </KeyActions>
    </form>
  );
}
