import type { WebProblem } from '@zercade-dev/narn-shared';
import { logger } from '../../modules/M15-console-logger.js';
import { runWithTenant, requireTenant } from '../../storage/pg/tenant-context.js';
import { generateProjectId } from '../../storage/pg-project-store.js';
import { getStringStore, getWebCopyStore } from '../../storage/registry.js';
import type { WebCopy } from '../../storage/types.js';
import { ProjectNotFoundError } from '../../types/errors.js';
import { KeyedAsyncLock } from '../../utils/keyed-lock.js';
import { mayPass, WebClient, WebError } from './client.js';
import { mergeAnswer } from './merge.js';
import { collectTexts, noteSent, type Outbox } from './outbox.js';

/** The texts of a copy are sent once nothing was changed for this long, */
const QUIET_MS = 3_000;
/** and this long after the first change in any case. */
const LATEST_MS = 15_000;
/** How old a copy may be when somebody reads it, */
const FRESH_MS = 30_000;
/** and how long they wait for a newer one. */
const MAX_WAIT_MS = 5_000;
/** After a failure. The time doubles with each one. */
const FIRST_RETRY_MS = 30_000;
const LAST_RETRY_MS = 5 * 60_000;

export interface SyncResult {
  /** Texts the web version has taken. */
  sent: number;
  /** Strings that others have changed or added. */
  received: number;
}

/** What goes on with a copy. Lost on a restart. */
interface Activity {
  running?: Promise<SyncResult>;
  /** Starts after the running one, for whoever wants something in that it may have missed. */
  next?: Promise<SyncResult>;
  timer?: NodeJS.Timeout;
  /** The first change since the last sync started. */
  changedAt?: number;
  /** Something may have changed in the web version. */
  isStale: boolean;
  syncedAt: number;
  failures: number;
  /** Nothing starts by itself before this. */
  retryAt: number;
  problem?: WebProblem;
}

const activities = new Map<string, Activity>();

function activityOf(projectId: string): Activity {
  const activity = activities.get(projectId) ?? {
    isStale: true,
    syncedAt: 0,
    failures: 0,
    retryAt: 0,
  };
  activities.set(projectId, activity);
  return activity;
}

async function clientFor(address: string): Promise<WebClient> {
  const connection = await getWebCopyStore().getConnection();
  if (connection?.address !== address) throw new WebError('not-connected');
  return new WebClient(connection);
}

export async function clientOf(projectId: string): Promise<{ client: WebClient; copy: WebCopy }> {
  const copy = await getWebCopyStore().getCopy(projectId);
  if (!copy) throw new ProjectNotFoundError(projectId);
  return { client: await clientFor(copy.address), copy };
}

/** Sends everything there is to send and brings in what is new. */
async function exchangeAll(projectId: string): Promise<SyncResult> {
  const { client, copy: first } = await clientOf(projectId);
  const result: SyncResult = { sent: 0, received: 0 };
  let copy = first;
  let hasMore = true;
  let hasAskedForAll = false;
  let hasSentAgain = false;
  while (hasMore) {
    const outbox = await collectTexts(projectId);
    const { cursor: since, have } = copy;
    const all = !copy.isComplete;
    hasAskedForAll ||= all;
    await noteSent(projectId, outbox);
    const answer = await client.exchange(copy.webId, { since, all, have, texts: outbox.texts });
    const merged = await mergeAnswer(copy, outbox, answer);
    copy = merged.copy;
    result.sent += outbox.texts.length - answer.refused.length;
    result.received += merged.received;
    // Others may change things all the time, so once has to do until the next sync.
    const sendAgain: boolean = merged.canSendMore && !hasSentAgain;
    hasSentAgain ||= sendAgain;
    hasMore = outbox.hasMore || sendAgain || (!copy.isComplete && !hasAskedForAll);
  }
  return result;
}

function start(projectId: string, activity: Activity): Promise<SyncResult> {
  clearTimeout(activity.timer);
  const { isStale } = activity;
  Object.assign(activity, { changedAt: undefined, isStale: false });
  const work = async (): Promise<SyncResult> => {
    try {
      const result = await exchangeAll(projectId);
      Object.assign(activity, {
        syncedAt: Date.now(),
        failures: 0,
        retryAt: 0,
        problem: undefined,
      });
      return result;
    } catch (error) {
      if (error instanceof ProjectNotFoundError) {
        // The person has stopped syncing it meanwhile.
        forgetCopy(projectId);
      } else {
        activity.isStale ||= isStale;
        noteFailure(projectId, activity, error);
      }
      throw error;
    } finally {
      activity.running = undefined;
    }
  };
  activity.running = work();
  return activity.running;
}

function noteFailure(projectId: string, activity: Activity, error: unknown): void {
  const { problem, retryAfterMs, message } =
    error instanceof WebError ? error : new WebError('failed', String(error));
  logger.warn('sync:failed', { projectId, problem, message });
  const pause = Math.min(FIRST_RETRY_MS * 2 ** activity.failures, LAST_RETRY_MS);
  Object.assign(activity, {
    problem,
    failures: activity.failures + 1,
    retryAt: Date.now() + (retryAfterMs ?? pause),
  });
  if (mayPass(problem)) plan(projectId, activity, 0);
}

/**
 * Brings a copy and the web version together. All that was written here before the call
 * goes along. Throws a {@link WebError} if it doesn't work out, then everything stays as
 * it is.
 */
export function syncCopy(projectId: string): Promise<SyncResult> {
  const activity = activityOf(projectId);
  if (!activity.running) return start(projectId, activity);
  activity.next ??= activity.running
    .catch(() => undefined)
    .then(() => {
      activity.next = undefined;
      return start(projectId, activity);
    });
  return activity.next;
}

/** Syncs a copy in a while, if there is a reason to by then. */
function plan(projectId: string, activity: Activity, pause: number): void {
  const { userId } = requireTenant();
  clearTimeout(activity.timer);
  const send = async () => {
    activity.changedAt = undefined;
    const { unsent = 0 } = (await getWebCopyStore().countTexts()).get(projectId) ?? {};
    if (unsent > 0 || activity.isStale) await syncCopy(projectId);
  };
  activity.timer = setTimeout(
    () => {
      // What went wrong is noted, and the next try is planned.
      runWithTenant({ userId }, send).catch(() => undefined);
    },
    Math.max(pause, activity.retryAt - Date.now()),
  );
  activity.timer.unref();
}

/** Has the texts of a copy sent soon. Does nothing for other projects. */
export function noteChange(projectId: string): void {
  const activity = activities.get(projectId);
  if (!activity) return;
  const now = Date.now();
  activity.changedAt ??= now;
  plan(projectId, activity, Math.min(QUIET_MS, activity.changedAt + LATEST_MS - now));
}

/** Has a copy fetch what is new soon, or at once for the next one who reads it. */
export function markStale(projectId: string): void {
  activityOf(projectId).isStale = true;
  noteChange(projectId);
}

/**
 * For whoever is about to read a copy: gets what is new unless that was done just now.
 * Doesn't wait long and never throws, because an older copy is better than none.
 */
export async function refreshCopy(projectId: string): Promise<void> {
  const activity = activityOf(projectId);
  const { isStale, syncedAt, retryAt, running } = activity;
  const now = Date.now();
  if (now < retryAt || (!isStale && now - syncedAt < FRESH_MS)) return;
  const sync = (running ?? syncCopy(projectId)).catch(() => undefined);
  const enough = new Promise((resolve) => {
    setTimeout(resolve, MAX_WAIT_MS).unref();
  });
  await Promise.race([sync, enough]);
}

/** Somebody looks at a project in the app. If it is a copy, it gets what is new meanwhile. */
export function noteLook(projectId: string): void {
  if (activities.has(projectId)) void refreshCopy(projectId);
}

/** What the last sync ran into, if it did. */
export const problemOf = (projectId: string): WebProblem | undefined =>
  activities.get(projectId)?.problem;

export const isSyncing = (projectId: string): boolean =>
  activities.get(projectId)?.running !== undefined;

const making = new KeyedAsyncLock();

/** Fetches a project of the web version. Answers with the copy there is, if there is one. */
export function makeCopy(address: string, webId: string): Promise<WebCopy> {
  return making.withLock(`${address} ${webId}`, async () => {
    const copies = await getWebCopyStore().listCopies();
    const existing = copies.find((copy) => copy.address === address && copy.webId === webId);
    if (existing) return existing;
    const client = await clientFor(address);
    const have = { project: '', glossaries: '' };
    const answer = await client.exchange(webId, { since: null, all: false, have, texts: [] });
    if (!answer.project) throw new WebError('outdated');
    const projectId = generateProjectId(answer.project.project.name);
    const nothing: Outbox = { texts: [], entryIds: [], hasMore: false };
    const { access } = answer.start;
    const { copy } = await mergeAnswer(
      { projectId, address, webId, cursor: '', have, isComplete: false, access, syncedAt: 0 },
      nothing,
      answer,
    );
    Object.assign(activityOf(projectId), { isStale: false, syncedAt: Date.now() });
    return copy;
  });
}

/** Stops syncing a project. It stays, and from then on it is one like any other. */
export async function releaseCopy(projectId: string): Promise<void> {
  await getWebCopyStore().change(projectId, (writer) => writer.release());
  forgetCopy(projectId);
}

export function forgetCopy(projectId: string): void {
  clearTimeout(activities.get(projectId)?.timer);
  activities.delete(projectId);
}

/** Lets copies try again at once, for example all of them with a new key. */
export async function resumeCopies(
  canGoOn: (copy: WebCopy, problem: WebProblem | undefined) => boolean = () => true,
): Promise<void> {
  for (const copy of await getWebCopyStore().listCopies()) {
    const { projectId } = copy;
    const activity = activityOf(projectId);
    if (!canGoOn(copy, activity.problem)) continue;
    Object.assign(activity, { failures: 0, retryAt: 0, problem: undefined, isStale: true });
    plan(projectId, activity, 0);
  }
}

/** Starts to watch the copies of this NARN and sends what is left from last time. */
export async function startSync(): Promise<void> {
  getStringStore().onWritten = noteChange;
  await resumeCopies();
}
