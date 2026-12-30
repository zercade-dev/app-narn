import type { OrphanAiDraftRecord, StringEntry } from './string-entry.js';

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

/** An AI draft as the review shows it: what the person accepts or edits. */
export type OrphanAiDraft = Pick<
  OrphanAiDraftRecord,
  'state' | 'runId' | 'text' | 'moduleId' | 'model' | 'freewayTier' | 'largeRewrite' | 'error'
>;

/**
 * One language's proposed outcome for an orphan/target pair. For a
 * `needs-review` verdict `proposedText` is the text written flagged for
 * review: the orphan's text, or its draft with the numbers swapped when only
 * a plural form is in doubt. For `ai` it is the empty string. The reason of a
 * `needs-review` verdict is why the language needed AI, or `not-translatable`
 * when the entry takes none.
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
  /**
   * The language's AI draft, when one was generated for this target and these
   * texts, whatever the verdict: the person may ask for a draft of any row.
   */
  aiDraft?: OrphanAiDraft;
}

export interface OrphanReviewTarget {
  id: string;
  sourceText: string;
  textKey?: string;
  similarity?: number;
  /**
   * Set when the target takes no AI pass (it is ignored, inherits the
   * orphan's ignore, or is not marked for translation): no row of the pair
   * can be drafted.
   */
  noAiPass?: true;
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
 * Names the AI draft a `text` decision accepts unedited. The server writes it
 * as an AI translation only when it matches the draft it stored for that
 * orphan and language, text included; otherwise the text is a manual one.
 */
export interface OrphanDraftProvenance {
  moduleId: string;
  model?: string;
  freewayTier?: number;
}

/**
 * One language's resolution. An `ai` decision writes the orphan's text, or
 * its `draft` when given, flagged for review: no AI draft was accepted for
 * it. A `text` decision with `provenance` accepts an AI draft as it is.
 */
export type OrphanAcceptDecision =
  | { kind: 'text'; text: string; edited?: boolean; provenance?: OrphanDraftProvenance }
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
  /** Language code the AI review of the patched translations writes in; English without one. */
  responseLanguage?: string;
  /** Sends the accepted AI drafts to manual review, tagged as from an orphan. */
  draftsToReview?: boolean;
}

export interface OrphanAcceptResult {
  entry: StringEntry;
  /** Languages carried over flagged for review because no AI draft was accepted for them. */
  aiLanguages: string[];
  patchedLanguages: string[];
  judgeRunId?: string;
}

export interface OrphanBulkAcceptRequest {
  items: Array<Pick<OrphanAcceptRequest, 'targetId' | 'decisions'> & { orphanId: string }>;
  aiOptions?: OrphanAiOptions;
  aiReviewPatched?: boolean;
  /** Language code the AI review of the patched translations writes in; English without one. */
  responseLanguage?: string;
  /** Sends the accepted AI drafts of every item to manual review, tagged as from an orphan. */
  draftsToReview?: boolean;
}

export interface OrphanBulkAcceptResult {
  accepted: string[];
  failed: Array<{ orphanId: string; status: number; error: string }>;
  judgeRunId?: string;
}

/** Asks for AI drafts of some languages of some orphans, each on its target. */
export interface OrphanDraftsRequest {
  /**
   * The orphans to draft, each on its target. A language whose draft is
   * ready is drafted again only with `regenerate`; one whose draft is being
   * made never is. Only languages the review sends to AI are drafted, unless
   * the item is `picked`: then every listed language with an old translation
   * is, whatever its proposal.
   */
  items: Array<{
    orphanId: string;
    targetId: string;
    languages: string[];
    regenerate?: boolean;
    picked?: boolean;
  }>;
  aiOptions?: OrphanAiOptions;
}

export interface OrphanDraftsResult {
  /** The runs making the drafts; each shows in the Activity tab. */
  runIds: string[];
  /** The orphans whose drafts are being made, each with the run and the languages it drafts. */
  started: Array<{ orphanId: string; runId: string; languages: string[] }>;
  /** The orphans whose drafts could not start, each with the reason. */
  failed: Array<{ orphanId: string; error: string }>;
}
