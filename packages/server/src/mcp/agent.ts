import type { ApiKeyPermission } from '@zercade-dev/narn-shared';

/** Whose agent is calling, and what it may do. */
export interface AgentContext {
  userId: string;
  /** What the agent has read and the runs of its texts are kept by this. */
  id: string;
  /** The name of its NARN API key. The agent on this computer needs none. */
  name?: string;
  permissions: ReadonlySet<ApiKeyPermission>;
  /** `null` means every project of the person. */
  projectIds: ReadonlySet<string> | null;
  /** Address of NARN as people open it, such as `https://narn.example`. For links in answers. */
  origin: string;
}
