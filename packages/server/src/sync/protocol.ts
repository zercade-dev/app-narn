import { createHash } from 'node:crypto';
import type {
  ApiKeyPermission,
  ApiKeySummary,
  Glossary,
  Project,
  ProjectRole,
  RefusalReason,
  StringEntry,
  TextAuthor,
  TranslationRecord,
} from '@zercade-dev/narn-shared';
import { z } from 'zod';

/** Where the web version answers. A change that an older NARN couldn't follow gets another number. */
export const SYNC_PATH = '/api/sync/v1';
/** More texts go in several requests. */
export const MAX_SENT_TEXTS = 1_000;
export const MAX_REQUEST_BYTES = 2 * 1024 * 1024;
/** For the file of an import. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Longer texts are refused. It is as much as the table takes from a person. */
export const MAX_TEXT = 5_000;

export const digestOf = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 16);

type AnyText = Pick<TranslationRecord, 'text' | 'status' | 'needsReview'> | null | undefined;

/**
 * What tells whether two versions of a translation are the same: its text, its status
 * and its flag. Where there is no text it is ''.
 */
export function valueOf(record: AnyText): string {
  if (!record?.text) return '';
  return digestOf([record.status, record.needsReview === true, record.text]);
}

/** Whether two translations have the same {@link valueOf}. */
export function isSameText(a: AnyText, b: AnyText): boolean {
  if (!a?.text || !b?.text) return !a?.text && !b?.text;
  const isFlagged = (record: NonNullable<AnyText>) => record.needsReview === true;
  return a.text === b.text && a.status === b.status && isFlagged(a) === isFlagged(b);
}

const sentText = z.object({
  id: z.string(),
  language: z.string(),
  /** The {@link valueOf} the web version had when this text was changed. */
  base: z.string(),
  text: z.string(),
  status: z.enum(['pending', 'translated', 'reviewed', 'flagged']),
  needsReview: z.boolean(),
  /** Whether a person typed the text. */
  byPerson: z.boolean(),
  /** What an agent left for the reviewer. */
  note: z.string().optional(),
});
export type SentText = z.infer<typeof sentText>;

/** What a copy sends, and what it has already. */
export const exchangeRequest = z.object({
  /** The `cursor` of the last answer, `null` for a new copy. */
  since: z.string().nullable(),
  /** Asks for every string, because the copy has others than the web version. */
  all: z.boolean(),
  /** The digests of the last answers, or ''. */
  have: z.object({ project: z.string(), glossaries: z.string() }),
  texts: z.array(sentText),
});
export type ExchangeRequest = z.infer<typeof exchangeRequest>;

export interface RefusedText {
  id: string;
  language: string;
  reason: RefusalReason;
}

/** What a key may do in a project. */
export interface CopyAccess {
  role: ProjectRole;
  /** The languages the person may write. Empty when the key may not translate. */
  writable: string[];
  permissions: ApiKeyPermission[];
}

/** What a key is and which projects it opens. */
export interface KeyInfo {
  key: Pick<ApiKeySummary, 'name' | 'permissions' | 'expiresAt'>;
  projects: {
    id: string;
    name: string;
    sourceLanguage: string;
    languages: string[];
    access: CopyAccess;
  }[];
}

/** What comes with an error besides its English `message`. */
export type SyncErrorCode =
  'key-refused' | 'project-not-found' | 'too-many-requests' | 'bad-request' | 'failed';

/**
 * A call of an agent's tool that the web version carries out. `own` and `read` stand for
 * what the agent has written and read in the project, because it may only replace that.
 */
export const toolRequest = z.object({
  args: z.record(z.string(), z.unknown()),
  own: z.array(z.string().max(16)),
  read: z.array(z.string().max(16)),
});
export type ToolRequest = z.infer<typeof toolRequest>;

/** `wrote` stands for what the agent has written with this call. */
export type ToolAnswer = { wrote: string[] } & ({ result: unknown } | { error: string });

/**
 * The answer is a list of these, in this order. The parts in the middle are left out
 * when there is nothing to say. `full` means that every string follows, so the others
 * are gone. A copy that doesn't have the `strings` of the end needs all of them again.
 */
export type ExchangePart =
  | { start: { full: boolean; access: CopyAccess } }
  | { refused: RefusedText[] }
  | { project: Project; digest: string }
  | { glossaries: Glossary[]; overrides: Record<string, boolean>; digest: string }
  | { entry: StringEntry; authors?: Record<string, TextAuthor> }
  | { end: { cursor: string; strings: string } };
