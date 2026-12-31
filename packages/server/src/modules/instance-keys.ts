/**
 * How the key of an instance changes: the instance names it (`vaultKey`), and
 * the store, the registry that runs go by, and Freeway's notes have to agree on it.
 */
import {
  freeTierProvider,
  instanceKey,
  isKeyOf,
  type ModuleInstance,
} from '@zercade-dev/narn-shared';
import { getFreewayLedgerStore, getGlobalConfigStore } from '../storage/registry.js';
import { ModuleNotFoundError } from '../types/errors.js';
import { requireTenant } from '../storage/pg/tenant-context.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';
import { moduleRegistry } from './M6-module-registry.js';
import { freewayCredentialKey, loadEnvVarLookup } from './M32/bucket-source.js';

const changes = new KeyedAsyncLock();

/**
 * One change at a time to the instances of a tenant and to the settings that say
 * which of them Freeway uses. The settings are saved as a whole, so a save that
 * began earlier could take a choice back, and Freeway would go on with the
 * default key. Not to be nested.
 */
export function changeInstances<T>(change: () => Promise<T>): Promise<T> {
  return changes.withLock(requireTenant().userId, change);
}

/** What the default key of a provider is called in the vault. */
export function defaultKeyOf(baseModuleId: string): string | undefined {
  return moduleRegistry.getMetadata(baseModuleId)?.requiredEnvVars[0];
}

/** Whether an instance of this provider may name that key. It doesn't have to be there. */
export function isKeyOfProvider(baseModuleId: string, vaultKey: string): boolean {
  const defaultKey = defaultKeyOf(baseModuleId);
  return defaultKey !== undefined && isKeyOf(defaultKey, vaultKey);
}

export const badVaultKey = (baseModuleId: string) => ({
  error: 'bad-vault-key',
  message: `Not the name of a key that can be used here: ${baseModuleId}`,
});

/** With the note Freeway would leave out an instance whose key is another one now. */
async function forgetRejection({ instanceId, baseModuleId }: ModuleInstance): Promise<void> {
  if (!freeTierProvider(baseModuleId)) return;
  await getFreewayLedgerStore().setDisabled(freewayCredentialKey(instanceId), null);
}

/** Inside of {@link changeInstances}. The note can be one of a deleted instance with this ID. */
export async function addInstance(instance: ModuleInstance): Promise<void> {
  await forgetRejection(instance);
  await getGlobalConfigStore().addModuleInstance(instance);
  moduleRegistry.registerInstance(instance);
}

async function nameKey(instanceId: string, vaultKey: string): Promise<boolean> {
  const isThere = await getGlobalConfigStore().setInstanceKey(instanceId, vaultKey);
  if (isThere) moduleRegistry.setInstanceKey(instanceId, vaultKey);
  return isThere;
}

/**
 * Gives an instance another key, inside of {@link changeInstances}. It does all
 * of it also if the instance names that key already, so that a second call
 * completes one that broke off.
 */
export async function linkInstanceKey(
  instance: ModuleInstance,
  vaultKey: string,
): Promise<ModuleInstance> {
  const isThere = await nameKey(instance.instanceId, vaultKey);
  if (!isThere) throw new ModuleNotFoundError(instance.instanceId);
  await forgetRejection(instance);
  return { ...instance, vaultKey };
}

/** Inside of {@link changeInstances}. False if there is no such instance. */
export async function removeInstance(instanceId: string): Promise<boolean> {
  const isRemoved = await getGlobalConfigStore().removeModuleInstance(instanceId);
  if (isRemoved) moduleRegistry.unregisterInstance(instanceId);
  return isRemoved;
}

/**
 * Has every instance that runs on a key of its own without naming one name it.
 * Otherwise it would go on with the default key, which could be billed, once its
 * own is removed. `keysBefore` are the names of the keys in the vault before it
 * changes, without those that hold no value.
 *
 * Whoever changes a vault calls this first and doesn't change it if this fails.
 */
export async function pinInstanceKeys(keysBefore: readonly string[]): Promise<void> {
  await changeInstances(async () => {
    const unnamed = (await getGlobalConfigStore().listModuleInstances()).filter(
      (instance) => instance.vaultKey === undefined,
    );
    if (unnamed.length === 0) return;
    const envVarFor = await loadEnvVarLookup();
    for (const instance of unnamed) {
      const envVar = envVarFor(instance.baseModuleId);
      if (envVar === undefined) continue;
      const { vaultKey } = instanceKey(instance, envVar);
      // The key stays the same, and so does a note that it was rejected.
      if (keysBefore.includes(vaultKey)) await nameKey(instance.instanceId, vaultKey);
    }
  });
}
