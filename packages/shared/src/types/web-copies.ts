import type { ApiKeySummary } from './api-keys.js';
import type { TranslationRecord } from './string-entry.js';

/**
 * Why a NARN on somebody's computer couldn't get something done in the web version: it
 * can't be reached (`offline`), something in front of it refused the request (`blocked`),
 * the two don't understand each other (`outdated`), there is no key (`not-connected`), or
 * what the web version said itself.
 */
export type WebProblem =
  | 'offline'
  | 'blocked'
  | 'outdated'
  | 'not-connected'
  | 'key-refused'
  | 'project-not-found'
  | 'too-many-requests'
  | 'failed';

/** The web version this NARN is connected to. Never carries the key itself. */
export interface WebConnectionInfo {
  /** Such as `https://narn.example`. */
  address: string;
  key: Pick<ApiKeySummary, 'name' | 'permissions' | 'expiresAt'>;
  /** The projects the key opens and this NARN has no copy of. */
  withoutCopy: { id: string; name: string }[];
  /** Why this may be out of date. */
  problem?: WebProblem;
}

/** How a copy of a project of the web version is doing. */
export interface WebCopyState {
  projectId: string;
  /** The project in the web version. */
  link: string;
  /** Texts that still have to be sent. */
  unsent: number;
  conflicts: number;
  syncedAt: number;
  isSyncing: boolean;
  /** What the last sync ran into. */
  problem?: WebProblem;
}

export interface WebState {
  connection: WebConnectionInfo | null;
  copies: WebCopyState[];
}

/**
 * Why the web version didn't take a text: somebody has `changed` the one it was based on,
 * the string is `gone`, the old text belongs to a person and the key may not replace it
 * (`protected`), the person or the key may not write it at all (`not-allowed`), or it can't
 * be stored (`invalid`).
 */
export type RefusalReason = 'changed' | 'gone' | 'protected' | 'not-allowed' | 'invalid';

/** Who changed a translation last. Without `by`, NARN has no name to show. */
export interface TextAuthor {
  by?: string;
  /** It was the owner of the key, here or with another agent. */
  you?: true;
  /** The words came from a copy of the owner of the key. Somebody else can have marked them since. */
  yourWords?: true;
  at: number;
}

type ShownText = Pick<TranslationRecord, 'text' | 'status' | 'needsReview'>;

/** A text of a copy that the web version didn't take. */
export interface WebConflict {
  entryId: string;
  language: string;
  source: string;
  mine: ShownText;
  /** What the web version has instead, and so does the copy. */
  theirs?: ShownText;
  /** Why `mine` can't go there. With `changed`, it goes if the person decides so. */
  reason: RefusalReason;
  /** Who changed the text in the web version. */
  author?: TextAuthor;
}

/** Which text of a {@link WebConflict} stays. */
export interface ConflictDecision {
  entryId: string;
  language: string;
  keep: 'mine' | 'theirs';
}

/** `theirs` is the text the person saw. The decision only counts while it is still there. */
export interface SettleConflictsRequest {
  decisions: (ConflictDecision & { theirs: string | null })[];
}
