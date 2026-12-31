/**
 * The session of the shared project this page belongs to (`/shared/<key id>/…`).
 *
 * It ends a few minutes after the last renewal, so the page renews it all the
 * time, which needs no passphrase. When that is too late, for example because the
 * computer was asleep, the passphrase is asked for on top of the page: whatever
 * was typed stays there, and requests that were refused wait and are repeated.
 */
import { create } from 'zustand';
import type { Proofs } from '../lib/human-check.js';
import {
  ShareError,
  closeSession,
  openSaved,
  renew,
  type SharedProject,
} from '../lib/share-api.js';
import {
  endSharedProject,
  forgetDraftsForGood,
  getSavedKey,
  updateKey,
  type SavedKey,
} from '../lib/share-storage.js';
import { inTurn } from '../lib/share-turns.js';
import { sharedKeyId } from '../lib/shared-project.js';

/** Why this browser can't open the project any more. */
export type OverReason =
  'ended' | 'expired' | 'removed' | 'replaced' | 'locked' | 'no-key' | 'invalid';

export type SharedStatus =
  | 'starting'
  /** NARN couldn't be reached while the page started. */
  | 'unreachable'
  | 'open'
  | 'passphrase'
  | 'over';

interface SharedProjectState {
  status: SharedStatus;
  over: OverReason | null;
  /** Stays there while the passphrase is asked for, and so does the page. */
  shared: SharedProject | null;
  /** What this browser knows before the project is open. */
  saved: SavedKey | null;
}

export const useSharedProject = create<SharedProjectState>()(() => ({
  status: 'starting',
  over: null,
  shared: null,
  saved: null,
}));

/** Well below the quarter of an hour after which the server stops answering. */
const RENEW_EVERY_MS = 5 * 60_000;
const LOOK_EVERY_MS = 30_000;

let renewedAt = 0;

function isOpen(shared: SharedProject): void {
  renewedAt = Date.now();
  useSharedProject.setState({ status: 'open', over: null, shared });
}

/** What an answer of the server means for this page, if it can't go on. */
function reasonOf(err: ShareError): OverReason | undefined {
  switch (err.code) {
    case 'ended':
      return (['expired', 'removed'] as const).find((r) => r === err.data.reason) ?? 'ended';
    case 'replaced':
    case 'locked':
    case 'no-key':
      return err.code;
    case 'invalid-key':
      return 'invalid';
    default:
      return undefined;
  }
}

async function isOver(over: OverReason): Promise<void> {
  useSharedProject.setState({ status: 'over', over });
  if (sharedKeyId === null) return;
  const hasEnded = ['ended', 'expired', 'removed'].includes(over);
  // Drafts and filters contain texts of a project that isn't theirs any more. When it was
  // removed in another tab, this one may have saved some since.
  if (hasEnded || over === 'no-key') forgetDraftsForGood(sharedKeyId);
  const change = hasEnded
    ? endSharedProject(sharedKeyId)
    : updateKey(sharedKeyId, { refused: true });
  await change.catch(() => {});
}

async function savedKey(): Promise<SavedKey> {
  const saved = sharedKeyId === null ? undefined : await getSavedKey(sharedKeyId);
  if (!saved) throw new ShareError('no-key');
  useSharedProject.setState({ saved });
  return saved;
}

/** `true` when the session is alive, `false` when it needs the passphrase. */
async function tryRenewal(): Promise<boolean> {
  try {
    isOpen(await inTurn(sharedKeyId!, async () => renew(await savedKey())));
    return true;
  } catch (err) {
    if (err instanceof ShareError && err.code === 'share-session-ended') {
      // The end date may have come with the answer.
      await savedKey();
      return false;
    }
    throw err;
  }
}

function untilDecided(): Promise<boolean> {
  return new Promise((resolve) => {
    const stop = useSharedProject.subscribe(({ status }) => {
      if (status === 'passphrase') return;
      stop();
      resolve(status === 'open');
    });
  });
}

async function comeBack(): Promise<boolean> {
  const { status } = useSharedProject.getState();
  if (status === 'over') return false;
  // Whoever tries again sees that something happens.
  if (status === 'unreachable') useSharedProject.setState({ status: 'starting' });
  try {
    if (await tryRenewal()) return true;
  } catch (err) {
    const over = err instanceof ShareError ? reasonOf(err) : undefined;
    if (over) await isOver(over);
    // Otherwise it was the network or the server. Nothing the person could answer.
    else if (!useSharedProject.getState().shared) {
      useSharedProject.setState({ status: 'unreachable' });
    }
    return false;
  }
  const decided = untilDecided();
  useSharedProject.setState({ status: 'passphrase' });
  return decided;
}

let comingBack: Promise<boolean> | null = null;

/**
 * Renews the session, and asks for the passphrase if that is too late. Resolves
 * once requests work again, or with `false` when repeating them makes no sense.
 */
export function sharedSessionIsBack(): Promise<boolean> {
  comingBack ??= comeBack().finally(() => {
    comingBack = null;
  });
  return comingBack;
}

/**
 * Has the page renew the session at its next look. For when something isn't there: the
 * owner may have deleted the project, and only a renewal finds out that it's over.
 */
export function renewSoon(): void {
  renewedAt = 0;
}

/** Throws a {@link ShareError} if the person can try again. */
export async function enterPassphrase(passphrase: string, proofs: Proofs): Promise<void> {
  try {
    const saved = await savedKey();
    isOpen(await openSaved(saved, passphrase, proofs));
  } catch (err) {
    const over = err instanceof ShareError ? reasonOf(err) : undefined;
    if (!over) throw err;
    await isOver(over);
  }
}

/** Keeps the session alive while the page is open. Returns how to stop that. */
export function startShareRenewal(): () => void {
  const look = (): void => {
    const { status } = useSharedProject.getState();
    if (status === 'open' && Date.now() - renewedAt >= RENEW_EVERY_MS) void sharedSessionIsBack();
  };
  const onVisible = (): void => {
    if (document.visibilityState !== 'visible') return;
    // The passphrase may have been entered in another tab.
    if (useSharedProject.getState().status === 'passphrase') void tryRenewal().catch(() => {});
    else look();
  };
  const timer = setInterval(look, LOOK_EVERY_MS);
  document.addEventListener('visibilitychange', onVisible);
  globalThis.addEventListener('online', look);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    globalThis.removeEventListener('online', look);
  };
}

/**
 * Ends the session on the server. The key stays in this browser. Throws when that
 * didn't work, because the project would still open without the passphrase.
 */
export async function closeSharedProject(): Promise<void> {
  if (sharedKeyId !== null) await closeSession(sharedKeyId);
}
