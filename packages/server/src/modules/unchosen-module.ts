import { DEFAULT_INSTANCE_SLUG, buildModuleInstanceId } from '@zercade-dev/narn-shared';

/**
 * What may be picked where nobody chose a module: `candidates` without the
 * providers whose default instance names a key. The switch of a provider itself
 * can still be on in old workspaces, and it always runs on the default key. Once
 * somebody has picked another one, nothing may go on with that key unasked, not
 * even while the picked key is missing or its instance is off.
 *
 * Whoever names the provider itself, in a routing rule for example, still gets it.
 */
export function withoutReplacedProviders<T extends { id: string }>(
  candidates: readonly T[],
  namesKey: (instanceId: string) => boolean,
): T[] {
  // The ID of an instance leads to one that can't exist, so instances stay.
  return candidates.filter(({ id }) => !namesKey(buildModuleInstanceId(id, DEFAULT_INSTANCE_SLUG)));
}
