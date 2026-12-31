/**
 * Pure input/output shapes for the Freeway decision core. A BucketView is an
 * immutable point-in-time snapshot of one candidate (module, model) bucket —
 * assembled by the dispatch layer from the free-tier snapshot and the quota
 * ledger; nothing in M32 reads storage directly.
 */
import type { FreewayLeftOutReason, KeyTier } from '@zercade-dev/narn-shared';
import type { FreewayBucketStats, FreewayCooldownReason } from '../../storage/types.js';

export type { FreewayLeftOutReason };

/** The `disabledReason` a bucket carries while a provider has rejected its key (cleared when the key is rewritten). */
export const FREEWAY_BAD_CREDENTIALS_REASON = 'bad credentials';

/** What Freeway has to know about a module or instance before it uses its key. */
export interface FreewayModuleStatus {
  credentialed: boolean;
  enabled: boolean;
  /** Whether the key is the instance's own or the provider's global one. */
  keySource?: 'own' | 'global';
  /** What the key is called in the vault, to tell which modules share one. */
  vaultKey?: string;
  /** Somebody picked a key for this instance, whether it is there or not. */
  namesKey?: boolean;
  keyTier?: KeyTier;
  /** The vault isn't open, so `credentialed` says nothing. */
  locked?: boolean;
}

/** `moduleId` is the module Freeway uses, or the one `leftOut` is about. Usable means `leftOut` is absent. */
export interface FreewayPick {
  moduleId?: string;
  leftOut?: FreewayLeftOutReason;
}

export type DifficultyBand = 1 | 2 | 3 | 4;

export interface BucketView {
  /** `'<baseModuleId>::<modelId>'` */
  bucketKey: string;
  /**
   * The snapshot's base module id — always, even when the workspace serves
   * this bucket through a named instance. This is what keys the quota ledger
   * (`bucketKey`), never the id to instantiate; use `dispatchModuleId` for
   * that.
   */
  moduleId: string;
  /**
   * The module/instance id to instantiate for this bucket. Differs from
   * `moduleId` (always the snapshot's base id, which keys the quota ledger)
   * when the workspace configured the provider as a named instance. Absent
   * means the base id itself serves this bucket — every dispatch site reads
   * `dispatchModuleId ?? moduleId`. `loadBucketViews` always sets it
   * explicitly; it is optional here only so the many pre-existing BucketView
   * test fixtures don't all need a mechanical update.
   */
  dispatchModuleId?: string;
  /** Free-tier snapshot provider key ('google', 'groq', 'deepl', …). */
  providerKey: string;
  modelId: string;
  qualityTier: 1 | 2 | 3 | 4;
  maxBatch: number;
  /** Snapshot charBudget (see FreeTierModel); absent → legacy flat sizing. */
  charBudget?: number;
  /** Snapshot batchCeiling (see FreeTierModel); absent → maxBatch caps. */
  batchCeiling?: number;
  weakLanguages?: string[];
  /** Snapshot langScores (see FreeTierModel); absent → unmeasured. */
  langScores?: Record<string, number>;
  /** Snapshot speed per delivered string; absent → unmeasured. */
  speedMsPerString?: number;
  /** Snapshot langPassPriors; absent → curated tier×band prior applies. */
  langPassPriors?: Record<string, number>;
  /** Snapshot blockedLanguages; never eligible for these target languages. */
  blockedLanguages?: string[];
  /** Snapshot provider supportsMixedBatch, threaded for the M9 packer. */
  mixedBatch?: boolean;
  /**
   * Day-scale request stock: headroom in the rpd window. For char-only
   * providers the monthly window governs remainingChars instead, and
   * remainingRequests carries a large sentinel.
   */
  remainingRequests: number;
  /** DeepL-style char headroom; undefined for request-limited providers. */
  remainingChars?: number;
  /** Set when the provider has a shared day-scale pool; equals providerKey. */
  poolKey?: string;
  /** Shared-pool day headroom: sharedLimits rpd minus the provider-wide spend. */
  poolRemainingRequests?: number;
  /** rpm headroom for the current minute. Undefined when the model declares no rpm. */
  remainingMinuteRequests?: number;
  /** tpm headroom for the current minute. Undefined when the model declares no tpm. */
  remainingMinuteTokens?: number;
  /** Epoch ms when the current minute window rolls over. Undefined when neither rpm nor tpm applies. */
  minuteResetAt?: number;
  /** Shared-pool rpm headroom, when the provider declares sharedLimits rpm. */
  poolRemainingMinuteRequests?: number;
  /**
   * Declared per-minute request ceiling from the snapshot — the value the
   * window refills TO at each rollover, as distinct from
   * `remainingMinuteRequests`, which is what is LEFT of the CURRENT window.
   * Undefined when the model declares no rpm.
   */
  rpm?: number;
  /**
   * Declared per-minute token ceiling from the snapshot — the ceiling
   * `remainingMinuteTokens` counts down from within the current window.
   * Undefined when the model declares no tpm.
   */
  tpm?: number;
  /**
   * Declared shared-pool per-minute request ceiling (`sharedLimits` rpm) —
   * the ceiling `poolRemainingMinuteRequests` counts down from within the
   * current window. Undefined when the provider declares no shared rpm.
   */
  poolRpm?: number;
  /** Epoch ms when the day-scale window above (rpd, or the monthly char window) resets. */
  nextResetAt: number;
  /**
   * Day-window token tallies backing `projectedRequestTokens`' observed
   * ratio — the governing day-scale cell (rpd, or the monthly char window
   * for a char-only provider). Optional so pre-existing fixtures that don't
   * care about token projection don't all need updating; `loadBucketViews`
   * always sets them, and an absent tally reads as the function's cold-start
   * case.
   */
  dayInputTokens?: number;
  dayOutputTokens?: number;
  cooldownUntil?: number;
  /** Set when a provider failure caused the cooldown; absent means a quota wait. */
  cooldownReason?: FreewayCooldownReason;
  /** Why the bucket is out of play; {@link FREEWAY_BAD_CREDENTIALS_REASON} while its key is rejected. */
  disabledReason?: string;
  stats: FreewayBucketStats;
}

export interface FreewayJob {
  entryId: string;
  /**
   * Must be a normalized language code matching the free-tier snapshot's
   * weakLanguages entries and the hardness sets: weak-language checks are
   * exact-match, while hardness falls back to the base subtag.
   */
  targetLanguage: string;
  sourceText: string;
  /** Placeholders/masks detected in the source (masking density signal). */
  maskCount: number;
  hasLengthLimit: boolean;
  glossaryTermCount: number;
  tone?: string;
}

export interface JobGroup {
  targetLanguage: string;
  band: DifficultyBand;
  jobs: FreewayJob[];
}

export interface Assignment {
  group: JobGroup;
  bucketKey: string;
  /** The module/instance id to instantiate — the winning bucket's `dispatchModuleId` (falling back to its base `moduleId`), never the bare base when an instance actually serves it. */
  moduleId: string;
  modelId: string;
  batchSize: number;
  estimatedRequests: number;
  /**
   * Set when this assignment relaxed the group's band floor. `fromTier` is
   * the group's target; `toTier` is the serving bucket's tier.
   * `waitedAlternativeMs` is the wait for a qualified bucket, or null when
   * no bucket can ever meet the target.
   */
  degraded?: { fromTier: number; toTier: number; waitedAlternativeMs: number | null };
}

export interface RunPlan {
  assignments: Assignment[];
  /**
   * Groups that do not fit today's quota; resumeAt = soonest useful reset.
   * `reason` is set when that reset is a provider-error cooldown running out.
   */
  deferred: { group: JobGroup; resumeAt: number; reason?: FreewayCooldownReason }[];
  /** Groups that need consent to use the best currently available lower tier. */
  needsConfirmation: {
    group: JobGroup;
    bestTier: number;
    bestModelId: string;
    resumeAt: number | null;
    /** The best available lower-tier choice is Too slow. */
    bestIsTooSlow?: true;
  }[];
  /** Groups no bucket can EVER serve (no eligible tier/provider at all). */
  blocked: JobGroup[];
}
