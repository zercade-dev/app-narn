/**
 * The keys in Advanced: for each provider a list of all its keys, by name, with who uses
 * each of them, and the keys that belong to no provider the app knows.
 */
import { useId } from 'react';
import { Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Drafts } from './drafts.js';
import { usersSentence, whoMisses } from './freeway.js';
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
import { isSavedKey, nameOf, placeOf, type KeyList, type VaultKey } from './overview.js';
import { useSay } from './use-say.js';
import { useVaultEditorStore } from './vault-editor-store.js';

function Users({ of }: Readonly<{ of: VaultKey }>) {
  const say = useSay();
  const overview = useVaultEditorStore((s) => s.overview);
  const isAsking = useVaultEditorStore((s) => s.isAsking);
  // The line stays, so that nothing moves once the answers are there.
  if (isAsking) return <p className="text-xs">{'\u00a0'}</p>;
  return (
    <div data-testid="vault-key-users">
      <SmallText>{say('users.label', { users: usersSentence(of, overview) })}</SmallText>
    </div>
  );
}

function KeyRow({
  entry,
  of,
  headingId,
}: Readonly<{ entry?: KeyList; of: VaultKey; headingId: string }>) {
  const id = useId();
  const about = `${id} ${headingId}`;
  const draft = useVaultEditorStore((s) => s.drafts.get(of.vaultKey));
  const isRemoved = useVaultEditorStore((s) => s.removed.has(of.vaultKey));
  return (
    <li
      className="space-y-2 py-3 first:pt-0 last:pb-0"
      data-key={of.vaultKey}
      data-testid="vault-key"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              id={id}
              className={cn('text-sm font-medium wrap-anywhere', isRemoved && 'line-through')}
              data-testid="vault-key-name-shown"
            >
              {nameOf(entry, of)}
            </span>
            {draft ? (
              of.tier && <TierBadge tier={of.tier} />
            ) : (
              <TierOrQuestion of={of} about={about} />
            )}
            <KeyStateText of={of} />
          </div>
          {entry && <Users of={of} />}
          {entry && !draft && <WhyRejected of={of} provider={entry.provider} />}
        </div>
        {!draft && <KeyButtons of={of} about={about} />}
      </div>
      {draft && <KeyFields provider={entry?.provider} of={of} draft={draft} about={about} />}
    </li>
  );
}

/** A key that isn't there: only what that means for whoever would run on it. */
function MissingRow({
  entry: { provider },
  of,
  headingId,
}: Readonly<{ entry: KeyList; of: VaultKey; headingId: string }>) {
  const say = useSay();
  const id = useId();
  const about = `${id} ${headingId}`;
  const draft = useVaultEditorStore((s) => s.drafts.get(of.vaultKey));
  const { who, text } = whoMisses(provider, of);
  return (
    <li
      className="space-y-2 py-3 first:pt-0 last:pb-0"
      data-key={of.vaultKey}
      data-testid="vault-key"
    >
      {/* For the names of the buttons, which would be long with the whole sentence. */}
      <span id={id} hidden>
        {say(who)}
      </span>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56" data-testid="vault-key-missing">
          <SmallText>{text.map((one) => say(one)).join(' ')}</SmallText>
        </div>
        {!draft && <KeyButtons of={of} about={about} />}
      </div>
      {draft && <KeyFields provider={provider} of={of} draft={draft} about={about} />}
    </li>
  );
}

/** The keys of a provider that are being typed and aren't in its list yet. */
const addedTo = (
  { overview, drafts }: { overview: Parameters<typeof placeOf>[0]; drafts: Drafts },
  entry: KeyList,
): VaultKey[] =>
  [...drafts].flatMap(([vaultKey, draft]) => {
    const place = placeOf(overview, vaultKey);
    if (place.entry !== entry || entry.keys.some((key) => key.vaultKey === vaultKey)) return [];
    return [draft.forFreeway ? { ...place.key, forFreeway: true } : place.key];
  });

function ProviderBlock({ entry }: Readonly<{ entry: KeyList }>) {
  const headingId = useId();
  const { provider } = entry;
  const { overview, drafts } = useVaultEditorStore();
  // Nobody misses a key that was made for Freeway once Freeway is set to something else.
  const keys = entry.keys.filter((key) => isSavedKey(key) || key.users.length > 0);
  const added = addedTo({ overview, drafts }, entry);
  return (
    <section
      aria-labelledby={headingId}
      className="@container space-y-3 rounded-lg border p-3"
      data-provider={provider.id}
      data-testid="vault-provider"
    >
      <ProviderHeader provider={provider} headingId={headingId} />
      {keys.length > 0 && (
        // Safari takes a list without dots for no list.
        <ul role="list" className="divide-y">
          {keys.map((key) => {
            const Row = isSavedKey(key) ? KeyRow : MissingRow;
            return <Row key={key.vaultKey} entry={entry} of={key} headingId={headingId} />;
          })}
        </ul>
      )}
      {added.map((of) => {
        const draft = drafts.get(of.vaultKey);
        return (
          draft && (
            <div
              key={of.vaultKey}
              className="space-y-2 rounded-md border p-3"
              data-key={of.vaultKey}
              data-testid="vault-key"
            >
              {of.users.length > 0 && <Users of={of} />}
              <KeyFields provider={provider} of={of} draft={draft} about={headingId} />
            </div>
          )
        );
      })}
      <AddButton entry={entry} added={added} headingId={headingId} />
    </section>
  );
}

/** The first key of a provider is its default one, and every other one gets a place of its own. */
function AddButton({
  entry: { provider, keys, main },
  added,
  headingId,
}: Readonly<{ entry: KeyList; added: VaultKey[]; headingId: string }>) {
  const say = useSay();
  const drafts = useVaultEditorStore((s) => s.drafts);
  const { add, openFields } = useVaultEditorStore.getState();
  // Two empty forms wouldn't help anybody.
  if (added.some(({ vaultKey }) => !drafts.get(vaultKey)?.value.trim())) return null;
  const needsDefault = main.state === undefined && !drafts.has(main.vaultKey);
  if (!needsDefault && provider.hasOneKey) return null;
  const isFirst = !keys.some(isSavedKey) && added.length === 0;
  return (
    <KeyActions>
      <KeyButton
        vaultKey={needsDefault ? main.vaultKey : provider.vaultKey}
        does={needsDefault ? 'open' : 'another'}
        about={headingId}
        onClick={() => (needsDefault ? openFields(main.vaultKey, 'key') : add(provider, false))}
      >
        <Plus aria-hidden="true" />
        {say(isFirst || needsDefault ? 'key.add' : 'key.addAnother')}
      </KeyButton>
    </KeyActions>
  );
}

/** Keys that are here, but of no provider the app knows, and those that somebody asked for. */
function OtherKeys() {
  const say = useSay();
  const headingId = useId();
  const { overview, drafts } = useVaultEditorStore();
  const { others } = overview;
  const added = [...drafts.keys()]
    .map((vaultKey) => placeOf(overview, vaultKey))
    .filter(({ entry, key }) => !entry && !others.some((one) => one.vaultKey === key.vaultKey));
  if (others.length + added.length === 0) return null;
  return (
    <section
      aria-labelledby={headingId}
      className="@container space-y-3 rounded-lg border p-3"
      data-testid="vault-other-keys"
    >
      <h3 id={headingId} className="font-heading text-sm font-medium">
        {say('unused.title')}
      </h3>
      <SmallText>{say('unused.text')}</SmallText>
      <ul role="list" className="divide-y">
        {[...others, ...added.map(({ key }) => key)].map((key) => (
          <KeyRow key={key.vaultKey} of={key} headingId={headingId} />
        ))}
      </ul>
    </section>
  );
}

export function ProviderKeys() {
  const say = useSay();
  const providers = useVaultEditorStore((s) => s.overview.providers);
  return (
    <div className="space-y-3" data-testid="vault-advanced">
      <p className="text-sm text-muted-foreground">{say('advanced.note')}</p>
      {providers.map((entry) => (
        <ProviderBlock key={entry.provider.id} entry={entry} />
      ))}
      <OtherKeys />
    </div>
  );
}
