/** How a NARN on somebody's computer is connected to the web version, and its copies of projects there. */
import type { SettleConflictsRequest, WebConflict, WebState } from '@zercade-dev/narn-shared';
import { apiRequest } from '../hooks/use-api.js';

/** Fetching a large project takes a while. */
const FETCH_MS = 5 * 60_000;
/** More conflicts go in several requests, because the server only takes so much at once. */
const SETTLED_AT_ONCE = 500;

/** With `ask`, NARN first asks the web version about the key and its projects. */
export const readWebState = (ask: boolean): Promise<WebState> =>
  apiRequest(`/web-connection${ask ? '?ask' : ''}`);

export const connectToWeb = (link: string): Promise<WebState> =>
  apiRequest('/web-connection', { method: 'PUT', body: JSON.stringify({ link }) });

/** The copies stay. */
export const disconnectFromWeb = (): Promise<void> =>
  apiRequest('/web-connection', { method: 'DELETE' });

/** Makes a copy of a project of the web version. */
export const fetchWebProject = (webId: string): Promise<{ projectId: string }> =>
  apiRequest('/web-connection/copies', {
    method: 'POST',
    body: JSON.stringify({ webId }),
    timeout: FETCH_MS,
  });

export const syncCopy = (projectId: string): Promise<WebState> =>
  apiRequest(`/web-connection/copies/${projectId}/sync`, { method: 'POST', timeout: FETCH_MS });

/** Deletes a copy, or with `keep` makes it a project like any other. */
export const releaseCopy = (projectId: string, { keep }: { keep: boolean }): Promise<void> =>
  apiRequest(`/web-connection/copies/${projectId}${keep ? '?keep' : ''}`, { method: 'DELETE' });

export async function listConflicts(projectId: string): Promise<WebConflict[]> {
  const { conflicts } = await apiRequest<{ conflicts: WebConflict[] }>(
    `/web-connection/copies/${projectId}/conflicts`,
  );
  return conflicts;
}

/** Answers how many it settled. The others have another text in the web version by now. */
export async function settleConflicts(
  projectId: string,
  decisions: SettleConflictsRequest['decisions'],
): Promise<number> {
  let count = 0;
  for (let i = 0; i < decisions.length; i += SETTLED_AT_ONCE) {
    const request = { decisions: decisions.slice(i, i + SETTLED_AT_ONCE) };
    const { settled } = await apiRequest<{ settled: number }>(
      `/web-connection/copies/${projectId}/conflicts`,
      { method: 'POST', body: JSON.stringify(request satisfies SettleConflictsRequest) },
    );
    count += settled;
  }
  return count;
}
