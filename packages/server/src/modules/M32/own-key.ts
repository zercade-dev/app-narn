/**
 * The key that only Freeway uses: a further key of the provider, on an instance
 * that NARN makes for it (`madeFor`) and that is chosen for Freeway.
 */
import { buildModuleInstanceId, type ModuleInstance } from '@zercade-dev/narn-shared';
import { getGlobalConfigStore } from '../../storage/registry.js';
import { addInstance, changeInstances, linkInstanceKey, removeInstance } from '../instance-keys.js';
import { moduleRegistry } from '../M6-module-registry.js';

/** Also the name of the key. It isn't translated. */
const DISPLAY_NAME = 'NARN Freeway';
const SLUG = 'freeway';

function freeInstanceId(baseModuleId: string, taken: readonly ModuleInstance[]): string {
  const ids = new Set(taken.map((i) => i.instanceId));
  let instanceId = buildModuleInstanceId(baseModuleId, SLUG);
  for (let n = 2; ids.has(instanceId); n++) {
    instanceId = buildModuleInstanceId(baseModuleId, `${SLUG}-${n}`);
  }
  return instanceId;
}

/**
 * Has Freeway use this key and no other one of the provider. Returns the ID of
 * the instance, or nothing if somebody chose an instance of their own.
 *
 * The choice comes last. If a step fails before it, Freeway goes on as it did:
 * an instance nobody chose isn't used while it runs on a key of its own. If the
 * instance was chosen already, Freeway uses it with the old key or the new one,
 * or leaves the provider out. Another call completes it in any case.
 */
export function setFreewayOwnKey(
  baseModuleId: string,
  vaultKey: string,
): Promise<string | undefined> {
  return changeInstances(async () => {
    const store = getGlobalConfigStore();
    const all = await store.listModuleInstances();
    const ofProvider = all.filter((i) => i.baseModuleId === baseModuleId);
    const chosenId = (await store.getSettings()).freewayInstanceOverrides?.[baseModuleId];
    const chosen = ofProvider.find((i) => i.instanceId === chosenId);
    if (chosen && chosen.madeFor !== 'freeway') return undefined;

    const made = chosen ?? ofProvider.find((i) => i.madeFor === 'freeway');
    const instanceId = made?.instanceId ?? freeInstanceId(baseModuleId, all);
    if (made) {
      const linked = await linkInstanceKey(made, vaultKey);
      // A call that broke off can have stored it without registering it.
      if (!moduleRegistry.getModule(instanceId)) moduleRegistry.registerInstance(linked);
    } else {
      await addInstance({
        instanceId,
        baseModuleId,
        displayName: DISPLAY_NAME,
        vaultKey,
        madeFor: 'freeway',
      });
    }

    const entry = (await store.load()).moduleConfigs[instanceId];
    if (entry?.enabled !== true || entry.active === false) {
      const config = entry?.config ?? {};
      await store.updateModule(instanceId, { enabled: true, active: true, config });
    }

    if (chosen === undefined) {
      const { freewayInstanceOverrides } = await store.getSettings();
      await store.updateSettings({
        freewayInstanceOverrides: { ...freewayInstanceOverrides, [baseModuleId]: instanceId },
      });
    }
    return instanceId;
  });
}

/**
 * Removes the instance made for Freeway. The store takes the choice away with it
 * in one step, so Freeway is on Automatic afterwards, or as before if it fails.
 */
export function removeFreewayOwnKey(baseModuleId: string): Promise<void> {
  return changeInstances(async () => {
    const instances = await getGlobalConfigStore().listModuleInstances();
    for (const { instanceId, madeFor, baseModuleId: base } of instances) {
      if (madeFor === 'freeway' && base === baseModuleId) await removeInstance(instanceId);
    }
  });
}
