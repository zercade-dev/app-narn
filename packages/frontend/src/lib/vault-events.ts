/**
 * The cross-component contract for the vault-unlock retry flow.
 *
 * When an API call gets a 423 Locked response, the client dispatches a
 * `vault:locked` window event carrying a `retry` thunk and its `cancel`
 * counterpart; `AppShell` opens the unlock dialog and replays every accumulated
 * `retry` after the vault unlocks, or `cancel`s the ones it drops unrun when the
 * dialog is dismissed instead.
 * The `vault:retry-started` / `vault:retry-finished` events let an individual
 * component (e.g. an inline re-translate cell) reflect its own retry's progress,
 * correlated by `retryId` and the optional `vaultRetryKey`.
 *
 * The event-name string literals and detail shapes are centralised here so every
 * dispatcher and listener agrees on them; the names are part of the runtime
 * contract and must stay byte-identical.
 */

import type { Sentence } from '../components/vault/sentence.js';

/** Window event dispatched on a 423; opens the unlock dialog and queues the retry. */
export const VAULT_LOCKED_EVENT = 'vault:locked';
/** Window event dispatched when a queued retry begins re-issuing its request. */
export const VAULT_RETRY_STARTED_EVENT = 'vault:retry-started';
/** Window event dispatched when a queued retry settles (see `succeeded`). */
export const VAULT_RETRY_FINISHED_EVENT = 'vault:retry-finished';

/** Detail payload for {@link VAULT_LOCKED_EVENT}. */
export interface VaultLockedDetail {
  /** Replays the original request after the vault unlocks. Absent for listener-only signals. */
  retry?: () => Promise<void>;
  /**
   * Abandons the queued `retry`, rejecting whatever the dispatcher left awaiting it
   * with the original 423 so the caller's error handling runs instead of hanging.
   * Inert once `retry` has started. Absent for listener-only signals.
   */
  cancel?: () => void;
  /** Correlation id linking this lock to its retry-started/finished events. */
  retryId?: string;
  /** Optional caller key (e.g. `${entryId}:${lang}`) so a component can match its own retry. */
  vaultRetryKey?: string;
  /** `retry` only lets something begin that says itself how it went. */
  reportsItself?: boolean;
}

/** Detail payload for {@link VAULT_RETRY_STARTED_EVENT}. */
export interface VaultRetryStartedDetail {
  retryId?: string;
  vaultRetryKey?: string;
}

/** Detail payload for {@link VAULT_RETRY_FINISHED_EVENT}. */
export interface VaultRetryFinishedDetail {
  retryId?: string;
  vaultRetryKey?: string;
  /** Whether the replayed request resolved successfully. */
  succeeded?: boolean;
}

/** Builds the `vault:locked` event with a correctly typed detail. */
export function vaultLockedEvent(detail: VaultLockedDetail): CustomEvent<VaultLockedDetail> {
  return new CustomEvent(VAULT_LOCKED_EVENT, { detail });
}

/** Builds the `vault:retry-started` event with a correctly typed detail. */
export function vaultRetryStartedEvent(
  detail: VaultRetryStartedDetail,
): CustomEvent<VaultRetryStartedDetail> {
  return new CustomEvent(VAULT_RETRY_STARTED_EVENT, { detail });
}

/** Builds the `vault:retry-finished` event with a correctly typed detail. */
export function vaultRetryFinishedEvent(
  detail: VaultRetryFinishedDetail,
): CustomEvent<VaultRetryFinishedDetail> {
  return new CustomEvent(VAULT_RETRY_FINISHED_EVENT, { detail });
}

/**
 * Window event asking the shell to open the vault key editor (Simple mode's "Provider
 * keys"). On a locked vault the shell asks for the password first.
 */
export const VAULT_EDITOR_OPEN_EVENT = 'vault:open-editor';

/** Detail payload for {@link VAULT_EDITOR_OPEN_EVENT}. */
export interface VaultEditorOpenDetail {
  /** Key to add (or replace) and focus, e.g. `GOOGLE_API_KEY`. */
  focusKey?: string;
  /**
   * Leave a saved `focusKey` as it is and go to its mark, for somebody who wants
   * to see or change that. Otherwise the editor waits for a new key right away.
   */
  showSaved?: boolean;
  /** Said at the mark of `focusKey`: why somebody is sent there. */
  why?: Sentence;
  /** Called once when the editor is closed again, or when nobody opens the locked vault for it. */
  onClosed?: () => void;
}

/** Builds the `vault:open-editor` event, optionally focused on one key. */
export function vaultEditorOpenEvent(
  detail: VaultEditorOpenDetail = {},
): CustomEvent<VaultEditorOpenDetail> {
  return new CustomEvent(VAULT_EDITOR_OPEN_EVENT, { detail });
}
