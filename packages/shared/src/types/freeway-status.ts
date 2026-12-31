/**
 * What `GET /api/freeway/status` says about each provider's key. The server
 * decides which key NARN Freeway uses, and the interface shows that decision.
 */
import type { KeyTier } from './key-info.js';

/** Why NARN Freeway leaves a provider out. */
export type FreewayLeftOutReason =
  /** The vault isn't open, so nothing is known about keys. */
  | 'locked'
  // Somebody chose an instance.
  | 'instance-gone'
  | 'instance-off'
  // Freeway picks one by itself.
  | 'own-key-elsewhere'
  | 'off'
  | 'no-key'
  // Either way.
  /** Of the chosen instance, or of the default one if somebody picked a key for it. */
  | 'instance-no-key'
  | 'billed'
  | 'rejected';

export interface FreewayStatusProvider {
  providerKey: string;
  moduleId: string;
  /** The instance somebody chose, also if it no longer exists. */
  chosenId?: string;
  /** Switched off in the Freeway panel. */
  disabled: boolean;
  /** The module Freeway uses, or the one `leftOut` is about. */
  pickedModuleId?: string;
  /** Absent if Freeway can use the provider. */
  leftOut?: FreewayLeftOutReason;
  /** The key of `pickedModuleId`. */
  key?: { source: 'own' | 'global'; name?: string; tier?: KeyTier };
  /** The vault key to add, look at or replace. Absent if the chosen instance was deleted. */
  keyName?: string;
  /** Whether the provider or any of its instances has a key. */
  hasAnyKey: boolean;
  /** The key in use has no mark, and here the mark decides something. */
  needsMark: boolean;
  /** The vault keys this provider refused, of all its instances. */
  rejectedKeys: string[];
  /** How the provider's free keys end, where the key itself says what kind it is. */
  freeKeySuffix?: string;
}
