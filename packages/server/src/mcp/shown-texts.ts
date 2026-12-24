import { createHash } from 'node:crypto';
import type { TranslationRecord } from '@zercade-dev/narn-shared';

/** An agent that reads or writes more than this has to read the oldest texts again. */
const MAX_TEXTS_PER_KEY = 5_000;
const MAX_KEYS = 100;

/** Digests of the texts each key knows, the newest last. Lost on a restart. */
const shownTo = new Map<string, Set<string>>();

export interface TextPlace {
  keyId: string;
  projectId: string;
  entryId: string;
  language: string;
}

type ShownText = Pick<TranslationRecord, 'status' | 'text'>;

const digestOf = ({ projectId, entryId, language }: TextPlace, { status, text }: ShownText) =>
  createHash('sha256')
    .update([projectId, entryId, language, status, text].join('\0'))
    .digest('base64url')
    .slice(0, 22);

/** Remembers that a key has read or written this text, completely and as it is stored now. */
export function rememberShown(place: TextPlace, text: ShownText): void {
  const digests = shownTo.get(place.keyId) ?? new Set<string>();
  shownTo.delete(place.keyId);
  shownTo.set(place.keyId, digests);
  if (shownTo.size > MAX_KEYS) shownTo.delete(shownTo.keys().next().value!);

  const digest = digestOf(place, text);
  digests.delete(digest);
  digests.add(digest);
  if (digests.size > MAX_TEXTS_PER_KEY) digests.delete(digests.values().next().value!);
}

/**
 * Whether the key knows the text as it is stored now. An agent may only replace
 * or approve what it knows.
 */
export function wasShown(place: TextPlace, text: ShownText): boolean {
  return shownTo.get(place.keyId)?.has(digestOf(place, text)) === true;
}
