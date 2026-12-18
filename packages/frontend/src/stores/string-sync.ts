import type { StringEntry } from '@zercade-dev/narn-shared';

export const STRING_SYNC_CHANNEL = 'narn-strings';

export type StringSyncMessage = {
  v: 1;
  projectId: string;
  upserted?: StringEntry[];
  deleted?: string[];
};

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel(STRING_SYNC_CHANNEL);
    // Node's BroadcastChannel (test env) otherwise keeps the event loop alive;
    // browsers have no `unref`.
    (channel as { unref?: () => void }).unref?.();
  }
  return channel;
}

/** Broadcast a string change to other tabs. Never throws; a tab does not receive its own posts. */
export function postStringSync(msg: StringSyncMessage): void {
  try {
    getChannel()?.postMessage(msg);
  } catch {
    // Syncing is best-effort; a failed broadcast must not fail the save.
  }
}

/** Subscribe to string changes from other tabs. Returns an unsubscribe function. */
export function onStringSync(handler: (msg: StringSyncMessage) => void): () => void {
  const ch = getChannel();
  if (!ch) return () => {};
  const listener = (ev: MessageEvent): void => {
    const data = ev.data as Partial<StringSyncMessage> | null;
    if (!data || data.v !== 1 || typeof data.projectId !== 'string') return;
    handler(data as StringSyncMessage);
  };
  ch.addEventListener('message', listener);
  return () => ch.removeEventListener('message', listener);
}
