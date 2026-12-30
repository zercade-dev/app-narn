import type { StringEntry } from '@zercade-dev/narn-shared';
import { scoped } from '../lib/shared-project.js';

export const STRING_SYNC_CHANNEL = 'narn-strings';

export type StringSyncMessage = {
  v: 1;
  projectId: string;
  upserted?: StringEntry[];
  deleted?: string[];
};

/** Posts are buffered for this long so a burst of saves goes out as one message per project. */
export const STRING_SYNC_FLUSH_MS = 50;
/** Most entries one message carries; larger flushes are split. */
export const STRING_SYNC_MAX_UPSERTS = 1000;

// One channel per JS realm. Test runners that share a realm across suites
// (e.g. vitest `threads`) would let those suites hear each other's posts.
let channel: BroadcastChannel | null = null;

type PendingSync = { upserted: Map<string, StringEntry>; deleted: Set<string> };
const pending = new Map<string, PendingSync>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    try {
      channel = new BroadcastChannel(scoped(STRING_SYNC_CHANNEL));
    } catch {
      // Some contexts (e.g. opaque origins) refuse the constructor: sync is
      // best-effort, so the store keeps working without it.
      return null;
    }
    // Node's BroadcastChannel (test env) otherwise keeps the event loop alive;
    // browsers have no `unref`.
    (channel as { unref?: () => void }).unref?.();
  }
  return channel;
}

function flush(): void {
  flushTimer = null;
  const ch = getChannel();
  const batches = [...pending.entries()];
  pending.clear();
  if (!ch) return;
  for (const [projectId, { upserted, deleted }] of batches) {
    const entries = [...upserted.values()];
    const messages: StringSyncMessage[] = [];
    for (let i = 0; i < entries.length; i += STRING_SYNC_MAX_UPSERTS) {
      messages.push({ v: 1, projectId, upserted: entries.slice(i, i + STRING_SYNC_MAX_UPSERTS) });
    }
    if (deleted.size > 0) {
      if (messages.length === 0) messages.push({ v: 1, projectId });
      messages[0].deleted = [...deleted];
    }
    for (const msg of messages) {
      try {
        ch.postMessage(msg);
      } catch {
        // Syncing is best-effort; a failed broadcast must not fail the save.
      }
    }
  }
}

/**
 * Queue a string change for other tabs. Changes are merged per project (the
 * last upsert or delete of an id wins) and posted together after
 * STRING_SYNC_FLUSH_MS. Never throws; a tab does not receive its own posts.
 */
export function postStringSync(msg: StringSyncMessage): void {
  if (!getChannel()) return;
  let batch = pending.get(msg.projectId);
  if (!batch) {
    batch = { upserted: new Map(), deleted: new Set() };
    pending.set(msg.projectId, batch);
  }
  for (const entry of msg.upserted ?? []) {
    batch.deleted.delete(entry.id);
    batch.upserted.set(entry.id, entry);
  }
  for (const id of msg.deleted ?? []) {
    batch.upserted.delete(id);
    batch.deleted.add(id);
  }
  // setTimeout rather than requestAnimationFrame: rAF does not run in hidden tabs.
  flushTimer ??= setTimeout(flush, STRING_SYNC_FLUSH_MS);
}

/** Subscribe to string changes from other tabs. Returns an unsubscribe function. */
export function onStringSync(handler: (msg: StringSyncMessage) => void): () => void {
  const ch = getChannel();
  if (!ch) return () => {};
  const listener = (ev: MessageEvent): void => {
    const data = ev.data as Partial<StringSyncMessage> | null;
    if (!data || data.v !== 1 || typeof data.projectId !== 'string') return;
    if (data.upserted !== undefined && !Array.isArray(data.upserted)) return;
    if (data.deleted !== undefined && !Array.isArray(data.deleted)) return;
    handler(data as StringSyncMessage);
  };
  ch.addEventListener('message', listener);
  return () => ch.removeEventListener('message', listener);
}
