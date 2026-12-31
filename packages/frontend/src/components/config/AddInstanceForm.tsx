import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  buildModuleInstanceId,
  isValidInstanceSlug,
  newVaultKey,
  parseModuleInstanceId,
} from '@zercade-dev/narn-shared';
import { promptMissingCredential } from './credential-prompt.js';
import { KeyPicker } from './KeyPicker.js';
import { apiRequest } from '../../hooks/use-api.js';
import { markFirst } from '../../lib/mark-first.js';
import { resolveDefaultReasoningEffort } from '../../lib/default-reasoning-effort.js';
import { defaultKeyNow, type KeyInstance } from '../../lib/key-names.js';
import { keyOfModule, mayNeedNoKey } from '../../lib/provider-keys.js';
import { openVault } from '../../lib/open-vault.js';
import { areKeysKnown } from '../../lib/vault-state.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** The subset of module metadata the form needs from its base module. */
export interface AddInstanceBaseModule {
  id: string;
  name: string;
  /** Where the provider's default key is saved. Empty if it needs none. */
  requiredEnvVars: string[];
}

/**
 * Slugs already used by instances of `baseModuleId`, read off a `GET /api/modules`
 * listing — which includes every registered instance regardless of whether it is
 * enabled, so it is a complete picture. Feeds {@link AddInstanceForm}'s
 * `takenSlugs`.
 */
export function instanceSlugsOf(
  modules: readonly { id: string; baseModuleId?: string }[],
  baseModuleId: string,
): string[] {
  return modules
    .filter((m) => m.baseModuleId === baseModuleId)
    .map((m) => parseModuleInstanceId(m.id)?.slug)
    .filter((s): s is string => s !== undefined);
}

/** Fallback slug stem used when the base module id is not itself slug-shaped. */
const FALLBACK_SLUG_STEM = 'instance';

/**
 * First free slug in the sequence `<base>`, `<base>-2`, `<base>-3`, … — the value
 * the creation form opens with, so the user never has to invent an id. Gaps are
 * filled rather than skipped, and a base module id that isn't slug-shaped falls
 * back to the `instance…` stem (no registered module id needs that today).
 *
 * The result is only a starting value for an editable field, so it is not
 * re-validated: every registered module id is a short, slug-shaped constant, far
 * from the pattern's 32-character cap. The form's own `isValidInstanceSlug` gate
 * and the server both still judge whatever is finally submitted.
 */
export function suggestInstanceSlug(baseModuleId: string, takenSlugs?: Iterable<string>): string {
  const taken = new Set(takenSlugs ?? []);
  const stem = isValidInstanceSlug(baseModuleId) ? baseModuleId : FALLBACK_SLUG_STEM;
  if (!taken.has(stem)) return stem;
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * The key for a new instance for which nobody picked one: the default one. None for a
 * provider that is fine without it, unless the instance would then run on an older key
 * that was saved for its ID.
 */
function keyToStartWith(
  { id, name, requiredEnvVars }: AddInstanceBaseModule,
  slug: string,
): string | undefined {
  const { keys } = useVaultStore.getState();
  const [vaultKey] = requiredEnvVars;
  if (vaultKey === undefined) return undefined;
  const key = defaultKeyNow({ id, name, vaultKey }, keys);
  const found = keyOfModule({ id: buildModuleInstanceId(id, slug) }, vaultKey, keys);
  return mayNeedNoKey({ id }) && !keys.includes(found) ? undefined : key;
}

/**
 * Create a named instance of `baseModule` and enable it so its card appears
 * immediately. Shared by the inline {@link AddInstanceForm} and the one-click
 * `default` instance in the global "Enable a module" picker. Failures surface as
 * toasts and never throw. The answer is the instance with the key it names, `undefined`
 * if something failed, or `null` if its key needs a mark first and nobody chose one: then
 * nothing was made. The vault has to be open, see `openVault`: otherwise the instance
 * would be there without being switched on, and maybe without a key.
 */
export async function createInstanceAndEnable({
  t,
  baseModule,
  slug,
  displayName,
  vaultKey,
  modules,
}: Readonly<{
  t: TFunction<'config'>;
  baseModule: AddInstanceBaseModule;
  slug: string;
  displayName?: string;
  /** The key it runs on, and on no other. Without it, it gets the default one. */
  vaultKey?: string;
  /** The module list, for the names of the keys. */
  modules?: readonly KeyInstance[];
}>): Promise<KeyInstance | null | undefined> {
  const linkedKey = vaultKey ?? keyToStartWith(baseModule, slug);
  if (linkedKey !== undefined && !(await markFirst(linkedKey, { modules }))) return null;
  let created: { instanceId: string };
  try {
    created = await apiRequest<{ instanceId: string }>('/global-config/instances', {
      method: 'POST',
      body: JSON.stringify({
        baseModuleId: baseModule.id,
        slug,
        displayName,
        vaultKey: linkedKey,
      }),
    });
  } catch (err) {
    toast.error(t('instances.createFailed', { message: (err as Error).message }));
    return undefined;
  }
  const path = encodeURIComponent(created.instanceId);
  try {
    // First enable of a brand-new instance: no model has been chosen yet, so
    // default `reasoningEffort` to 'disabled' when the model that will end up
    // auto-selected (the cheapest discovered one) supports an explicit
    // disabled state — otherwise leave `config` untouched, as before.
    const config: Record<string, unknown> = {};
    const reasoningEffort = await resolveDefaultReasoningEffort(created.instanceId);
    if (reasoningEffort) config.reasoningEffort = reasoningEffort;
    // Enable the new instance so its card appears immediately (same flow
    // as enabling any module; projects start with the instance switched off).
    await apiRequest(`/global-config/${path}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled: true, config }),
    });
  } catch (err) {
    // The instance exists even if enabling failed — surface the error; the
    // caller still refreshes so the list reflects reality.
    toast.error(t('instances.createFailed', { message: (err as Error).message }));
    return undefined;
  }
  toast.success(t('instances.created'));
  return { id: created.instanceId, linkedKey };
}

/**
 * Inline form for creating a named instance of a base module
 * (slug is immutable; display name is editable afterwards).
 */
export function AddInstanceForm({
  baseModule,
  modules = [],
  reservedSlugs,
  takenSlugs,
  onCreated,
  onCancel,
  onEditVaultKey,
}: Readonly<{
  baseModule: AddInstanceBaseModule;
  /** The module list, for the keys that the other instances name. */
  modules?: readonly KeyInstance[];
  /**
   * Module ids the slug must NOT equal — a slug matching a real module id is
   * rejected server-side ("slug-collides-with-module"). Defaults to just this
   * base module's own id when the caller doesn't pass the full set.
   */
  reservedSlugs?: readonly string[];
  /** Slugs already used by instances of this base module — the suggestion skips them. */
  takenSlugs?: readonly string[];
  onCreated: () => void;
  onCancel: () => void;
  /** Opens the fields of a key in the vault. Without it nobody is asked for a missing one. */
  onEditVaultKey?: (key: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation('config');
  const formId = useId();
  // Both inputs open pre-filled so a plain "Create" works with no typing: the
  // slug is the first free `<base>`/`<base>-2`/… value, and the display name
  // mirrors the server's own default for an omitted name. A base-named instance
  // (e.g. anthropic:anthropic) is deliberately allowed, so suggesting the bare
  // base id first is safe.
  const suggestedSlug = suggestInstanceSlug(baseModule.id, takenSlugs);
  const defaultDisplayName = (forSlug: string) =>
    forSlug ? `${baseModule.name} (${forSlug})` : '';
  const [slug, setSlug] = useState(suggestedSlug);
  const [displayName, setDisplayName] = useState(() => defaultDisplayName(suggestedSlug));
  // Once the user edits the name it stops tracking the slug.
  const [nameTouched, setNameTouched] = useState(false);
  const [creating, setCreating] = useState(false);
  const existingKeys = useVaultStore((s) => s.keys);
  const [defaultKey] = baseModule.requiredEnvVars;
  const provider = defaultKey && { id: baseModule.id, name: baseModule.name, vaultKey: defaultKey };
  const isKnown = useVaultStore(areKeysKnown);
  const cloudManaged = useVaultStore((s) => s.cloudManaged);
  // `undefined` until somebody picks one, `null` for a new one. A picked key stays the
  // picked one if the vault locks, with the name it had.
  const [picked, setPicked] = useState<{ vaultKey: string; name: string } | null>();
  const defaultNow = provider && isKnown ? defaultKeyNow(provider, existingKeys) : undefined;
  const key = picked === undefined ? defaultNow : (picked?.vaultKey ?? null);
  const keyHelp = () => {
    if (key === null) return t('keyPicker.addNewHelp');
    const isNeeded = picked !== undefined || !mayNeedNoKey({ id: baseModule.id });
    if (isNeeded && key !== undefined && !existingKeys.includes(key)) {
      return t(key === defaultNow ? 'keyPicker.addNewHelp' : 'keyPicker.missingHelp');
    }
    return t('keyPicker.help', { provider: baseModule.name });
  };
  const lockedText = () => {
    // Opening the vault leaves the page there, and the form with what was picked.
    if (cloudManaged) return t('keyPicker.lockedNew');
    if (picked === null) return t('keyPicker.addNewHelp');
    return picked ? t('keyPicker.lockedPicked', { name: picked.name }) : t('keyPicker.lockedNew');
  };
  // Reserve OTHER modules' ids so a colliding slug is blocked in the form (not
  // just rejected by the server), but allow the instance's OWN base id so a
  // base-named instance (e.g. copilot → copilot:copilot) is permitted.
  const reserved = new Set((reservedSlugs ?? [baseModule.id]).filter((s) => s !== baseModule.id));
  const slugReserved = reserved.has(slug);
  const slugValid = isValidInstanceSlug(slug) && !slugReserved;

  const handleCreate = async () => {
    setCreating(true);
    if (!(await openVault())) {
      setCreating(false);
      return;
    }
    let made: KeyInstance | null | undefined;
    try {
      const newKey = picked === null && defaultKey ? newVaultKey(defaultKey) : undefined;
      made = await createInstanceAndEnable({
        t,
        baseModule,
        slug,
        displayName: displayName.trim() || undefined,
        vaultKey: newKey ?? picked?.vaultKey,
        modules,
      });
      if (!made || !defaultKey || !onEditVaultKey) return;
      if (newKey) onEditVaultKey(newKey);
      else promptMissingCredential(made, defaultKey, onEditVaultKey);
    } finally {
      setCreating(false);
      // Close the form and refresh the module list whatever the outcome, unless nothing was
      // begun: then it stays as it is.
      if (made !== null) onCreated();
    }
  };

  return (
    <div
      className="rounded-md border bg-muted/30 p-3 space-y-2"
      data-testid={`instance-form-${baseModule.id}`}
    >
      <p className="text-sm font-medium">{t('instances.formTitle', { base: baseModule.name })}</p>
      <div className="space-y-1">
        <Label htmlFor={`${formId}-slug`}>{t('instances.slugLabel')}</Label>
        <Input
          id={`${formId}-slug`}
          value={slug}
          onChange={(e) => {
            setSlug(e.target.value);
            if (!nameTouched) setDisplayName(defaultDisplayName(e.target.value));
          }}
          placeholder={suggestedSlug}
          className="w-64"
          data-testid="instance-slug-input"
        />
        {slug && slugReserved ? (
          <p className="text-xs text-destructive" data-testid="instance-slug-reserved">
            {t('instances.slugReserved', { slug })}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            {t('instances.slugHelp', { base: baseModule.name })}
          </p>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${formId}-name`}>{t('instances.nameLabel')}</Label>
        <Input
          id={`${formId}-name`}
          value={displayName}
          onChange={(e) => {
            setNameTouched(true);
            setDisplayName(e.target.value);
          }}
          placeholder={`${baseModule.name} (${slug || 'slug'})`}
          className="w-64"
          data-testid="instance-name-input"
        />
      </div>
      {provider && (
        <KeyPicker
          provider={provider}
          modules={modules}
          value={key ?? null}
          onChange={(vaultKey, name) => setPicked({ vaultKey, name })}
          onAddKey={() => setPicked(null)}
          isBusy={creating}
          help={keyHelp()}
          lockedText={lockedText()}
        />
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={!slugValid || creating}
          onClick={() => void handleCreate()}
          data-testid="instance-create-button"
        >
          {creating ? t('instances.creating') : t('instances.createButton')}
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel} data-testid="instance-form-cancel">
          {t('instances.cancelButton')}
        </Button>
      </div>
    </div>
  );
}
