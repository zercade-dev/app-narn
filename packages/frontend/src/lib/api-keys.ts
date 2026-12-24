/** The NARN API keys a person makes for their agents (`/api/api-keys`). */
import type {
  ApiKeySummary,
  CreateApiKeyRequest,
  CreateApiKeyResponse,
  ExtendApiKeyRequest,
} from '@zercade-dev/narn-shared';
import { ApiError, apiRequest } from '../hooks/use-api.js';

/** Newest first, with the ones that are over. */
export async function listApiKeys(): Promise<ApiKeySummary[]> {
  const { keys } = await apiRequest<{ keys: ApiKeySummary[] }>('/api-keys');
  return keys;
}

/** The answer is the only place where the key itself appears. */
export function createApiKey(wanted: CreateApiKeyRequest): Promise<CreateApiKeyResponse> {
  return apiRequest('/api-keys', { method: 'POST', body: JSON.stringify(wanted) });
}

/** Counted from now. Also brings back a key that is over. */
export async function extendApiKey(id: string, end: ExtendApiKeyRequest): Promise<void> {
  await apiRequest(`/api-keys/${id}`, { method: 'PATCH', body: JSON.stringify(end) });
}

/** Also fine when the key is gone already, deleted in another tab for example. */
export async function deleteApiKey(id: string): Promise<void> {
  try {
    await apiRequest(`/api-keys/${id}`, { method: 'DELETE' });
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) throw err;
  }
}
