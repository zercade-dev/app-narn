import type { ApiKeyPermission } from '@zercade-dev/narn-shared';

/** What a key can allow besides reading, in the order people see it. */
export const PERMISSIONS: readonly ApiKeyPermission[] = [
  'translate',
  'context',
  'manage',
  'review',
];

/**
 * The permissions after a click on one of them. Approving comes with translating, because a
 * copy has no languages to work in without that.
 */
export function togglePermission(
  permissions: readonly ApiKeyPermission[],
  clicked: ApiKeyPermission,
): ApiKeyPermission[] {
  const next = new Set(permissions);
  if (!next.delete(clicked)) next.add(clicked);
  else if (clicked === 'translate') next.delete('review');
  if (next.has('review')) next.add('translate');
  return PERMISSIONS.filter((one) => next.has(one));
}
