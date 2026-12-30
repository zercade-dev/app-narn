/** What an API key may do besides reading. */
export const API_KEY_PERMISSIONS = ['translate', 'review', 'context', 'manage'] as const;
export type ApiKeyPermission = (typeof API_KEY_PERMISSIONS)[number];

export const API_KEY_MIN_HOURS = 24;
export const API_KEY_MAX_HOURS = 24 * 366;
export const API_KEY_DEFAULT_HOURS = 24 * 90;
/** Keys that haven't expired, per person. */
export const MAX_ACTIVE_API_KEYS = 20;
export const API_KEY_NAME_MAX_LENGTH = 60;

/** An API key as its owner sees it. Never carries the key or its hash. */
export interface ApiKeySummary {
  id: string;
  name: string;
  /** Last characters of the key. */
  hint: string;
  permissions: ApiKeyPermission[];
  /** `null` means every project the owner can open. */
  projectIds: string[] | null;
  /** ISO dates. */
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

export interface CreateApiKeyRequest {
  name: string;
  permissions: ApiKeyPermission[];
  projectIds: string[] | null;
  expiresInHours: number;
}

/** Moves the end of a key to this many hours from now. */
export type ExtendApiKeyRequest = Pick<CreateApiKeyRequest, 'expiresInHours'>;

/** The only answer that ever contains the key itself. */
export interface CreateApiKeyResponse {
  key: string;
  apiKey: ApiKeySummary;
}
