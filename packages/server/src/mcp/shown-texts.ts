import { createHash } from 'node:crypto';
import type { TranslationRecord } from '@zercade-dev/narn-shared';

/** An agent that reads more than this has to read the oldest texts again. */
const MAX_TEXTS_PER_KEY = 3_000;
const MAX_KEYS = 100;

/** For every key, what it was shown last of each text. Lost on a restart. */
const shownTo = new Map<string, Map<string, string>>();

export interface TextPlace {
  keyId: string;
  projectId: string;
  entryId: string;
  language: string;
}

const placeKey = (place: TextPlace) => [place.projectId, place.entryId, place.language].join('\0');

const printOf = ({ status, text }: TranslationRecord) =>
  createHash('sha256').update(`${status}\0${text}`).digest('base64url');

function setNewest<V>(map: Map<string, V>, key: string, value: V, max: number): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value!);
}

/** Remembers that a key was shown this text, completely and as it is stored now. */
export function rememberShown(place: TextPlace, record: TranslationRecord): void {
  const texts = shownTo.get(place.keyId) ?? new Map<string, string>();
  setNewest(texts, placeKey(place), printOf(record), MAX_TEXTS_PER_KEY);
  setNewest(shownTo, place.keyId, texts, MAX_KEYS);
}

/**
 * Whether the stored text is still the one the key was shown. An agent may only
 * replace a person's text, or approve one, that it has read.
 */
export function wasShown(place: TextPlace, record: TranslationRecord): boolean {
  return shownTo.get(place.keyId)?.get(placeKey(place)) === printOf(record);
}
