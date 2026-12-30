import {
  extractNarnKey,
  parseNarnKey,
  type WebCopyState,
  type WebProblem,
  type WebState,
} from '@zercade-dev/narn-shared';
import { getWebCopyStore } from '../../storage/registry.js';
import type { WebConnection, WebCopy } from '../../storage/types.js';
import type { KeyInfo } from '../protocol.js';
import { WebClient, WebError } from './client.js';
import { isSyncing, problemOf, resumeCopies } from './engine.js';

/** Why a text can't be the link to a web version. */
export type LinkProblem = 'not-a-link' | 'not-encrypted';

export class LinkError extends Error {
  readonly statusCode = 400;

  constructor(readonly problem: LinkProblem) {
    super(
      problem === 'not-a-link'
        ? 'This is not a link from the web version of NARN'
        : 'The link has to start with https://',
    );
  }
}

/** Without encryption only another NARN on this computer can be meant. */
const isSafe = ({ protocol, hostname }: URL) =>
  protocol === 'https:' ||
  (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname));

/** Reads the link the web version shows with a new NARN API key: its address, `#` and the key. */
function readLink(link: string): Pick<WebConnection, 'address' | 'key'> {
  const url = URL.parse(link.trim());
  const key = url && extractNarnKey(url.hash);
  const parsed = key ? parseNarnKey(key) : undefined;
  if (!url || !key || !parsed?.ok || parsed.key.kind !== 'api') {
    throw new LinkError('not-a-link');
  }
  if (!isSafe(url)) throw new LinkError('not-encrypted');
  return { address: url.origin, key };
}

/**
 * Connects this NARN to the web version a link leads to, instead of the one before.
 * Throws a {@link LinkError}, or a {@link WebError} if the web version refuses the key.
 */
export async function connectToWeb(link: string): Promise<WebConnection> {
  const target = readLink(link);
  const info = await new WebClient(target).readInfo();
  const connection = { ...target, info };
  await getWebCopyStore().saveConnection(connection);
  await resumeCopies();
  return connection;
}

/** What the web version says now about the key, or said last if it can't be asked. */
export async function checkConnection(): Promise<
  { connection: WebConnection; problem?: WebProblem } | undefined
> {
  const store = getWebCopyStore();
  const connection = await store.getConnection();
  if (!connection) return undefined;
  try {
    const info = await new WebClient(connection).readInfo();
    await store.updateInfo(connection.key, info);
    // The person may have extended the key in the web version, or let it open more projects.
    const open = new Set(info.projects.map(({ id }) => id));
    await resumeCopies(
      ({ address, webId }, stopped) =>
        address === connection.address &&
        (stopped === 'key-refused' || stopped === 'project-not-found') &&
        open.has(webId),
    );
    return { connection: { ...connection, info } };
  } catch (error) {
    if (!(error instanceof WebError)) throw error;
    return { connection, problem: error.problem };
  }
}

export type WebProject = KeyInfo['projects'][number];

/** The projects the key of a connection opens and this NARN has no copy of. */
export async function projectsWithoutCopy({ address, info }: WebConnection): Promise<WebProject[]> {
  const copies = await getWebCopyStore().listCopies();
  const copied = new Set(copies.filter((one) => one.address === address).map((one) => one.webId));
  return info.projects.filter(({ id }) => !copied.has(id));
}

/** Where people find a project of the web version. */
export const linkTo = ({ address, webId }: WebCopy, page = ''): string =>
  `${address}/${page}?project=${encodeURIComponent(webId)}`;

/** The connection and the copies for the pages of the app. `ask` first asks the web version. */
export async function readWebState({ ask }: { ask: boolean }): Promise<WebState> {
  const store = getWebCopyStore();
  const stored = async () => {
    const connection = await store.getConnection();
    return connection && { connection, problem: undefined };
  };
  const found = ask ? await checkConnection() : await stored();
  const counts = await store.countTexts();
  const copies = (await store.listCopies()).map((copy): WebCopyState => {
    const { projectId, address, syncedAt } = copy;
    const { unsent = 0, setAside = 0 } = counts.get(projectId) ?? {};
    const isConnected = address === found?.connection.address;
    const problem = isConnected ? problemOf(projectId) : 'not-connected';
    return {
      projectId,
      link: linkTo(copy),
      unsent,
      conflicts: setAside,
      syncedAt,
      isSyncing: isSyncing(projectId),
      ...(problem && { problem }),
    };
  });
  if (!found) return { connection: null, copies };
  const { connection, problem } = found;
  const withoutCopy = await projectsWithoutCopy(connection);
  return {
    connection: {
      address: connection.address,
      key: connection.info.key,
      withoutCopy: withoutCopy.map(({ id, name }) => ({ id, name })),
      ...(problem && { problem }),
    },
    copies,
  };
}
