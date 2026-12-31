/** Which vault key belongs to which provider. */
import { instanceKey } from '@zercade-dev/narn-shared';

/**
 * Vault key each offered provider reads. Mirrors the module manifests'
 * `requiredEnvVars`, so the guide can tell whether a chosen provider is usable
 * without waiting for the module list.
 */
export const PROVIDER_KEYS: Readonly<Record<string, string>> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  groq: 'GROQ_API_KEY',
  google: 'GOOGLE_API_KEY',
  deepl: 'DEEPL_API_KEY',
  copilot: 'GITHUB_TOKEN',
};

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

/** The vault key behind a base module or instance id (`openai`, `openai:default`), if known. */
export function providerKeyFor(moduleId: string): string | undefined {
  return PROVIDER_KEYS[moduleId.split(':')[0]];
}

/** A module or an instance, as `/api/modules` lists it. */
export interface KeyUser {
  id: string;
  /** The key somebody picked for the instance. It then runs on no other. */
  linkedKey?: string;
  /** It isn't there yet. It gets the default key then, and not an older one with its ID. */
  isNew?: boolean;
}

/**
 * The vault key that a module runs on with these `keys`, also if that isn't there:
 * the one it names, or else the one with its own ID, or else the provider's `defaultKey`.
 */
export function keyOfModule(
  { id, linkedKey, isNew }: KeyUser,
  defaultKey: string,
  keys: readonly string[],
): string {
  const { vaultKey, only } = instanceKey({ instanceId: id, vaultKey: linkedKey }, defaultKey);
  if (only) return vaultKey;
  const isDefaultFirst = isNew && keys.includes(defaultKey);
  return keys.includes(vaultKey) && !isDefaultFirst ? vaultKey : defaultKey;
}

/** {@link keyOfModule} for an offered provider, whose default key the app knows. */
export function keyInUse(module: KeyUser, keys: readonly string[]): string | undefined {
  const defaultKey = providerKeyFor(module.id);
  return defaultKey === undefined ? module.linkedKey : keyOfModule(module, defaultKey, keys);
}

/**
 * Whether a module may be fine without any key, as a model on somebody's own computer
 * is. Nobody may be told then that its key is missing. One that somebody picked counts.
 */
export function mayNeedNoKey({ id, linkedKey }: KeyUser): boolean {
  return linkedKey === undefined && id.split(':')[0] === 'generic-ai';
}

/** The offered provider that reads `vaultKey`, also for the key of an instance (`OPENAI_API_KEY__WORK`). */
export function providerOfKey(vaultKey: string): string | undefined {
  const [baseKey] = vaultKey.split('__');
  return Object.keys(PROVIDER_KEYS).find((base) => PROVIDER_KEYS[base] === baseKey);
}
