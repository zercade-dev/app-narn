import { createHash } from 'node:crypto';
import type { StageDetailFieldId, StringEntry, TranslationRecord } from '@zercade-dev/narn-shared';
import { CONTEXT, cut } from './string-columns.js';
import { troubleWith } from './work-filters.js';

/** How many values and strings of a project are remembered. The oldest go first, to be read again if needed. */
export const MAX_PER_PROJECT = 30_000;
/**
 * Digests in all memories, about 60 MB, or 150 MB if they are only glossary terms. Then the
 * project that was idle the longest is forgotten.
 */
const MAX_IN_ALL = 600_000;
/** How much of a value an agent is shown that may only know an older one. */
const MAX_SHOWN = 300;

/**
 * What an agent knows about a project. It may only replace or approve what it
 * knows as it is stored now, or it would undo changes it never saw.
 *
 * All sessions on a computer count as one agent, because nothing in a call tells
 * them apart. So one session may write with an older value in mind than another one
 * has read. That is why a value that took the place of another one is news.
 */
export interface Knowledge {
  /**
   * Remembers that the agent has read this value, completely and as it is stored now. It is
   * news if there was another one when the agent read it before. An answer may not show all
   * parts of a string, so they come with a time.
   */
  read(id: string, part: string, value: string, time?: PartTime): void;
  /** Remembers that the agent has written this value itself. */
  wrote(id: string, part: string, value: string): void;
  has(id: string, part: string, value: string): boolean;
  /** Whether a value is news. From then on it isn't. */
  takeNews(id: string, part: string, value: string): boolean;
  /** Since when the agent knows this value: 0 if it is its own, `Infinity` if it doesn't. */
  since(id: string, part: string, value: string): number;
}

/**
 * A part of a string is news if it was changed after the string was first read. When a
 * text was typed says less: it can arrive here long after that, and an approval doesn't
 * change it. So a text is also news if there was another one before.
 */
type PartTime = { changedAt: number } | { typedAt: number };
/** For what takes nothing away from anybody, or comes with what was there before. */
export const NO_NEWS: PartTime = { changedAt: 0 };

/**
 * All that an agent knows about a project, for its calls that the web version carries
 * out. The digests are the same there. `own` are the values it has written itself.
 */
export interface Digests {
  own: string[];
  read: string[];
  news: string[];
}

interface Memory {
  /** Digests of the values an agent knows, the newest last, and since when. */
  values: Map<string, number>;
  /** Those of them that are news. */
  news: Set<string>;
  /** By id, what an agent has seen of a string. It is remembered for longer than the values. */
  strings: Map<string, SeenString>;
}

interface SeenString {
  /** When something of it was first read. */
  firstRead: number;
  /**
   * By part, the digest of what stood there the last time, '' for nothing. News get here only
   * once an agent was told. Until then they are news again whenever they were forgotten.
   */
  last: Map<string, string>;
}

/** By agent and project. Lost on a restart. */
const memories = new Map<string, Memory>();
/** How many digests they hold, by value and by part of a string. */
let count = 0;

/** Puts something at the end. Returns the oldest one if that has to go for it. */
function putLast<T>(all: Map<string, T>, key: string, value: T): [string, T] | undefined {
  all.delete(key);
  all.set(key, value);
  if (all.size <= MAX_PER_PROJECT) return undefined;
  const oldest = all.entries().next().value!;
  all.delete(oldest[0]);
  return oldest;
}

/** The memory for a project, which counts as used just now. */
function memoryOf(key: string): Memory {
  const memory = memories.get(key) ?? { values: new Map(), news: new Set(), strings: new Map() };
  memories.delete(key);
  memories.set(key, memory);
  for (const [idle, { values, strings }] of memories) {
    if (count <= MAX_IN_ALL || idle === key) break;
    memories.delete(idle);
    count -= values.size;
    for (const { last } of strings.values()) count -= last.size;
  }
  return memory;
}

function remember({ values, news }: Memory, digest: string, since: number): void {
  count -= values.size;
  const dropped = putLast(values, digest, Math.min(since, values.get(digest) ?? Infinity));
  if (dropped) news.delete(dropped[0]);
  count += values.size;
}

/** What an agent has seen of a string, which counts as seen just now. */
function seenOf({ strings }: Memory, id: string): SeenString {
  const seen = strings.get(id) ?? { firstRead: Infinity, last: new Map<string, string>() };
  const dropped = putLast(strings, id, seen);
  if (dropped) count -= dropped[1].last.size;
  return seen;
}

function setLast({ last }: SeenString, part: string, digest: string): void {
  count -= last.size;
  last.set(part, digest);
  count += last.size;
}

const keyOf = (agentId: string, projectId: string) => `${agentId}:${projectId}`;

/** 16 characters. A slice of the whole one would keep all of it in memory. */
const digestOf = (...value: string[]) =>
  createHash('sha256').update(value.join('\0')).digest().toString('base64url', 0, 12);

export function digestsOf(agentId: string, projectId: string): Digests {
  const digests: Digests = { own: [], read: [], news: [] };
  const memory = memories.get(keyOf(agentId, projectId));
  for (const [digest, since] of memory?.values ?? []) {
    if (since === 0) digests.own.push(digest);
    else (memory!.news.has(digest) ? digests.news : digests.read).push(digest);
  }
  return digests;
}

/** Takes over what an agent knows from the other version. What it was told here stays no news. */
export function learn(
  agentId: string,
  projectId: string,
  { own = [], read = [], news = [] }: Partial<Digests>,
): void {
  const key = keyOf(agentId, projectId);
  const now = Date.now();
  const memory = memoryOf(key);
  for (const digest of news) {
    if (!memory.values.has(digest)) memory.news.add(digest);
    remember(memory, digest, now);
  }
  for (const digest of read) remember(memory, digest, now);
  for (const digest of own) remember(memory, digest, 0);
}

/** What an agent knows about a project. `onWrote` hears the digest of all it writes from now on. */
export function knowledgeOf(
  agentId: string,
  projectId: string,
  onWrote?: (digest: string) => void,
): Knowledge {
  const key = keyOf(agentId, projectId);
  // Where there is nothing, there is nothing to know or to lose.
  const since = (id: string, part: string, value: string) =>
    value === '' ? 0 : (memories.get(key)?.values.get(digestOf(id, part, value)) ?? Infinity);
  return {
    read(id, part, value, time) {
      const now = Date.now();
      const memory = memoryOf(key);
      const seen = seenOf(memory, id);
      const before = seen.last.get(part);
      const digest = value === '' ? '' : digestOf(id, part, value);
      const isOther = before !== undefined && (!time || 'typedAt' in time);
      const isNewer =
        !!time && seen.firstRead < ('typedAt' in time ? time.typedAt : time.changedAt);
      seen.firstRead = Math.min(seen.firstRead, now);
      const isNews = (isOther || isNewer) && digest !== before && !memory.values.has(digest);
      if (isNews && digest !== '') memory.news.add(digest);
      if (time !== NO_NEWS && !memory.news.has(digest)) setLast(seen, part, digest);
      if (digest !== '') remember(memory, digest, now);
    },
    wrote(id, part, value) {
      if (value === '') return;
      const digest = digestOf(id, part, value);
      const memory = memoryOf(key);
      remember(memory, digest, 0);
      memory.news.delete(digest);
      setLast(seenOf(memory, id), part, digest);
      onWrote?.(digest);
    },
    since,
    has: (...value) => since(...value) < Infinity,
    takeNews(id, part, value) {
      const memory = memories.get(key);
      const digest = digestOf(id, part, value);
      if (!memory?.news.delete(digest)) return false;
      setLast(seenOf(memory, id), part, digest);
      return true;
    },
  };
}

/** What an agent is told before it replaces or approves a value which is news. */
export const newsAbout = (text: string, what: 'changed' | 'approved' = 'changed'): string =>
  `${what} in the meantime, it is now "${cut(text, MAX_SHOWN)}"`;

/** Why an agent may not replace a value yet, if so. One that is news stays only this once. */
export function whyItStays(
  known: Knowledge,
  [id, part, value]: readonly [id: string, part: string, value: string],
  unread: string,
  news = newsAbout(value),
): string | undefined {
  if (!known.has(id, part, value)) return unread;
  return known.takeNews(id, part, value) ? `${news}. Send yours again if it still fits` : undefined;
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
  const { id, updatedAt, translations } = entry;
  for (const [field, read] of Object.entries(CONTEXT)) {
    known.read(id, field, read(entry), { changedAt: updatedAt });
  }
  for (const language of texts) {
    const record = translations[language];
    known.read(id, language, knownText(record), { typedAt: record?.timestamp ?? 0 });
  }
  for (const language of problems) {
    known.read(id, problemsIn(language), knownProblems(entry, language), NO_NEWS);
  }
}
