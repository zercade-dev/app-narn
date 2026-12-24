import type { ApiKeyPermission } from '@zercade-dev/narn-shared';

/** What a key can allow besides reading, in the order people see it. */
export const PERMISSIONS: readonly ApiKeyPermission[] = [
  'translate',
  'context',
  'manage',
  'review',
];
