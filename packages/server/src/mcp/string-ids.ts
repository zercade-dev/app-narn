import { CLIENT_ENTRY_ID_PREFIX, type StringEntry } from '@zercade-dev/narn-shared';
import { getStringStore } from '../storage/registry.js';
import { ToolError } from './tool-error.js';

/** What agents read and write in place of the long prefix of client script texts. */
const CLIENT_MARK = 'c:';
/** An id is a hash of 64 characters. So many are enough in nearly every project. */
const SHORTEST = 8;
const REFERENCE = /^(?:c:)?[0-9a-f]{8,64}$/;

const toMarked = (id: string) =>
  id.startsWith(CLIENT_ENTRY_ID_PREFIX)
    ? CLIENT_MARK + id.slice(CLIENT_ENTRY_ID_PREFIX.length)
    : id;
const shortest = (marked: string) =>
  marked.slice(0, SHORTEST + (marked.startsWith(CLIENT_MARK) ? CLIENT_MARK.length : 0));

/**
 * Names strings by the shortest start of their id that no other string of the
 * project shares. Needs the ids of the whole project.
 */
export function idNamer(ids: Iterable<string>): (id: string) => string {
  const alike = new Map<string, string[]>();
  for (const id of ids) {
    const marked = toMarked(id);
    const group = alike.get(shortest(marked));
    if (group) group.push(marked);
    else alike.set(shortest(marked), [marked]);
  }
  return (id) => {
    const marked = toMarked(id);
    let name = shortest(marked);
    const group = alike.get(name) ?? [];
    while (group.some((other) => other !== marked && other.startsWith(name))) {
      name = marked.slice(0, name.length + 1);
    }
    return name;
  };
}

const toStored = (reference: string) => reference.replace(CLIENT_MARK, CLIENT_ENTRY_ID_PREFIX);

/** The same for a few strings, without the ids of the whole project at hand. */
export async function nameStrings(
  projectId: string,
  ids: readonly string[],
): Promise<(id: string) => string> {
  const starts = new Set(ids.map((id) => toStored(shortest(toMarked(id)))));
  const alike = await getStringStore().findByIdPrefix(projectId, [...starts]);
  return idNamer(new Set([...ids, ...alike.map(({ id }) => id)]));
}

/** Whether a reference that {@link readReference} returned is the start of this id. */
export const refersTo = (reference: string, id: string): boolean =>
  REFERENCE.test(reference) && toMarked(id).startsWith(reference);

/** An id as an agent wrote it. All digits may arrive as a number, without leading zeros. */
export function readReference(value: unknown): string {
  return typeof value === 'number'
    ? String(value).padStart(SHORTEST, '0')
    : String(value ?? '')
        .trim()
        .toLowerCase()
        .replace(CLIENT_ENTRY_ID_PREFIX, CLIENT_MARK);
}

/** Where a list of strings goes on behind the one an agent names, or its start if it names none. */
export function positionAfter(
  entries: readonly StringEntry[],
  after: string | number | undefined,
): number {
  if (after === undefined) return 0;
  const reference = readReference(after);
  const index = entries.findIndex((entry) => refersTo(reference, entry.id));
  if (index === -1) {
    throw new ToolError(`There is no string "${reference}" any more. Ask again without after.`);
  }
  return index + 1;
}

export interface FoundStrings {
  /** The strings, by the reference that was asked for. */
  entries: Map<string, StringEntry>;
  /** Why a reference leads to no string. */
  problems: Map<string, string>;
}

/** Finds strings by references that {@link readReference} returned. */
export async function findStrings(
  projectId: string,
  references: Iterable<string>,
): Promise<FoundStrings> {
  const problems = new Map<string, string>();
  const wanted: string[] = [];
  for (const reference of new Set(references)) {
    if (REFERENCE.test(reference)) wanted.push(reference);
    else problems.set(reference, 'not a string id');
  }
  const found = await getStringStore().findByIdPrefix(projectId, wanted.map(toStored));
  const entries = new Map<string, StringEntry>();
  for (const reference of wanted) {
    const matches = found.filter((entry) => entry.id.startsWith(toStored(reference)));
    if (matches.length === 1) entries.set(reference, matches[0]!);
    else if (matches.length === 0) problems.set(reference, 'no string with this id');
    else problems.set(reference, 'fits several strings, use more characters of the id');
  }
  return { entries, problems };
}
