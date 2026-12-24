import { Router } from 'express';
import { z } from 'zod';
import type {
  CsvCollection,
  OrphanAcceptDecision,
  OrphanAcceptRequest,
  OrphanAcceptResult,
  OrphanAiOptions,
  OrphanBulkAcceptResult,
  OrphanDraftsResult,
  ProjectAccess,
  RunEntryLanguagePair,
  StringEntry,
} from '@zercade-dev/narn-shared';
import {
  PSEUDO_LANGUAGE_CODE,
  entryCollection,
  isExcludedFromAi,
  toErrorMessage,
} from '@zercade-dev/narn-shared';
import { orphanManager, type AcceptOrphanOutcome } from '../modules/M11-orphan-manager.js';
import { getOrphanIds, removeOrphanId } from '../modules/orphan-id-store.js';
import {
  relinkRetranslateEngine,
  type RelinkDraftRequest,
} from '../modules/M30-relink-retranslate-engine.js';
import { logger } from '../modules/M15-console-logger.js';
import {
  buildOrphanReview,
  isActiveRunStatus,
  proposalsForPair,
  type DraftRunStatus,
} from '../services/orphan-review.js';
import { draftInputKey, takesAiPass } from '../services/orphan-drafts.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../http/index.js';
import { requireUnlockedVault } from '../middleware/require-vault.js';
import { getSessionId } from '../middleware/session.js';
import { projectIdParam } from '../middleware/path-params.js';
import { idSchema } from './shared-schemas.js';
import { getProjectStore, getStringStore } from '../storage/registry.js';
import { assertProjectAccess } from '../middleware/authz.js';
import { EntryNotFoundError, ValidationError } from '../types/errors.js';
import { resolveRecordManualEdits } from './strings.js';

export const orphansRouter: Router = Router();

// Validate the project id against path traversal for every route below — runs
// whenever `:id` is matched so no handler can reach a store with a hostile id.
orphansRouter.param('id', projectIdParam);

// GET /api/projects/:id/orphans — the entries stamped orphanedAt.
orphansRouter.get(
  '/:id/orphans',
  asyncHandler(async (req, res) => {
    const orphans = await orphanManager.listOrphans(req.params.id as string);
    res.json(orphans);
  }),
);

// DELETE /api/projects/:id/orphans/:entryId — 404 for an entry that is not
// stamped as an orphan, which the manager refuses to delete.
orphansRouter.delete(
  '/:id/orphans/:entryId',
  requireUnlockedVault,
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    await assertProjectAccess(projectId, { type: 'manage' });
    await orphanManager.deleteOrphan(projectId, req.params.entryId as string);
    removeOrphanId(projectId, req.params.entryId as string);
    res.status(204).send();
  }),
);

const bulkDeleteSchema = z.object({ ids: z.array(z.string()).min(1) });

// POST /api/projects/:id/orphans/bulk-delete
orphansRouter.post(
  '/:id/orphans/bulk-delete',
  requireUnlockedVault,
  validateBody(bulkDeleteSchema),
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    await assertProjectAccess(projectId, { type: 'manage' });
    const { ids } = req.body as z.infer<typeof bulkDeleteSchema>;
    const deleted: string[] = [];
    for (const entryId of ids) {
      try {
        await orphanManager.deleteOrphan(projectId, entryId);
        removeOrphanId(projectId, entryId);
        deleted.push(entryId);
      } catch {
        // skip entries that no longer exist or are not stamped as orphans
      }
    }
    res.json({ deleted });
  }),
);

export const relinkSchema = z.object({
  newSourceId: z.string().min(1),
  /** 'empty-only' (default) fills only missing target slots; 'all' overwrites every language the orphan has. */
  overrideMode: z.enum(['all', 'empty-only']).optional(),
  /** When true, kicks off a background AI retranslate pass after the merge (see M30). */
  retranslateWithAi: z.boolean().optional(),
  /** Module/model/effort for the AI pass; meaningful only with retranslateWithAi. */
  moduleId: idSchema.min(1).optional(),
  model: idSchema.min(1).optional(),
  reasoningEffort: idSchema.min(1).optional(),
});

// POST /api/projects/:id/orphans/:orphanId/relink
orphansRouter.post(
  '/:id/orphans/:orphanId/relink',
  requireUnlockedVault,
  validateBody(relinkSchema),
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    await assertProjectAccess(projectId, { type: 'manage' });
    const orphanId = req.params.orphanId as string;
    const { newSourceId, overrideMode, retranslateWithAi, moduleId, model, reasoningEffort } =
      req.body as z.infer<typeof relinkSchema>;

    // Capture the orphan's OLD source text and BOTH entries' translations
    // BEFORE relinkOrphan mutates them — relink deletes the orphan row and
    // merges its texts onto the target, so this is the only moment the AI
    // retranslate pass can see the true previous-source translations (the
    // orphan's, all languages) and the target's own pre-merge texts (see M30
    // buildEditTransferContext). Only fetched when actually requested, to
    // avoid extra reads on the common (non-AI) path.
    const textsByLanguage = (entry: { translations?: StringEntry['translations'] }) =>
      Object.fromEntries(
        Object.entries(entry.translations ?? {}).flatMap(([lang, rec]) =>
          rec?.text ? [[lang, rec.text]] : [],
        ),
      );
    let orphanSourceText: string | undefined;
    let previousTranslations: Record<string, string> | undefined;
    let currentTranslations: Record<string, string> | undefined;
    if (retranslateWithAi) {
      const orphanEntry = await getStringStore().getById(projectId, orphanId);
      const targetEntry = await getStringStore().getById(projectId, newSourceId);
      orphanSourceText = orphanEntry.sourceText;
      previousTranslations = textsByLanguage(orphanEntry);
      currentTranslations = textsByLanguage(targetEntry);
    }

    const updated = await orphanManager.relinkOrphan(
      projectId,
      orphanId,
      newSourceId,
      overrideMode ?? 'empty-only',
    );
    removeOrphanId(projectId, orphanId);

    // The AI retranslate pass is a background run (Activity tab), started
    // AFTER the relink itself succeeds. A failure to start it (e.g. no
    // AI-capable module enabled — RelinkRetranslateNotPossibleError) must not
    // fail the relink that already happened; surface it on the response
    // instead of letting it propagate to the central error handler.
    let retranslateRunId: string | undefined;
    let retranslateError: string | undefined;
    const retranslateSkipped = retranslateWithAi === true && updated.needsTranslation === false;
    if (retranslateWithAi && !retranslateSkipped && orphanSourceText !== undefined) {
      try {
        const sessionId = getSessionId(res);
        const result = await relinkRetranslateEngine.enqueue(
          projectId,
          {
            entryId: newSourceId,
            oldSourceText: orphanSourceText,
            ...(previousTranslations ? { previousTranslations } : {}),
            ...(currentTranslations ? { currentTranslations } : {}),
            ...(moduleId ? { moduleId } : {}),
            ...(model ? { model } : {}),
            ...(reasoningEffort ? { reasoningEffort } : {}),
          },
          sessionId,
        );
        retranslateRunId = result.runId;
      } catch (err) {
        retranslateError = err instanceof Error ? err.message : String(err);
      }
    }

    res.json({
      ...updated,
      ...(retranslateRunId ? { retranslateRunId } : {}),
      ...(retranslateError ? { retranslateError } : {}),
      ...(retranslateSkipped ? { retranslateSkipped } : {}),
    });
  }),
);

// GET /api/projects/:id/orphans/candidates — live entries usable as relink targets
// Optional `?orphanId=` ranks the candidates by pg_trgm similarity of THEIR
// sourceText to that orphan's sourceText (source-to-source only — never
// against translations), most-similar first; the frontend's search box further
// narrows client-side on top of this ranking. Without `orphanId` (legacy/
// back-compat callers), falls back to the unranked full list.
orphansRouter.get(
  '/:id/orphans/candidates',
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    const excludeIds = getOrphanIds(projectId);
    const orphanId = typeof req.query.orphanId === 'string' ? req.query.orphanId : undefined;

    if (orphanId) {
      const store = getStringStore();
      const orphan = await store.getById(projectId, orphanId);
      const collection = entryCollection(orphan);
      const ranked = await store.rankBySourceSimilarity(
        projectId,
        orphan.sourceText,
        [...excludeIds, orphanId],
        collection,
      );
      // A re-imported client row keeps its key but gets a new id, so the live
      // string with the orphan's key is the likely target. Look it up directly
      // so it leads the list even when similarity would drop it from the top.
      const suggestedEntry =
        collection === 'client' && orphan.textKey != null
          ? (await store.load(projectId)).find(
              (e) =>
                e.id !== orphanId &&
                e.textKey === orphan.textKey &&
                e.orphanedAt == null &&
                !excludeIds.includes(e.id) &&
                entryCollection(e) === 'client',
            )
          : undefined;
      if (suggestedEntry) {
        res.json([
          {
            id: suggestedEntry.id,
            sourceText: suggestedEntry.sourceText,
            textKey: suggestedEntry.textKey,
            suggested: true,
          },
          ...ranked.filter((c) => c.id !== suggestedEntry.id),
        ]);
        return;
      }
      res.json(ranked);
      return;
    }

    const collection: CsvCollection = req.query.collection === 'client' ? 'client' : 'main';
    const excluded = new Set(excludeIds);
    const entries = await getStringStore().load(projectId);
    res.json(
      entries
        .filter(
          (e) => !excluded.has(e.id) && e.orphanedAt == null && entryCollection(e) === collection,
        )
        .map((e) => ({
          id: e.id,
          sourceText: e.sourceText,
          ...(e.textKey != null ? { textKey: e.textKey } : {}),
        })),
    );
  }),
);

const aiOptionsSchema = z.object({
  moduleId: idSchema.min(1).optional(),
  model: idSchema.min(1).optional(),
  reasoningEffort: idSchema.min(1).optional(),
});

/** The AI draft a `text` decision accepts as it is; checked against the stored draft. */
const provenanceSchema = z.object({
  moduleId: idSchema.min(1),
  model: idSchema.min(1).optional(),
  freewayTier: z.number().int().min(1).max(4).optional(),
});

/**
 * One language's resolution. An empty `text` passes here and is refused by
 * the accept itself, so in a bulk request it fails only its own item.
 */
const decisionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    text: z.string(),
    edited: z.boolean().optional(),
    provenance: provenanceSchema.optional(),
  }),
  z.object({ kind: z.literal('ai'), draft: z.string().optional() }),
  z.object({ kind: z.literal('keep-target') }),
]);

export const acceptSchema = z.object({
  targetId: z.string().min(1),
  /** The resolution for each language, keyed by language code. */
  decisions: z.record(z.string(), decisionSchema),
  /** Module, model and effort for the AI review the accept starts. */
  aiOptions: aiOptionsSchema.optional(),
  /** Also queues an AI review of the translations the accept patched. */
  aiReviewPatched: z.boolean().optional(),
  /** Language code that review writes its findings in; absent or 'en' = English. */
  responseLanguage: z.string().min(1).optional(),
  /** Sends the accepted AI drafts to manual review, tagged as from an orphan. */
  draftsToReview: z.boolean().optional(),
});

export const bulkAcceptSchema = z.object({
  /**
   * The orphans to accept, each with its target and decisions. An item's own
   * AI options or review flag are dropped: one module serves the whole AI
   * review, so the request's apply to every item.
   */
  items: z
    .array(
      acceptSchema
        .pick({ targetId: true, decisions: true })
        .extend({ orphanId: z.string().min(1) }),
    )
    .min(1)
    .max(500),
  aiOptions: aiOptionsSchema.optional(),
  aiReviewPatched: z.boolean().optional(),
  responseLanguage: z.string().min(1).optional(),
  draftsToReview: z.boolean().optional(),
});

export const draftsSchema = z.object({
  /** The orphans to draft, each on its target, with the languages to draft. */
  items: z
    .array(
      z.object({
        orphanId: z.string().min(1),
        targetId: z.string().min(1),
        languages: z.array(z.string().min(1)).min(1),
        regenerate: z.boolean().optional(),
        /** Drafts the listed languages whatever their proposal, as the person picked them. */
        picked: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(500),
  aiOptions: aiOptionsSchema.optional(),
});

/**
 * Orphans per draft run. A run sends one provider call per orphan, two at a
 * time, under a 10-minute wall-clock ceiling, so a much larger run could time
 * out before its last orphans.
 */
const DRAFT_RUN_SIZE = 40;

/**
 * Refuses (404) an `orphanId` that is not an orphan, that is, not stamped
 * `orphanedAt`: an accept deletes it, so a live entry must never pass. The
 * in-memory list of the last import is not consulted: every import stamps the
 * ids it lists, so the two differ only when the list is stale (after a
 * snapshot restore, say). A stamped target is refused where the pair is
 * worked out.
 */
async function assertOrphan(projectId: string, orphanId: string): Promise<void> {
  const orphan = await getStringStore().getById(projectId, orphanId);
  if (orphan.orphanedAt == null) throw new EntryNotFoundError(orphanId);
}

/**
 * Whether the manual-edit audit records the accept's edits, as it would an
 * editor save. Looked up on first use, at most once per request.
 */
function manualEditAudit(projectId: string, access: ProjectAccess): () => Promise<boolean> {
  let audit: Promise<boolean> | undefined;
  return () =>
    (audit ??= getProjectStore()
      .loadProject(projectId)
      .then((project) => resolveRecordManualEdits(projectId, project, access)));
}

/** Accepts one orphan onto its target and stops tracking it. */
async function acceptOne(
  projectId: string,
  orphanId: string,
  request: {
    targetId: string;
    decisions: Record<string, OrphanAcceptDecision>;
    draftsToReview?: boolean;
  },
  recordManualEdits: () => Promise<boolean>,
): Promise<AcceptOrphanOutcome> {
  await assertOrphan(projectId, orphanId);
  // Whether a text is the person's own is settled by the manager, which asks
  // for the audit setting only then.
  const outcome = await orphanManager.acceptOrphan(projectId, orphanId, {
    targetId: request.targetId,
    decisions: request.decisions,
    draftsToReview: request.draftsToReview,
    recordManualEdits,
  });
  removeOrphanId(projectId, orphanId);
  return outcome;
}

function patchedPairs(outcome: AcceptOrphanOutcome): RunEntryLanguagePair[] {
  return outcome.patchedLanguages.map((targetLanguage) => ({
    entryId: outcome.entry.id,
    targetLanguage,
  }));
}

/**
 * Starts one AI review of the patched pairs and returns its run id. A review
 * that cannot start is logged and never fails the accept. The judge engine is
 * imported here, only when a review is asked for: a static import would add it
 * to everything that imports this router.
 */
async function startPatchedReview(
  projectId: string,
  sessionId: string | undefined,
  pairs: RunEntryLanguagePair[],
  request: Pick<OrphanAcceptRequest, 'aiOptions' | 'responseLanguage'>,
): Promise<string | undefined> {
  try {
    const { judgeEngine } = await import('../modules/M25-judge-engine.js');
    const run = await judgeEngine.enqueue(projectId, undefined, sessionId, {
      pairs,
      ...request.aiOptions,
      ...(request.responseLanguage ? { responseLanguage: request.responseLanguage } : {}),
    });
    return run.runId;
  } catch (err) {
    logger.warn('orphan:review-patched-not-started', { projectId, error: toErrorMessage(err) });
    return undefined;
  }
}

/**
 * A bulk item's failure. A refusal, an error carrying a 4xx status (a missing
 * entry, a stale review, an invalid decision), keeps its status and message;
 * anything else is logged and reported without its details, as the error
 * handler answers it.
 */
function failureOf(
  projectId: string,
  orphanId: string,
  err: unknown,
): OrphanBulkAcceptResult['failed'][number] {
  const status = err instanceof Error ? (err as { statusCode?: unknown }).statusCode : undefined;
  if (err instanceof Error && typeof status === 'number' && status >= 400 && status < 500) {
    return { orphanId, status, error: err.message };
  }
  logger.error('orphan:accept-failed', { projectId, orphanId, error: toErrorMessage(err) });
  return { orphanId, status: 500, error: 'An internal error occurred' };
}

// GET /api/projects/:id/orphans/count — the entries stamped orphanedAt.
orphansRouter.get(
  '/:id/orphans/count',
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    await assertProjectAccess(projectId, { type: 'manage' });
    const count = await getStringStore().countOrphans(projectId);
    res.json({ count });
  }),
);

// GET /api/projects/:id/orphans/review — every orphan with the entry it most
// likely became and what each of its translations would become there.
// `?summary=1` returns the counts without pairs or proposals.
orphansRouter.get(
  '/:id/orphans/review',
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    await assertProjectAccess(projectId, { type: 'manage' });
    const aiAvailable = await relinkRetranslateEngine.canRetranslate(projectId, getSessionId(res));
    const review = await buildOrphanReview(projectId, {
      summaryOnly: req.query.summary === '1',
      aiAvailable,
      draftRunStatus,
    });
    res.json(review);
  }),
);

// GET /api/projects/:id/orphans/:orphanId/proposal?targetId= — the proposal for
// a target the person picked instead of the one the review paired.
orphansRouter.get(
  '/:id/orphans/:orphanId/proposal',
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    await assertProjectAccess(projectId, { type: 'manage' });
    const orphanId = req.params.orphanId as string;
    const targetId = typeof req.query.targetId === 'string' ? req.query.targetId : '';
    if (!targetId) throw new ValidationError('targetId is required');
    await assertOrphan(projectId, orphanId);
    const aiAvailable = await relinkRetranslateEngine.canRetranslate(projectId, getSessionId(res));
    res.json(
      await proposalsForPair(projectId, orphanId, targetId, { aiAvailable, draftRunStatus }),
    );
  }),
);

// POST /api/projects/:id/orphans/:orphanId/accept — writes what the review
// shows: patched and carried texts, edits, accepted AI drafts, and the
// languages without a draft carried over flagged for review. It starts no AI
// pass; AI drafts are made before, through the drafts route.
orphansRouter.post(
  '/:id/orphans/:orphanId/accept',
  requireUnlockedVault,
  validateBody(acceptSchema),
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    const access = await assertProjectAccess(projectId, { type: 'manage' });
    const body = req.body as z.infer<typeof acceptSchema>;
    const outcome = await acceptOne(
      projectId,
      req.params.orphanId as string,
      body,
      manualEditAudit(projectId, access),
    );
    const { entry, aiLanguages, patchedLanguages } = outcome;

    // The review is a background run started once the accept is written. One
    // that cannot start never fails the accept.
    const judgeRunId =
      body.aiReviewPatched === true && patchedLanguages.length > 0 && !isExcludedFromAi(entry)
        ? await startPatchedReview(projectId, getSessionId(res), patchedPairs(outcome), body)
        : undefined;

    const result: OrphanAcceptResult = {
      entry,
      aiLanguages,
      patchedLanguages,
      ...(judgeRunId ? { judgeRunId } : {}),
    };
    res.json(result);
  }),
);

// POST /api/projects/:id/orphans/accept-bulk
orphansRouter.post(
  '/:id/orphans/accept-bulk',
  requireUnlockedVault,
  validateBody(bulkAcceptSchema),
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    const access = await assertProjectAccess(projectId, { type: 'manage' });
    const body = req.body as z.infer<typeof bulkAcceptSchema>;
    // A target takes one orphan; a second would overwrite what the first wrote.
    const targets = new Set<string>();
    for (const { targetId } of body.items) {
      if (targets.has(targetId)) {
        throw new ValidationError(`two items accept onto the same target: ${targetId}`);
      }
      targets.add(targetId);
    }
    const recordManualEdits = manualEditAudit(projectId, access);
    const review = body.aiReviewPatched === true;

    // Each item stands alone: one that fails is reported and the others go on,
    // as a bulk delete does.
    const accepted: string[] = [];
    const failed: OrphanBulkAcceptResult['failed'] = [];
    const reviewPairs: RunEntryLanguagePair[] = [];
    for (const item of body.items) {
      let outcome: AcceptOrphanOutcome;
      try {
        outcome = await acceptOne(
          projectId,
          item.orphanId,
          { ...item, draftsToReview: body.draftsToReview },
          recordManualEdits,
        );
      } catch (err) {
        failed.push(failureOf(projectId, item.orphanId, err));
        continue;
      }
      accepted.push(item.orphanId);
      if (review && outcome.patchedLanguages.length > 0 && !isExcludedFromAi(outcome.entry)) {
        reviewPairs.push(...patchedPairs(outcome));
      }
    }

    // The request's options serve the review: one module serves a whole run.
    const judgeRunId =
      reviewPairs.length > 0
        ? await startPatchedReview(projectId, getSessionId(res), reviewPairs, body)
        : undefined;

    const result: OrphanBulkAcceptResult = {
      accepted,
      failed,
      ...(judgeRunId ? { judgeRunId } : {}),
    };
    res.json(result);
  }),
);

/** Non-empty translation texts keyed by language. */
function textsOf(entry: StringEntry): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const [lang, rec] of Object.entries(entry.translations)) {
    if (rec?.text) texts[lang] = rec.text;
  }
  return texts;
}

/**
 * The status the draft engine holds for a run. The engine keeps its runs in
 * memory, so a run a restart cut off is unknown to it and counts as ended.
 */
const draftRunStatus: DraftRunStatus = (runId) => relinkRetranslateEngine.getStatus(runId)?.status;

/** A reservation of an orphan language for a draft whose run has not started yet. */
interface PendingDraft {
  readonly pending: true;
}

/**
 * Who is drafting each orphan language in this process, keyed by project,
 * orphan and language: a request that reserved it and has not started its
 * run yet, or the run it started. A request reserves its languages before it
 * awaits anything more, so two requests close together never both draft
 * one: the second finds the first's reservation, or its run, even before the
 * run has marked the draft as generating.
 */
const draftOwners = new Map<string, PendingDraft | string>();

function draftKey(projectId: string, orphanId: string, language: string): string {
  return `${projectId}\0${orphanId}\0${language}`;
}

/** Whether the language is reserved, or was sent to a run that has not ended. */
function draftInFlight(key: string): boolean {
  const owner = draftOwners.get(key);
  if (owner === undefined) return false;
  if (typeof owner !== 'string') return true;
  if (isActiveRunStatus(draftRunStatus(owner))) return true;
  draftOwners.delete(key);
  return false;
}

/** Forgets the runs that have ended; a reservation stays until its request settles it. */
function pruneDraftOwners(): void {
  for (const [key, owner] of draftOwners) {
    if (typeof owner === 'string' && !isActiveRunStatus(draftRunStatus(owner))) {
      draftOwners.delete(key);
    }
  }
}

/** A draft request with the reservation of its languages. */
interface ReservedDraft {
  request: RelinkDraftRequest;
  reservation: PendingDraft;
}

/** Hands a request's reserved languages to its run, or frees them when it did not start. */
function settleDraftOwners(
  projectId: string,
  { request, reservation }: ReservedDraft,
  runId: string | undefined,
): void {
  for (const lang of request.languages ?? []) {
    const key = draftKey(projectId, request.draft.orphanId, lang);
    if (draftOwners.get(key) !== reservation) continue;
    if (runId === undefined) draftOwners.delete(key);
    else draftOwners.set(key, runId);
  }
}

/**
 * The draft request for one orphan on its target, its languages reserved for
 * it, or undefined when it has nothing to draft. Only a language with an old
 * translation that the review sends to AI is drafted, or any language with an
 * old translation when the person picked the item's languages; never the
 * pseudo-localization language, and never one whose draft is being made or is
 * reserved by another request; one whose draft is ready is drafted again only
 * when the item asks to regenerate. The caller must settle the reservation.
 * Refuses (404) an orphan that
 * is not one, and (400) a target that is the orphan, another collection's or
 * an orphan.
 */
async function draftRequest(
  projectId: string,
  item: z.infer<typeof draftsSchema>['items'][number],
  aiOptions: OrphanAiOptions,
): Promise<ReservedDraft | undefined> {
  if (item.orphanId === item.targetId) {
    throw new ValidationError('orphanId and targetId must differ');
  }
  const store = getStringStore();
  const orphan = await store.getById(projectId, item.orphanId);
  if (orphan.orphanedAt == null) throw new EntryNotFoundError(item.orphanId);
  // Refuses a target the review would not pair, as the proposal route does.
  // AI is taken to be available: whether it is, the run itself finds out.
  const { proposals } = await proposalsForPair(projectId, item.orphanId, item.targetId, {
    aiAvailable: true,
    draftRunStatus,
  });
  const target = await store.getById(projectId, item.targetId);
  // A target that takes no AI pass is never sent to a model, picked or not.
  const aiAllowed = takesAiPass(orphan, target);
  const byLanguage = new Map(proposals.map((proposal) => [proposal.language, proposal]));
  const previousTranslations = textsOf(orphan);
  // From here to the return nothing is awaited: the check and the
  // reservation happen at once, so no other request can slip in between.
  const languages = item.languages.filter((lang) => {
    const proposal = byLanguage.get(lang);
    if (!proposal || !previousTranslations[lang]) return false;
    // The pseudo-localization language never goes to a model.
    if (lang === PSEUDO_LANGUAGE_CODE) return false;
    const sentToAi = proposal.verdict === 'ai' || proposal.alternative?.verdict === 'ai';
    if (!sentToAi && (item.picked !== true || !aiAllowed)) return false;
    const state = proposal.aiDraft?.state;
    if (state === 'generating' || draftInFlight(draftKey(projectId, orphan.id, lang))) {
      return false;
    }
    return state !== 'ready' || item.regenerate === true;
  });
  if (languages.length === 0) return undefined;
  const reservation: PendingDraft = { pending: true };
  for (const lang of languages) draftOwners.set(draftKey(projectId, orphan.id, lang), reservation);
  const request: RelinkDraftRequest = {
    entryId: target.id,
    oldSourceText: orphan.sourceText,
    previousTranslations,
    currentTranslations: textsOf(target),
    languages,
    ...aiOptions,
    draft: {
      orphanId: orphan.id,
      inputKeys: Object.fromEntries(
        languages.map((lang) => [lang, draftInputKey(orphan, target, lang)]),
      ),
    },
  };
  return { request, reservation };
}

// POST /api/projects/:id/orphans/drafts — AI drafts for some languages of
// some orphans, each on its target, made by background runs of up to
// DRAFT_RUN_SIZE orphans that write no translation. An item that cannot be
// drafted, and every item of a run that cannot start, is reported with its
// reason in `failed`, not thrown.
orphansRouter.post(
  '/:id/orphans/drafts',
  requireUnlockedVault,
  validateBody(draftsSchema),
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    await assertProjectAccess(projectId, { type: 'manage' });
    const body = req.body as z.infer<typeof draftsSchema>;
    const aiOptions = body.aiOptions ?? {};

    pruneDraftOwners();
    // A run sends one call per target, so a target is drafted once per request.
    const targets = new Set<string>();
    const reserved: ReservedDraft[] = [];
    const failed: OrphanDraftsResult['failed'] = [];
    const runIds: string[] = [];
    const started: OrphanDraftsResult['started'] = [];
    try {
      for (const item of body.items) {
        if (targets.has(item.targetId)) continue;
        let draft: ReservedDraft | undefined;
        try {
          draft = await draftRequest(projectId, item, aiOptions);
        } catch (err) {
          // A single-item request answers with the refusal itself.
          if (body.items.length === 1) throw err;
          failed.push({ orphanId: item.orphanId, error: toErrorMessage(err) });
          continue;
        }
        if (!draft) {
          failed.push({ orphanId: item.orphanId, error: 'nothing to draft' });
          continue;
        }
        targets.add(item.targetId);
        reserved.push(draft);
      }

      const sessionId = getSessionId(res);
      for (let start = 0; start < reserved.length; start += DRAFT_RUN_SIZE) {
        const chunk = reserved.slice(start, start + DRAFT_RUN_SIZE);
        try {
          const run = await relinkRetranslateEngine.enqueueDrafts(
            projectId,
            chunk.map(({ request }) => request),
            sessionId,
          );
          runIds.push(run.runId);
          for (const draft of chunk) {
            settleDraftOwners(projectId, draft, run.runId);
            started.push({
              orphanId: draft.request.draft.orphanId,
              runId: run.runId,
              languages: draft.request.languages ?? [],
            });
          }
        } catch (err) {
          const error = toErrorMessage(err);
          for (const draft of chunk) {
            settleDraftOwners(projectId, draft, undefined);
            failed.push({ orphanId: draft.request.draft.orphanId, error });
          }
        }
      }
    } finally {
      // Whatever did not reach a run frees its languages.
      for (const draft of reserved) settleDraftOwners(projectId, draft, undefined);
    }

    const result: OrphanDraftsResult = { runIds, started, failed };
    res.json(result);
  }),
);
