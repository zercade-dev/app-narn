/**
 * Provider setup for Simple mode, where the Global Config and Routing tabs are
 * hidden. These helpers do what those tabs would: enable a provider globally and
 * point a project's routing at it. No new server routes.
 */
import { ApiError, apiRequest } from '../hooks/use-api.js';
import { resolveDefaultReasoningEffort } from './default-reasoning-effort.js';
import type { KeyInfoMap, RoutingRule, RoutingRuleGroup } from '@zercade-dev/narn-shared';
import { keyFacts } from './key-facts.js';
import { defaultKeyNow } from './key-names.js';
import { keyInUse, PROVIDER_KEYS, type KeyUser } from './provider-keys.js';
import { useModuleNamesStore } from '../stores/module-names-store.js';
import { makeSimpleRule } from './routing-mode.js';

export { keyInUse, providerKeyFor, providerOfKey, type KeyUser } from './provider-keys.js';

/** The key that each instance names, for those that name one. */
export type LinkedKeys = Readonly<Record<string, string>>;

/** Vault keys of the providers Freeway can use for free. */
export const FREE_KEYS = [
  'GOOGLE_API_KEY',
  'GROQ_API_KEY',
  'OPENROUTER_API_KEY',
  'DEEPL_API_KEY',
] as const;

export const GOOGLE_KEY_URL = 'https://aistudio.google.com/apikey';

/** Where each offered provider's API keys are made. */
const PROVIDER_KEY_URLS: Readonly<Record<string, string>> = {
  google: GOOGLE_KEY_URL,
  groq: 'https://console.groq.com/keys',
  openrouter: 'https://openrouter.ai/keys',
  deepl: 'https://www.deepl.com/your-account/keys',
  anthropic: 'https://console.anthropic.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  deepseek: 'https://platform.deepseek.com/api_keys',
  copilot: 'https://github.com/settings/tokens',
};

/** The page where `moduleId`'s provider makes API keys; Google's when unknown. */
export function providerKeyUrl(moduleId: string): string {
  return PROVIDER_KEY_URLS[moduleId.split(':')[0]] ?? GOOGLE_KEY_URL;
}

/** Providers that work from an API key alone and have no instance layer. */
const NON_INSTANCEABLE = new Set(['deepl']);

/**
 * Providers offered under "Use my own provider" (key alone is enough). Those
 * with a free tier come first, in the order the guide prefers them.
 */
const KEY_ONLY_PROVIDERS = [
  'google',
  'groq',
  'openrouter',
  'deepl',
  'anthropic',
  'openai',
  'deepseek',
] as const;

/**
 * Vault keys that unlock an AI model (DeepL translates but cannot generate
 * glossaries or review text), for features that need one whatever the mode.
 */
export function isAiProviderKey(key: string): boolean {
  return Object.values(PROVIDER_KEYS).includes(key) && key !== PROVIDER_KEYS.deepl;
}

/**
 * Whether one of `keys` unlocks an AI model: the one that a provider runs on, or one of
 * its other instances. `moduleIds` are those of the module list.
 */
export function hasAiKey(
  keys: readonly string[],
  linkedKeys: LinkedKeys = {},
  moduleIds: readonly string[] = [],
): boolean {
  const ids = [...Object.keys(PROVIDER_KEYS), ...Object.keys(linkedKeys), ...moduleIds];
  return ids.some((id) => {
    const defaultKey = PROVIDER_KEYS[id.split(':')[0]];
    if (defaultKey === undefined || !isAiProviderKey(defaultKey)) return false;
    const key = runningKey(id, linkedKeys, keys);
    return key !== undefined && keys.includes(key);
  });
}

/** Base ids offered under "Use my own provider"; GitHub Copilot is local-only. */
export function ownProviderChoices(cloud: boolean): readonly string[] {
  return cloud ? KEY_ONLY_PROVIDERS : [...KEY_ONLY_PROVIDERS, 'copilot'];
}

/** Free keys in the order the guide prefers them, with the provider each one unlocks. */
export const FREE_KEY_PROVIDERS: ReadonlyArray<{ key: (typeof FREE_KEYS)[number]; base: string }> =
  [
    { key: 'GOOGLE_API_KEY', base: 'google' },
    { key: 'GROQ_API_KEY', base: 'groq' },
    { key: 'OPENROUTER_API_KEY', base: 'openrouter' },
    { key: 'DEEPL_API_KEY', base: 'deepl' },
  ];

/**
 * Display names of the offered providers, the same as their module manifests'
 * `name`, so a label never falls back to a raw id while the module list loads.
 * Product names: not translated.
 */
const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  anthropic: 'Claude',
  openai: 'OpenAI',
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
  groq: 'Groq',
  google: 'Gemini',
  deepl: 'DeepL',
  copilot: 'GitHub Copilot',
};

/** The provider's name for a base module or instance id; the base id when unknown. */
export function providerName(moduleId: string): string {
  const base = moduleId.split(':')[0];
  return PROVIDER_NAMES[base] ?? base;
}

/** Providers billed per use to the person's own account. */
const PAID_PROVIDERS = new Set(['anthropic', 'openai', 'deepseek', 'copilot']);

/**
 * A key of a provider with free keys that is billed, so NARN Freeway can't use it.
 * Never true for OpenRouter, where Freeway only uses models that cost nothing with
 * any key. Whether one's own provider costs money is {@link isPaidProvider}.
 */
export function isBilledKey(key: string, keyInfo: KeyInfoMap): boolean {
  const { base, freeWithAnyKey } = keyFacts(key);
  if (base === undefined || !isFreeKeyProvider(base) || freeWithAnyKey) return false;
  return keyInfo[key]?.tier === 'billed';
}

/** Whether the module list was read and doesn't have `id`. */
function isNotThere(id: string): boolean {
  const { names } = useModuleNamesStore.getState();
  return Object.keys(names).length > 0 && !(id in names);
}

/** The instance that somebody chose for NARN Freeway, for those providers that have one. */
export type FreewayChoices = Readonly<Record<string, string>>;

/**
 * The key that NARN Freeway uses at a provider with free keys, also if that isn't there:
 * the one of the chosen instance, or on "Automatic" the one of the default instance. If
 * it is missing or billed, Freeway leaves the provider out, and also if the chosen
 * instance is gone: then there is no key.
 */
export function freewayKey(
  base: string,
  keys: readonly string[],
  linkedKeys: LinkedKeys = {},
  choices: FreewayChoices = {},
): string | undefined {
  const chosen = choices[base];
  if (chosen !== undefined && isNotThere(chosen)) return undefined;
  return runningKey(chosen ?? base, linkedKeys, keys);
}

/**
 * The saved keys that NARN Freeway can use, with their providers. One without a mark
 * counts. A billed one is no use to it.
 */
export function usableFreeKeys(
  keys: readonly string[],
  keyInfo: KeyInfoMap,
  linkedKeys: LinkedKeys = {},
  choices: FreewayChoices = {},
): { key: string; base: string }[] {
  return FREE_KEY_PROVIDERS.flatMap(({ base }) => {
    const key = freewayKey(base, keys, linkedKeys, choices);
    return key !== undefined && keys.includes(key) && !isBilledKey(key, keyInfo)
      ? [{ key, base }]
      : [];
  });
}

/**
 * Whether translating with this provider on its own, without Freeway, costs the
 * person money, as far as is known. It goes by the key that the instance runs on,
 * also if that has no mark.
 */
export function isPaidProvider(
  module: KeyUser,
  keyInfo: KeyInfoMap = {},
  keys: readonly string[] = [],
): boolean {
  if (PAID_PROVIDERS.has(module.id.split(':')[0])) return true;
  const key = keyInUse(module, keys);
  return key !== undefined && keyInfo[key]?.tier === 'billed';
}

/** Whether this provider is one of the free-key providers NARN Freeway pools. */
export function isFreeKeyProvider(moduleId: string): boolean {
  const base = moduleId.split(':')[0];
  return FREE_KEY_PROVIDERS.some((p) => p.base === base);
}

/**
 * The first offered provider whose key is in `keys` and costs money, for a vault
 * that holds such a key and none that Freeway can use. A provider with free keys
 * only counts if Freeway can't use its key: any other already makes it usable.
 *
 * `routed` is the own provider the project already routes to (a module id),
 * if any. It is the only one offered, so the guide never offers to replace
 * it: its base when its key is saved, else nothing.
 *
 * `linkedKeys` says which instance names which key. While nobody knows, none is found.
 */
export function foundOwnProviderKey(
  keys: readonly string[],
  keyInfo: KeyInfoMap,
  cloud: boolean,
  routed: string | null | undefined,
  linkedKeys: LinkedKeys | undefined,
): string | null {
  const savedKeyOf = (moduleId: string) => {
    const key = runningKey(moduleId, linkedKeys, keys);
    return key !== undefined && keys.includes(key) ? key : undefined;
  };
  if (routed) return savedKeyOf(routed) === undefined ? null : routed.split(':')[0];
  return (
    ownProviderChoices(cloud).find((base) => {
      const key = savedKeyOf(base);
      if (key === undefined) return false;
      return !isFreeKeyProvider(base) || isBilledKey(key, keyInfo);
    }) ?? null
  );
}

/**
 * The id `enableProvider(base)` returns, known without asking the server:
 * `<base>:default`, or the bare id for a module with no instance layer.
 */
export function providerInstanceId(baseModuleId: string): string {
  return NON_INSTANCEABLE.has(baseModuleId) ? baseModuleId : `${baseModuleId}:default`;
}

/**
 * The module `moduleId` with the key it names, to ask for the key it runs on. A
 * provider stands for its default instance, which is the one that translates then.
 */
export function keyUserFor(moduleId: string, linkedKeys: LinkedKeys): KeyUser {
  const defaultId = providerInstanceId(moduleId.split(':')[0]);
  const id = moduleId.includes(':') ? moduleId : defaultId;
  // Or `enableProvider` would put it on another key than the one this was asked for.
  const isNew = id === defaultId && isNotThere(id);
  return { id, linkedKey: linkedKeys[id], ...(isNew && { isNew }) };
}

/**
 * The key that a module runs on with these `keys`, also if that isn't there.
 * `undefined` also as long as nobody knows which instance names which key.
 */
export function runningKey(
  moduleId: string,
  linkedKeys: LinkedKeys | undefined,
  keys: readonly string[],
): string | undefined {
  return linkedKeys && keyInUse(keyUserFor(moduleId, linkedKeys), keys);
}

interface GlobalConfigDoc {
  moduleConfigs?: Record<string, { enabled?: boolean | null; config?: Record<string, unknown> }>;
}

/**
 * Enable a base module's `default` instance globally (what the Global Config
 * "Enable a module" picker does), so Freeway or a routing rule can use it.
 * Idempotent: an existing instance (409) is reused with its stored config
 * untouched, and one that is already enabled is left alone. Non-instanceable
 * modules (deepl) are enabled directly.
 *
 * Returns the id to route to, or `null` when the stored entry says
 * `enabled: false`: the person switched the provider off, and that is theirs
 * to undo. An entry that is absent, or was never given an `enabled` value, has
 * not been decided and is enabled.
 *
 * `keys` are those in the vault, to put a new instance on the default one. Leave
 * them out if nobody knows them: it then runs on whatever key it finds.
 */
/**
 * Base modules whose enabled state was checked with the server since the page
 * loaded (by the guide's setup or by a provider choice). Once per load is
 * enough to recover a config that was reset or restored: a reload checks again.
 */
const checkedThisLoad = new Set<string>();

/** Whether `base` was already checked with the server in this page load. */
export function providerCheckedThisLoad(base: string): boolean {
  return checkedThisLoad.has(base);
}

/** Record that `base` was checked (or is being checked) in this page load. */
export function markProviderChecked(base: string): void {
  checkedThisLoad.add(base);
}

/** For tests: forget the checks (a page load). */
export function resetProviderChecks(): void {
  checkedThisLoad.clear();
}

export async function enableProvider(
  baseModuleId: string,
  keys?: readonly string[],
): Promise<string | null> {
  const instanceable = !NON_INSTANCEABLE.has(baseModuleId);
  const id = providerInstanceId(baseModuleId);
  let config: Record<string, unknown> = {};
  let existed = !instanceable;
  const defaultKey = PROVIDER_KEYS[baseModuleId];
  const vaultKey =
    keys &&
    defaultKey &&
    defaultKeyNow(
      { id: baseModuleId, name: providerName(baseModuleId), vaultKey: defaultKey },
      keys,
    );
  if (instanceable) {
    try {
      await apiRequest('/global-config/instances', {
        method: 'POST',
        body: JSON.stringify({ baseModuleId, slug: 'default', vaultKey }),
      });
      if (vaultKey) useModuleNamesStore.getState().noteLink(id, vaultKey);
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409)) throw err;
      existed = true;
    }
  }
  if (existed) {
    // PUT replaces `config`, so carry over whatever is already stored.
    const doc = await apiRequest<GlobalConfigDoc>('/global-config');
    const current = doc.moduleConfigs?.[id];
    if (current?.enabled === true) return id;
    if (current?.enabled === false) return null;
    config = current?.config ?? {};
  } else {
    // Brand-new instance: same first-enable default as the Global Config flow.
    const effort = await resolveDefaultReasoningEffort(id);
    if (effort) config.reasoningEffort = effort;
  }
  await apiRequest(`/global-config/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ enabled: true, config }),
  });
  return id;
}

/**
 * Write the single catch-all rule for `instanceId` on a project: the same
 * document the Routing tab's simple selector saves. `doc` is that document
 * already built from the project's own (keeping rules Simple set aside);
 * without it the project gets one group holding the rule.
 */
export async function applySimpleRule(
  projectId: string,
  instanceId: string,
  doc?: { rules: RoutingRule[]; groups: RoutingRuleGroup[]; activeGroupId: string },
): Promise<void> {
  const rule = makeSimpleRule(instanceId);
  const groupId = 'default-group';
  const body = doc ?? {
    rules: [rule],
    groups: [{ id: groupId, name: 'Default Group', rules: [rule] }],
    activeGroupId: groupId,
  };
  await apiRequest(`/projects/${projectId}/routing-rules`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}
