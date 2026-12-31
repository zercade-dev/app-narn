/**
 * How the key of an instance changes: the instance names it (`vaultKey`), and
 * the store, the registry that runs go by, and Freeway's notes have to agree on it.
 */
import { isDeepStrictEqual } from 'node:util';
import {
  freeTierProvider,
  instanceKey,
  isKeyOf,
  type ModuleInstance,
} from '@zercade-dev/narn-shared';
import { getFreewayLedgerStore, getGlobalConfigStore } from '../storage/registry.js';
import { InstancesUnavailableError, ModuleNotFoundError } from '../types/errors.js';
import { requireTenant } from '../storage/pg/tenant-context.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';
import { forgetModels } from '../utils/models-cache-dir.js';
import { logger } from './M15-console-logger.js';
import { moduleRegistry } from './M6-module-registry.js';
import { freewayCredentialKey, loadEnvVarLookup } from './M32/bucket-source.js';

/**
 * How long a change waits for the one before it. That one can hang with a dead
 * connection to the database, and it keeps the lock then: what it still does must
 * not mix with a later change.
 */
export const CHANGE_WAIT = {
  ms: 30_000,
  error: () => new InstancesUnavailableError(new Error('another change takes too long')),
};

const changes = new KeyedAsyncLock(undefined, CHANGE_WAIT);

/**
 * One change at a time to the instances of a tenant and to the settings that say
 * which of them Freeway uses. Not to be nested.
 */
export function changeInstances<T>(change: () => Promise<T>): Promise<T> {
  return changes.withLock(requireTenant().userId, async () => {
    await followStore();
    return change();
  });
}

/**
 * Makes the registry agree with the store. If the connection broke right after a
 * change was committed, nobody here knows of it until the next change begins.
 */
async function followStore(): Promise<void> {
  const { moduleInstances: stored = [] } = await getGlobalConfigStore().reload();
  const known = new Map(moduleRegistry.listInstances().map((i) => [i.instanceId, i]));
  for (const instance of stored) {
    const { instanceId, baseModuleId } = instance;
    const isLoaded = moduleRegistry.getMetadata(baseModuleId) !== undefined;
    if (isLoaded && !isDeepStrictEqual(known.get(instanceId), instance)) {
      moduleRegistry.registerInstance(instance);
    }
    known.delete(instanceId);
  }
  for (const instanceId of known.keys()) moduleRegistry.unregisterInstance(instanceId);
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

/** With another key a provider can have other models. The change counts also if this fails. */
async function askForModelsAgain({ instanceId }: ModuleInstance): Promise<void> {
  try {
    // What ends up in a file path is the registry's own string, not that of the request.
    const registeredId = moduleRegistry.listModuleIds().find((id) => id === instanceId);
    if (registeredId !== undefined) await forgetModels(requireTenant().userId, registeredId);
  } catch (err) {
    logger.warn(`Failed to drop the models cache for ${instanceId}: ${String(err)}`);
  }
}

/** With the note Freeway would leave out an instance whose key is another one now. */
async function forgetRejection({ instanceId, baseModuleId }: ModuleInstance): Promise<void> {
  if (!freeTierProvider(baseModuleId)) return;
  await getFreewayLedgerStore().setDisabled(freewayCredentialKey(instanceId), null);
}

/**
 * Inside of {@link changeInstances}. The note and the list of models can be those
 * of a deleted instance with this ID.
 */
export async function addInstance(instance: ModuleInstance): Promise<void> {
  await forgetRejection(instance);
  await getGlobalConfigStore().addModuleInstance(instance);
  moduleRegistry.registerInstance(instance);
  await askForModelsAgain(instance);
}

async function nameKey(instanceId: string, vaultKey: string): Promise<boolean> {
  const isThere = await getGlobalConfigStore().setInstanceKey(instanceId, vaultKey);
  if (isThere) moduleRegistry.setInstanceKey(instanceId, vaultKey);
  return isThere;
}

/**
 * Gives an instance another key, inside of {@link changeInstances}. It clears the
 * note also if the instance names that key already, so that a second call completes
 * one that broke off.
 */
export async function linkInstanceKey(
  instance: ModuleInstance,
  vaultKey: string,
): Promise<ModuleInstance> {
  const isThere = await nameKey(instance.instanceId, vaultKey);
  if (!isThere) throw new ModuleNotFoundError(instance.instanceId);
  await askForModelsAgain(instance);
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
 * Has every instance that runs on one of `removedKeys` without naming it name it.
 * Otherwise it would go on with the default key, which could be billed. No other
 * instance is touched: naming a key also moves the work of a saved bare provider
 * to its default instance, and saving some other key is no reason for that.
 *
 * `removedKeys` are the names of the keys that are about to be removed from the
 * vault, without those that hold no value. Whoever removes keys calls this first
 * and doesn't remove them if it fails.
 */
export async function pinInstanceKeys(removedKeys: readonly string[]): Promise<void> {
  if (removedKeys.length === 0) return;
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
      if (removedKeys.includes(vaultKey)) await nameKey(instance.instanceId, vaultKey);
    }
  });
}
