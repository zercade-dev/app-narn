/** The NARN API keys a person makes for the NARN on their computer (`/auth/api-keys`). */
import type {
  ApiKeySummary,
  CreateApiKeyRequest,
  CreateApiKeyResponse,
  ExtendApiKeyRequest,
} from '@zercade-dev/narn-shared';
import { ApiError, refreshSession } from '../hooks/use-api.js';
import { redirectTo } from './auth-redirect.js';

/** Not `apiRequest`: like the rest of an account, the keys need no unlocked vault. */
async function ask<T>(path = '', method = 'GET', body?: unknown, isRepeated = false): Promise<T> {
  const response = await fetch(`/auth/api-keys${path}`, {
    method,
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (response.status === 401) {
    if (!isRepeated && (await refreshSession())) return ask(path, method, body, true);
    redirectTo('/login');
  }
  if (!response.ok) throw new ApiError(response.status, `HTTP ${response.status}`);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** Newest first, with the ones that are over. */
export async function listApiKeys(): Promise<ApiKeySummary[]> {
  const { keys } = await ask<{ keys: ApiKeySummary[] }>();
  return keys;
}

/** The answer is the only place where the key itself appears. */
export function createApiKey(wanted: CreateApiKeyRequest): Promise<CreateApiKeyResponse> {
  return ask('', 'POST', wanted);
}

/** Counted from now. Also brings back a key that is over. */
export async function extendApiKey(id: string, end: ExtendApiKeyRequest): Promise<void> {
  await ask(`/${id}`, 'PATCH', end);
}

/** Also fine when the key is gone already, deleted in another tab for example. */
export async function deleteApiKey(id: string): Promise<void> {
  try {
    await ask(`/${id}`, 'DELETE');
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) throw err;
  }
}
