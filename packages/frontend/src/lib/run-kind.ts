/**
 * Shared run predicates. Centralizes the "is this run a translation run" and
 * "is this run still active" checks that were otherwise reimplemented (with
 * subtly different blacklists/whitelists) across the run, review, filter, and
 * category surfaces.
 */
import {
  RunStatusCode,
  isTranslationRunKind,
  hasRunDetailsKind,
  type RunStatus,
} from '@zercade-dev/narn-shared';

/** Sentence saying what became of a repeated-failure notice's requests (namespace `strings`). */
export const PROVIDER_FAILURE_ROUTING_KEY = {
  rerouted: 'runs.providerFailureRerouted',
  retrying: 'runs.providerFailureRetrying',
  none: 'runs.providerFailureNotRerouted',
} as const;

/**
 * Joins a notice's summary, which ends with the provider's message, to its routing
 * sentence on one line. Provider messages often stop without punctuation, and the
 * two would read as one sentence.
 */
export function joinProviderFailureSentences(
  message: string,
  summary: string,
  routing: string,
): string {
  const closed = /[.!?。！？…]["'”’)）」]*$/.test(message.trimEnd());
  return `${summary}${closed ? ' ' : ' — '}${routing}`;
}

/**
 * User-facing run "type" i18n key (namespace `strings`), derived from the run's
 * kind via `runTypeLabel`. Lives here rather than beside the run-status tint
 * tokens because it is consumed by the run STORE (the failure toast) as well as
 * by the Activity table and its mobile counterpart — a store must not import
 * from `components/`.
 */
export const RUN_TYPE_KEY = {
  translation: 'runs.typeTranslation',
  'translation-ai-review': 'runs.typeTranslationAiReview',
  'source-ai-review': 'runs.typeSourceAiReview',
  'glossary-generation': 'runs.typeGlossaryGeneration',
  'category-generation': 'runs.typeCategoryGeneration',
  'relink-retranslate': 'runs.typeRelinkRetranslate',
  'orphan-ai-draft': 'runs.typeOrphanAiDraft',
  'stage-details-translation': 'runs.typeStageDetailsTranslation',
  'agent-translation': 'runs.typeAgentTranslation',
} as const;

/** Whether a run is a chat-session usage record (`kind === 'chat'`). */
export function isChatRun(run: Pick<RunStatus, 'kind'>): boolean {
  return run.kind === 'chat';
}

/**
 * Whether a run produced translations. Allowlist by design: a run is a
 * translation run only when its kind is `'translate'` (or absent, for legacy
 * runs persisted before `kind` existed). Every other kind (judge,
 * source-review, glossary-gen, category-gen) is excluded — a blacklist would
 * silently leak any future kind (this is exactly how `glossary-gen` once leaked
 * into the string-filter and judge-target lists). Delegates to the shared
 * `isTranslationRunKind` so the server's run-revert guard can never drift from
 * this predicate.
 */
export function isTranslationRun(run: RunStatus): boolean {
  return isTranslationRunKind(run.kind);
}

/**
 * Whether a run persists a run-details sidecar (and is revertible): a
 * translation run, a relink-retranslate run or an agent run. Delegates to the
 * shared `hasRunDetailsKind` so the server's revert guard can never drift from
 * the UI's gating.
 */
export function hasRunDetails(run: RunStatus): boolean {
  return hasRunDetailsKind(run.kind);
}

export type FinishedRunStatus =
  typeof RunStatusCode.Completed | typeof RunStatusCode.Failed | typeof RunStatusCode.Cancelled;

/** Whether a run with this status has ended. A paused one has not, though it is not active either. */
export function isFinishedRunStatus(status: unknown): status is FinishedRunStatus {
  return (
    status === RunStatusCode.Completed ||
    status === RunStatusCode.Failed ||
    status === RunStatusCode.Cancelled
  );
}

/**
 * Whether a run stands still because everything it still lacks waits for free
 * quota, or for the person to accept another model. The same rule as the
 * server's `isParkedForQuota`: a run paused by hand can have a part of it
 * waiting while the rest is still on its way.
 */
export function isWaitingForQuota(run: RunStatus): boolean {
  const waiting = run.waitingForQuota;
  if (run.status !== RunStatusCode.Paused || !waiting) return false;
  const parked = waiting.pairCount ?? waiting.pairs.length;
  const corrections = run.pendingCorrectionCount ?? run.pendingCorrections?.length ?? 0;
  return run.completed + run.failed + parked + corrections >= run.total;
}

/** Whether a run is still in flight (pending / queued / running). */
export function isRunActive(run: RunStatus): boolean {
  return (
    run.status === RunStatusCode.Pending ||
    run.status === RunStatusCode.Queued ||
    run.status === RunStatusCode.Running
  );
}
