/** How a key looks in the vault dialog: its mark, its state and its buttons. */
import { useId, type ComponentProps, type ReactNode } from 'react';
import { ExternalLink, Plus } from 'lucide-react';
import type { KeyTier } from '@zercade-dev/narn-shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { asksForTier, isSavedKey, type VaultKey, type VaultProvider } from './overview.js';
import { useSay } from './use-say.js';
import { useVaultEditorStore, type Does } from './vault-editor-store.js';

const TIER_TEXTS: Readonly<Record<KeyTier, string>> = { free: 'tierFree', billed: 'tierBilled' };

/** Long words in large letters go on to the next line, instead of out of the window. */
const WRAPS = 'h-auto min-h-7 max-w-full py-1 whitespace-normal';

interface KeyButtonProps extends Omit<ComponentProps<typeof Button>, 'about'> {
  vaultKey: string;
  does: Does;
  /**
   * The IDs of the elements that say which key it is. The same words stand at many keys, so
   * whoever doesn't see which one the button is beside hears it too.
   */
  about: string;
}

export function KeyButton({
  vaultKey,
  does,
  about,
  className,
  ...props
}: Readonly<KeyButtonProps>) {
  const id = useId();
  const isBusy = useVaultEditorStore((s) => s.isBusy);
  return (
    <Button
      id={id}
      type="button"
      size="sm"
      variant="outline"
      aria-labelledby={`${id} ${about}`}
      // Not `disabled`, because then the focus would be lost.
      aria-disabled={isBusy || undefined}
      data-does={does}
      data-slot-key={vaultKey}
      data-testid={`vault-key-${does}`}
      className={cn(WRAPS, 'aria-disabled:opacity-50', className)}
      {...props}
    />
  );
}

/** The way to the provider's page where one makes a key. */
export function GetKeyLink({
  provider,
  about,
}: Readonly<{ provider: VaultProvider; about: string }>) {
  const say = useSay();
  const id = useId();
  if (!provider.url) return null;
  return (
    <a
      id={id}
      href={provider.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-labelledby={`${id} ${about}`}
      className="ml-auto inline-flex items-center gap-1 rounded-sm text-sm underline underline-offset-4 outline-none hover:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {say('fields.get')}
      <ExternalLink className="size-3.5" aria-hidden="true" />
    </a>
  );
}

/** The name of a provider, whether it has free keys, and the way to one. */
export function ProviderHeader({
  provider,
  headingId,
}: Readonly<{ provider: VaultProvider; headingId: string }>) {
  const say = useSay();
  return (
    <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <h3 id={headingId} className="font-heading text-sm font-medium">
        {provider.name}
      </h3>
      {provider.offersFree && (
        <span className="text-xs text-muted-foreground">{say('provider.hasFree')}</span>
      )}
      <GetKeyLink provider={provider} about={headingId} />
    </header>
  );
}

export function TierBadge({ tier }: Readonly<{ tier: KeyTier }>) {
  const say = useSay();
  return (
    <Badge variant={tier === 'free' ? 'secondary' : 'outline'} data-testid="vault-key-mark-shown">
      {say(TIER_TEXTS[tier])}
    </Badge>
  );
}

/** The mark of a key, or the question about it. */
export function TierOrQuestion({ of, about }: Readonly<{ of: VaultKey; about: string }>) {
  const say = useSay();
  const isRemoved = useVaultEditorStore((s) => s.removed.has(of.vaultKey));
  const openFields = useVaultEditorStore((s) => s.openFields);
  if (of.tier) return <TierBadge tier={of.tier} />;
  if (!asksForTier(of) || isRemoved) return null;
  return (
    <KeyButton
      vaultKey={of.vaultKey}
      does="mark"
      about={about}
      size="xs"
      className="border-dashed border-status-warn text-status-warn hover:text-status-warn"
      onClick={() => openFields(of.vaultKey, 'mark')}
    >
      {say('key.askTier')}
    </KeyButton>
  );
}

const STATES = {
  saved: { text: 'key.saved', look: 'text-status-pass' },
  rejected: { text: 'key.rejected', look: 'text-status-fail' },
  gone: { text: 'key.gone', look: 'text-status-warn' },
} as const;

export function KeyStateText({ of }: Readonly<{ of: VaultKey }>) {
  const say = useSay();
  const isRemoved = useVaultEditorStore((s) => s.removed.has(of.vaultKey));
  const state = isRemoved ? 'gone' : of.state;
  // A missing one has a sentence of its own.
  if (!state || state === 'missing') return null;
  return (
    <span className={cn('text-xs font-medium', STATES[state].look)} data-testid="vault-key-state">
      {say(STATES[state].text)}
    </span>
  );
}

export function WhyRejected({ of, provider }: Readonly<{ of: VaultKey; provider: VaultProvider }>) {
  const say = useSay();
  const isRemoved = useVaultEditorStore((s) => s.removed.has(of.vaultKey));
  if (of.state !== 'rejected' || isRemoved) return null;
  return <SmallText>{say('key.whyRejected', { provider: provider.name })}</SmallText>;
}

export function SmallText({ children }: Readonly<{ children: ReactNode }>) {
  return <p className="text-xs text-muted-foreground wrap-anywhere">{children}</p>;
}

/** Where the buttons of a key stand. */
export function KeyActions({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

interface KeyButtonsProps {
  of: VaultKey;
  about: string;
  /** Its fields are the ones for the key of NARN Freeway. */
  forFreeway?: boolean;
}

/** The buttons of a key that is there, or that an instance misses. */
export function KeyButtons({ of, about, forFreeway }: Readonly<KeyButtonsProps>) {
  const say = useSay();
  const { vaultKey, state } = of;
  const isRemoved = useVaultEditorStore((s) => s.removed.has(vaultKey));
  const { openFields, remove, undo, letGo } = useVaultEditorStore.getState();
  const common = { vaultKey, about };
  if (isRemoved) {
    return (
      <KeyActions>
        <KeyButton {...common} does="undo" onClick={() => void undo(vaultKey)}>
          {say('undoRemove')}
        </KeyButton>
      </KeyActions>
    );
  }
  const open = () => openFields(vaultKey, 'key', forFreeway);
  const removal = (onClick: () => void) => (
    <KeyButton {...common} does="remove" variant="ghost" onClick={onClick}>
      {say('key.remove')}
    </KeyButton>
  );
  if (!isSavedKey(of)) {
    return (
      <KeyActions>
        <KeyButton {...common} does="open" onClick={open}>
          <Plus aria-hidden="true" />
          {say(of.forFreeway && state === 'missing' ? 'freeway.addKey' : 'key.add')}
        </KeyButton>
        {of.forFreeway && state === 'missing' && removal(() => letGo(vaultKey))}
      </KeyActions>
    );
  }
  const isRejected = state === 'rejected';
  return (
    <KeyActions>
      <KeyButton
        {...common}
        does="open"
        variant={isRejected ? 'default' : 'outline'}
        onClick={open}
      >
        {say(isRejected ? 'replace' : 'key.edit')}
      </KeyButton>
      {removal(() => remove(vaultKey))}
    </KeyActions>
  );
}
