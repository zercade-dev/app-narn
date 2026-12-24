import { AGENT_NOTE } from '@zercade-dev/narn-shared';
import { getWebCopyStore } from '../../storage/registry.js';
import type { UnsentText } from '../../storage/types.js';
import {
  isSameText,
  MAX_REQUEST_BYTES,
  MAX_SENT_TEXTS,
  MAX_TEXT,
  valueOf,
  type SentText,
} from '../protocol.js';

/** Leaves room for the rest of the request. */
const MAX_BYTES = MAX_REQUEST_BYTES - 10_000;

/** What goes along with one exchange. */
export interface Outbox {
  texts: SentText[];
  /** The strings of everything this looked at, also of texts that turned out to be unchanged. */
  entryIds: string[];
  /** Whether there may be more to send. */
  hasMore: boolean;
}

function toSend({ entryId, language, base, mine, check }: UnsentText): SentText {
  const note = check?.issues.find(({ type }) => type === AGENT_NOTE)?.detail;
  return {
    id: entryId,
    language,
    base: valueOf(base),
    // Whatever is longer is refused anyway.
    text: (mine?.text ?? '').slice(0, MAX_TEXT + 1),
    status: mine?.status ?? 'pending',
    needsReview: mine?.needsReview === true,
    byPerson: mine?.moduleId === 'manual',
    ...(note !== undefined && { note }),
  };
}

/** Collects the oldest changes of a copy, as many as fit into one request. */
export async function collectTexts(projectId: string): Promise<Outbox> {
  const unsent = await getWebCopyStore().listUnsent(projectId, MAX_SENT_TEXTS);
  const outbox: Outbox = { texts: [], entryIds: [], hasMore: unsent.length === MAX_SENT_TEXTS };
  let bytes = 0;
  for (const one of unsent) {
    // Somebody has undone the change, so there is nothing to send.
    const text = isSameText(one.mine, one.base) ? undefined : toSend(one);
    bytes += text ? Buffer.byteLength(JSON.stringify(text)) + 1 : 0;
    if (bytes > MAX_BYTES) return { ...outbox, hasMore: true };
    if (text) outbox.texts.push(text);
    outbox.entryIds.push(one.entryId);
  }
  return outbox;
}

/** Remembers what is about to go, because it may arrive although no answer comes back. */
export async function noteSent(projectId: string, { texts }: Outbox): Promise<void> {
  if (texts.length === 0) return;
  const sent = texts.map((one) => ({
    entryId: one.id,
    language: one.language,
    value: valueOf(one),
  }));
  await getWebCopyStore().noteSent(projectId, sent);
}
