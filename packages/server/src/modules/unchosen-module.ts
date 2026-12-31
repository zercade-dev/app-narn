import {
  DEFAULT_INSTANCE_SLUG,
  buildModuleInstanceId,
  type ModuleInstance,
} from '@zercade-dev/narn-shared';

const defaultInstanceOf = (id: string): string => buildModuleInstanceId(id, DEFAULT_INSTANCE_SLUG);

/**
 * What may be picked where nobody chose a module: {@link withoutReplacedProviders},
 * and without the instances that NARN made for Freeway. The key of such an instance
 * is for Freeway only. Freeway itself doesn't ask here, and whoever names the
 * instance still gets it.
 */
export function pickableUnasked<T extends { id: string }>(
  candidates: readonly T[],
  factsOf: (
    id: string,
  ) => { linkedKey?: string; madeFor?: ModuleInstance['madeFor'] } | null | undefined,
): T[] {
  return withoutReplacedProviders(candidates, (id) => factsOf(id)?.linkedKey !== undefined).filter(
    ({ id }) => factsOf(id)?.madeFor === undefined,
  );
}

/**
 * `candidates` without the providers whose default instance names a key. The switch
 * of a provider itself can still be on in old workspaces, and it always runs on the
 * default key. Once somebody has picked another one, nothing may go on with that key
 * unasked, not even while the picked key is missing or its instance is off.
 *
 * Whoever names the provider itself, in a routing rule for example, still gets it.
 * For what a project has saved see {@link savedModuleNow}.
 */
export function withoutReplacedProviders<T extends { id: string }>(
  candidates: readonly T[],
  namesKey: (instanceId: string) => boolean,
): T[] {
  // The ID of an instance leads to one that can't exist, so instances stay.
  return candidates.filter(({ id }) => !namesKey(defaultInstanceOf(id)));
}

/**
 * The module that a saved choice stands for. Saved can also be what a run once
 * picked itself, and the data doesn't tell. So a provider whose default instance
 * names a key counts as that instance, or work would go on with the default key.
 */
export function savedModuleNow(savedId: string, namesKey: (instanceId: string) => boolean): string {
  const defaultId = defaultInstanceOf(savedId);
  return namesKey(defaultId) ? defaultId : savedId;
}
