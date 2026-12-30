/**
 * The rows of the vault editor: what each one starts with, and what saving
 * them changes in the vault.
 */
import type { KeyInfo, KeyInfoMap, KeyInfoPatch, KeyTier } from '@zercade-dev/narn-shared';
import { keyFacts, tierFromKey } from '../../lib/key-facts.js';

export interface VaultRow {
  key: string;
  value: string;
  /** True for rows representing existing keys (value is empty placeholder until user types). */
  existing: boolean;
  /** True when user marks the row for deletion. */
  remove: boolean;
  /**
   * True once the user has explicitly chosen to overwrite an existing key's
   * value. Until then the row's value input stays disabled, so a stray
   * keystroke cannot silently rewrite a stored credential. Meaningless on
   * non-existing rows, which are editable from the start.
   */
  replacing?: boolean;
  /** What the user calls the key, empty for no name. */
  name: string;
  /** The choice in the row, absent while it is open. */
  tier?: KeyTier;
  /** True once saving had to wait for this row's choice. */
  tierAsked?: boolean;
}

/**
 * The choice a row has while it waits for a new key value. Where only the user
 * can tell, it is open: the mark of the old key says nothing about the new one.
 */
function tierForNewValue(key: string, current?: KeyTier): KeyTier | undefined {
  const { ask } = keyFacts(key);
  if (ask === 'required') return undefined;
  return current ?? (ask === 'preset-billed' ? 'billed' : undefined);
}

export function newRow(key = ''): VaultRow {
  return {
    key,
    value: '',
    existing: false,
    remove: false,
    name: '',
    tier: tierForNewValue(key),
  };
}

export function savedRow(key: string, info: KeyInfo | undefined): VaultRow {
  return {
    key,
    value: '',
    existing: true,
    remove: false,
    name: info?.name ?? '',
    tier: info?.tier,
  };
}

/** The row of a saved key once the user wants to replace its value. */
export function replacingRow(row: VaultRow): VaultRow {
  return { ...row, replacing: true, tier: tierForNewValue(row.key, row.tier) };
}

/** A new row with another key picked. What was chosen for the key before doesn't count for this one. */
export function rowWithKey(row: VaultRow, key: string): VaultRow {
  const isFirstPick = row.key === '' && keyFacts(key).ask !== 'from-key';
  const chosen = isFirstPick ? row.tier : undefined;
  return { ...row, key, tier: chosen ?? tierForNewValue(key), tierAsked: false };
}

/** The kind of key in the row: what a typed key says itself, else the choice. */
export function tierOfRow(row: VaultRow): KeyTier | undefined {
  return tierFromKey(keyFacts(row.key), row.value) ?? row.tier;
}

/** Whether the typed key can't be saved yet, because only the user can say what kind it is. */
export function needsTier(row: VaultRow): boolean {
  return (
    !row.remove &&
    row.value.length > 0 &&
    row.tier === undefined &&
    keyFacts(row.key).ask === 'required'
  );
}

/** What saving `rows` changes, compared with the names and marks in the vault. */
export function changesOf(
  rows: readonly VaultRow[],
  saved: KeyInfoMap,
): { updates: Record<string, string | null>; keyInfo: KeyInfoPatch } {
  const updates: Record<string, string | null> = {};
  const keyInfo: KeyInfoPatch = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) continue;
    if (row.remove) {
      updates[key] = null;
      continue;
    }
    const hasValue = row.value.length > 0;
    if (hasValue) updates[key] = row.value;
    else if (!row.existing) continue; // No value, no new key.

    const before = saved[key];
    const name = row.name.trim();
    // An entry replaces the saved one as a whole. "Replace" alone empties the
    // choice on screen, so without a new value the saved mark goes along.
    const tier = tierOfRow(row) ?? (hasValue ? undefined : before?.tier);
    if (hasValue || name !== (before?.name ?? '') || tier !== before?.tier) {
      keyInfo[key] = { ...(name ? { name } : {}), ...(tier ? { tier } : {}) };
    }
  }
  return { updates, keyInfo };
}
