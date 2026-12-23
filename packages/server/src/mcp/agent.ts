import type { ApiKeyPermission } from '@zercade-dev/narn-shared';

/** Who is calling: one API key and the person it belongs to. */
export interface AgentContext {
  userId: string;
  keyId: string;
  keyName: string;
  permissions: ReadonlySet<ApiKeyPermission>;
  /** `null` means every project of the person. */
  projectIds: ReadonlySet<string> | null;
}
