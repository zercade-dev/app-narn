import type { StringEntry } from './string-entry.js';

/**
 * A string entry that exists in the project store but is no longer present in
 * the most recently imported CSV. Carries a precomputed `translationCount`
 * (number of non-empty translation records) so UI can sort by "effort to redo".
 */
export interface OrphanEntry extends StringEntry {
  translationCount: number;
}

export type OrphanChangeClass = 'numbers-only' | 'cosmetic' | 'text';
export type OrphanMatchReason = 'same-key' | 'similar' | 'none' | 'not-evaluated';
export type OrphanReviewGroup = 'numbers-only' | 'text-changed' | 'no-match' | 'not-paired';
export type ProposalVerdict =
  'patched' | 'ai' | 'carried' | 'kept' | 'needs-review' | 'already-updated';
export type PatchFailureReason =
  'spelling-not-found' | 'count-mismatch' | 'ambiguous' | 'plural-crossing' | 'unknown-number';
export type ProposalReason = PatchFailureReason | 'lqa' | 'text-changed' | 'not-translatable';

export interface NumberChange {
  index: number;
  from: string;
  to: string;
}

/**
 * What a `kept` language becomes when the person takes the orphan's
 * translation instead of the target's own: worked out from the orphan's text
 * as any other language's proposal is, so `text` follows the same rules as
 * `LanguageProposal.proposedText`.
 */
export interface ProposalAlternative {
  verdict: Extract<ProposalVerdict, 'patched' | 'ai' | 'carried' | 'needs-review'>;
  text: string;
  reason?: ProposalReason;
}

/**
 * One language's proposed outcome for an orphan/target pair. For a
 * `needs-review` verdict `proposedText` is the text written flagged for
 * review: the orphan's text, or its draft with the numbers swapped when only
 * a plural form is in doubt. For `ai` it is the empty string. The reason of a
 * `needs-review` verdict is why the language needed the AI pass, or
 * `not-translatable` when the entry takes none.
 */
export interface LanguageProposal {
  language: string;
  orphanText: string;
  targetText: string;
  proposedText: string;
  verdict: ProposalVerdict;
  reason?: ProposalReason;
  /** For a `kept` language the orphan has text in: the outcome of choosing the orphan's text. */
  alternative?: ProposalAlternative;
}

export interface OrphanReviewTarget {
  id: string;
  sourceText: string;
  textKey?: string;
  similarity?: number;
}

export interface OrphanReviewPair {
  orphan: OrphanEntry;
  group: OrphanReviewGroup;
  matchReason: OrphanMatchReason;
  target?: OrphanReviewTarget;
  changeClass?: OrphanChangeClass;
  numberChanges?: NumberChange[];
  proposals: LanguageProposal[];
}

export interface OrphanReviewCounts {
  total: number;
  numbersOnly: number;
  textChanged: number;
  noMatch: number;
  notPaired: number;
  patchable: number;
  aiPass: number;
}

export interface OrphanReviewResponse {
  counts: OrphanReviewCounts;
  pairs: OrphanReviewPair[];
  aiAvailable: boolean;
}

export type OrphanPairProposal = Pick<
  OrphanReviewPair,
  'target' | 'changeClass' | 'numberChanges' | 'proposals'
>;

/**
 * One language's resolution. An `ai` decision writes the orphan's text, or
 * its `draft` when given, flagged for review until an AI pass replaces it.
 */
export type OrphanAcceptDecision =
  | { kind: 'text'; text: string; edited?: boolean }
  | { kind: 'ai'; draft?: string }
  | { kind: 'keep-target' };

export interface OrphanAiOptions {
  moduleId?: string;
  model?: string;
  reasoningEffort?: string;
}

export interface OrphanAcceptRequest {
  targetId: string;
  decisions: Record<string, OrphanAcceptDecision>;
  aiOptions?: OrphanAiOptions;
  aiReviewPatched?: boolean;
}

export interface OrphanAcceptResult {
  entry: StringEntry;
  aiLanguages: string[];
  patchedLanguages: string[];
  retranslateRunId?: string;
  retranslateError?: string;
  retranslateSkipped?: boolean;
  judgeRunId?: string;
}

export interface OrphanBulkAcceptRequest {
  items: Array<Pick<OrphanAcceptRequest, 'targetId' | 'decisions'> & { orphanId: string }>;
  aiOptions?: OrphanAiOptions;
  aiReviewPatched?: boolean;
}

export interface OrphanBulkAcceptResult {
  accepted: string[];
  failed: Array<{ orphanId: string; status: number; error: string }>;
  retranslateRunIds: string[];
  retranslateError?: string;
  judgeRunId?: string;
}
