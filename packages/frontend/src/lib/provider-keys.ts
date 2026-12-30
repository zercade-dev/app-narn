/** Which vault key belongs to which provider. */
import { deriveInstanceCredentialKey, parseModuleInstanceId } from '@zercade-dev/narn-shared';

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

/** The vault key behind a base module or instance id (`openai`, `openai:default`), if known. */
export function providerKeyFor(moduleId: string): string | undefined {
  return PROVIDER_KEYS[moduleId.split(':')[0]];
}

/**
 * The vault key that `moduleId` runs on with these `keys`: its own if it has one,
 * else the provider's global one, also if that isn't there either.
 */
export function keyInUse(moduleId: string, keys: readonly string[]): string | undefined {
  const globalKey = providerKeyFor(moduleId);
  const slug = parseModuleInstanceId(moduleId)?.slug;
  if (globalKey === undefined || slug === undefined) return globalKey;
  const ownKey = deriveInstanceCredentialKey(globalKey, slug);
  return keys.includes(ownKey) ? ownKey : globalKey;
}

/** The offered provider that reads `vaultKey`, also for the key of an instance (`OPENAI_API_KEY__WORK`). */
export function providerOfKey(vaultKey: string): string | undefined {
  const [baseKey] = vaultKey.split('__');
  return Object.keys(PROVIDER_KEYS).find((base) => PROVIDER_KEYS[base] === baseKey);
}
