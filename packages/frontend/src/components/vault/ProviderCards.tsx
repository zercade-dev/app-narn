/**
 * The keys in Simple: a card for each provider with the one key that everything uses, and a
 * second place for a key of NARN Freeway where a free one changes something. Whatever else
 * there is gets counted, so nobody takes this for all there is.
 */
import { useId, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { Draft } from './drafts.js';
import { boxSays } from './freeway.js';
import { KeyFields } from './KeyFields.js';
import {
  KeyActions,
  KeyButton,
  KeyButtons,
  KeyStateText,
  ProviderHeader,
  SmallText,
  TierBadge,
  TierOrQuestion,
  WhyRejected,
} from './key-parts.js';
import {
  furtherKeys,
  missesShared,
  nameOf,
  ownFreewayKey,
  placeOf,
  takesFreewayKey,
  takesNewKey,
  type FreewayBox,
  type KeyList,
  type VaultKey,
} from './overview.js';
import { useSay } from './use-say.js';
import { typedElsewhere, useVaultEditorStore } from './vault-editor-store.js';

function KeyBox({
  of,
  about,
  isOpen,
  isPlain = false,
  children,
  testId,
}: Readonly<{
  of?: VaultKey;
  about: string;
  isOpen: boolean;
  isPlain?: boolean;
  children: ReactNode;
  testId: string;
}>) {
  const isRemoved = useVaultEditorStore((s) => of !== undefined && s.removed.has(of.vaultKey));
  return (
    <div
      role="group"
      aria-labelledby={about}
      className={cn(
        '@container space-y-2',
        !isPlain && 'rounded-md border bg-background/50 p-3',
        !isOpen && (isRemoved || !of?.state) && 'border-dashed',
        !isOpen && !isRemoved && of?.state === 'rejected' && 'border-status-fail/50',
      )}
      data-key={of?.vaultKey}
      data-testid={testId}
    >
      {children}
    </div>
  );
}

function KeyLine({
  entry,
  of,
  children,
}: Readonly<{ entry: KeyList; of: VaultKey; children?: ReactNode }>) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-sm font-medium wrap-anywhere" data-testid="vault-key-name-shown">
        {nameOf(entry, of)}
      </span>
      {children}
      <KeyStateText of={of} />
    </div>
  );
}

/** The key that everything uses. `isAlone`: there is no second one beside it, and no frame. */
function MainKey({
  entry,
  headingId,
  isAlone,
}: Readonly<{ entry: KeyList; headingId: string; isAlone: boolean }>) {
  const say = useSay();
  const id = useId();
  const { provider, main } = entry;
  const draft = useVaultEditorStore((s) => s.drafts.get(main.vaultKey));
  // Beside another one it needs a name of its own.
  const about = isAlone ? headingId : `${id} ${headingId}`;
  return (
    <KeyBox
      of={main}
      about={about}
      isOpen={draft !== undefined}
      isPlain={isAlone}
      testId="vault-main-key"
    >
      {!isAlone && (
        <h4 id={id} className="text-xs font-medium text-muted-foreground">
          {say('simple.yourKey')}
        </h4>
      )}
      <div className={cn(isAlone && 'flex flex-wrap items-center justify-between gap-2')}>
        {main.state && (
          <KeyLine entry={entry} of={main}>
            {draft ? (
              main.tier && <TierBadge tier={main.tier} />
            ) : (
              <TierOrQuestion of={main} about={about} />
            )}
          </KeyLine>
        )}
        {isAlone && !draft && <KeyButtons of={main} about={about} />}
      </div>
      {draft ? (
        <KeyFields provider={provider} of={main} draft={draft} about={about} />
      ) : (
        <>
          <WhyRejected of={main} provider={provider} />
          {!isAlone && <KeyButtons of={main} about={about} />}
        </>
      )}
    </KeyBox>
  );
}

interface FreewayKeyProps {
  entry: KeyList;
  box: FreewayBox;
  headingId: string;
}

/** The key of NARN Freeway's own, the place for one, or what somebody chose instead. */
function FreewayKey({ entry, box, headingId }: Readonly<FreewayKeyProps>) {
  const say = useSay();
  const id = useId();
  const { provider } = entry;
  const { overview, drafts, removed } = useVaultEditorStore();
  const { add, letGo, showInAdvanced } = useVaultEditorStore.getState();
  const { says, key, isOwnChoice } = box;
  const own = ownFreewayKey(entry);
  const isFree = takesNewKey(entry);
  // The key somebody chose is only shown. One that Freeway picked by itself is the one beside it.
  const chosen = own ?? (isFree || says === 'switched-off' ? undefined : key);
  // For a missing one the sentence says everything.
  const shown = chosen?.state === 'missing' ? undefined : chosen;
  const [newKey, newDraft] = isFree
    ? ([...drafts].find(
        ([vaultKey, draft]) => draft.forFreeway && placeOf(overview, vaultKey).entry === entry,
      ) ?? [])
    : [];
  const about = `${id} ${headingId}`;
  const { sentences, asksAbout } = boxSays(overview, entry, box, { drafts, removed });
  const text = sentences.map((one) => say(one)).join(' ');
  // The one beside it asks by itself.
  const asked =
    asksAbout === undefined || asksAbout === entry.main.vaultKey
      ? undefined
      : placeOf(overview, asksAbout).key;

  const content = (): ReactNode => {
    const draft: Draft | undefined = own && drafts.get(own.vaultKey);
    if (own && draft) {
      return <KeyFields provider={provider} of={own} draft={draft} about={about} />;
    }
    if (newKey !== undefined && newDraft) {
      const of = { ...placeOf(overview, newKey).key, forFreeway: true };
      return <KeyFields provider={provider} of={of} draft={newDraft} about={about} />;
    }
    return (
      <>
        <SmallText>{text}</SmallText>
        {asked && (
          <KeyActions>
            {/* For the name of the button. The sentence above it says it to everybody else. */}
            <span id={`${id}-asked`} hidden>
              {nameOf(entry, asked)}
            </span>
            <TierOrQuestion of={asked} about={`${id}-asked ${headingId}`} />
          </KeyActions>
        )}
        {own && <WhyRejected of={own} provider={provider} />}
        {own && <KeyButtons of={own} about={about} forFreeway />}
        {isFree && (
          <KeyActions>
            <KeyButton
              vaultKey={provider.vaultKey}
              does="freeway"
              about={about}
              onClick={() => add(provider, true)}
            >
              <Plus aria-hidden="true" />
              {say('freeway.addKey')}
            </KeyButton>
            {missesShared(entry) && (
              <KeyButton
                vaultKey={entry.main.vaultKey}
                does="remove"
                about={about}
                variant="ghost"
                onClick={() => letGo(entry.main.vaultKey)}
              >
                {say('key.remove')}
              </KeyButton>
            )}
          </KeyActions>
        )}
        {isOwnChoice && says !== 'switched-off' && (
          <KeyActions>
            <KeyButton
              vaultKey={shown?.vaultKey ?? entry.main.vaultKey}
              does="advanced"
              about={about}
              onClick={() => showInAdvanced(shown?.vaultKey ?? entry.main.vaultKey)}
            >
              {say('view.toAdvanced')}
            </KeyButton>
          </KeyActions>
        )}
      </>
    );
  };

  const isOpen = newDraft !== undefined || (own !== undefined && drafts.has(own.vaultKey));
  return (
    <KeyBox of={shown} about={about} isOpen={isOpen} testId="vault-freeway-key">
      <h4 id={id} className="text-xs font-medium text-muted-foreground">
        {say('simple.freewayKey')}
        {!shown && <span className="font-normal"> {say('fields.optional')}</span>}
      </h4>
      {shown && (
        <KeyLine entry={entry} of={shown}>
          {shown.tier && <TierBadge tier={shown.tier} />}
        </KeyLine>
      )}
      {content()}
    </KeyBox>
  );
}

function ProviderCard({ entry }: Readonly<{ entry: KeyList }>) {
  const headingId = useId();
  const { provider, freewayBox } = entry;
  // Its place, so that nothing moves under the mouse once the answers are there.
  const isAsking = useVaultEditorStore((s) => s.isAsking) && takesFreewayKey(provider);
  const isAlone = !freewayBox && !isAsking;
  return (
    <section
      aria-labelledby={headingId}
      className="@container space-y-2 rounded-lg border p-3"
      data-provider={provider.id}
      data-testid="vault-provider"
    >
      <ProviderHeader provider={provider} headingId={headingId} />
      <div className={cn('grid gap-2', !isAlone && '@lg:grid-cols-2')}>
        <MainKey entry={entry} headingId={headingId} isAlone={isAlone} />
        {freewayBox && <FreewayKey entry={entry} box={freewayBox} headingId={headingId} />}
        {!freewayBox && isAsking && <Skeleton className="h-28" />}
      </div>
    </section>
  );
}

export function ProviderCards() {
  const say = useSay();
  const overview = useVaultEditorStore((s) => s.overview);
  const typed = useVaultEditorStore(typedElsewhere);
  const further = overview.providers.reduce((sum, entry) => sum + furtherKeys(entry), 0);
  const more = further + overview.others.length + typed;
  return (
    <div className="space-y-3" data-testid="vault-simple">
      {overview.providers
        .filter(({ provider }) => provider.isInSimple)
        .map((entry) => (
          <ProviderCard key={entry.provider.id} entry={entry} />
        ))}
      {more > 0 && (
        <p className="text-sm text-muted-foreground" data-testid="vault-more-keys">
          {say('view.more', { count: more })}
        </p>
      )}
    </div>
  );
}
