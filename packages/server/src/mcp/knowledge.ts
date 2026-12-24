import { createHash } from 'node:crypto';
import type { StageDetailFieldId, StringEntry, TranslationRecord } from '@zercade-dev/narn-shared';
import { CONTEXT } from './string-columns.js';
import { troubleWith } from './work-filters.js';

/** Whatever a key reads or writes beyond this pushes out the oldest, to be read again if needed. */
const MAX_PER_KEY = 30_000;
/** For all keys together, about 30 MB. Then the key that was idle the longest forgets everything. */
const MAX_IN_ALL = 300_000;

/**
 * What an agent knows about a project. It may only replace or approve what it
 * knows as it is stored now, or it would undo changes it never saw.
 */
export interface Knowledge {
  /** Remembers that the agent has read this value, completely and as it is stored now. */
  read(id: string, part: string, value: string): void;
  /** Remembers that the agent has written this value itself. */
  wrote(id: string, part: string, value: string): void;
  has(id: string, part: string, value: string): boolean;
  /** Since when the agent knows this value: 0 if it is its own, `Infinity` if it doesn't. */
  since(id: string, part: string, value: string): number;
}

/** By key: digests of what it knows, the newest last, and since when. Lost on a restart. */
const known = new Map<string, Map<string, number>>();
let count = 0;

function remember(keyId: string, digest: string, since: number): void {
  const digests = known.get(keyId) ?? new Map<string, number>();
  known.delete(keyId);
  known.set(keyId, digests);

  const before = digests.get(digest);
  if (digests.delete(digest)) count -= 1;
  digests.set(digest, Math.min(since, before ?? Infinity));
  count += 1;
  if (digests.size > MAX_PER_KEY) {
    digests.delete(digests.keys().next().value!);
    count -= 1;
  }
  for (const [idle, { size }] of known) {
    if (count <= MAX_IN_ALL || idle === keyId) return;
    known.delete(idle);
    count -= size;
  }
}

export function knowledgeOf(keyId: string, projectId: string): Knowledge {
  const digestOf = (...value: string[]) =>
    createHash('sha256')
      .update([projectId, ...value].join('\0'))
      .digest('base64url')
      .slice(0, 16);
  const keep = (since: () => number) => (id: string, part: string, value: string) => {
    if (value !== '') remember(keyId, digestOf(id, part, value), since());
  };
  // Where there is nothing, there is nothing to know or to lose.
  const since = (id: string, part: string, value: string) =>
    value === '' ? 0 : (known.get(keyId)?.get(digestOf(id, part, value)) ?? Infinity);
  return {
    read: keep(Date.now),
    wrote: keep(() => 0),
    since,
    has: (...value) => since(...value) < Infinity,
  };
}

/** A translation as an agent knows it. Once it is approved or flagged, it counts as another one. */
export const knownText = (
  record: Pick<TranslationRecord, 'status' | 'text'> | undefined,
): string => (record?.text ? `${record.status}\0${record.text}` : '');

/** The id for the descriptions of categories, with their names as parts. */
export const CATEGORY = 'category';
/** The id for the texts of the stage, and their parts. */
export const STAGE = 'stage';
export const stagePart = (field: StageDetailFieldId, language: string): string =>
  `${field} ${language}`;

/** The name of the part with what is wrong with a translation. The text is under its language. */
export const problemsIn = (language: string): string => `${language} problems`;

export const knownProblems = (entry: StringEntry, language: string): string =>
  troubleWith(entry, language).join('\n');

/** Remembers what an answer shows of a string: all its context, and in these languages the rest. */
export function rememberString(
  known: Knowledge,
  entry: StringEntry,
  { texts, problems }: { texts: readonly string[]; problems: readonly string[] },
): void {
  for (const [field, read] of Object.entries(CONTEXT)) known.read(entry.id, field, read(entry));
  for (const language of texts) {
    known.read(entry.id, language, knownText(entry.translations[language]));
  }
  for (const language of problems) {
    known.read(entry.id, problemsIn(language), knownProblems(entry, language));
  }
}
