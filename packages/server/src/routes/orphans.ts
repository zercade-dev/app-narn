import { Router } from 'express';
import { z } from 'zod';
import type {
  CsvCollection,
  OrphanAcceptDecision,
  OrphanAcceptResult,
  OrphanAiOptions,
  OrphanBulkAcceptResult,
  ProjectAccess,
  RunEntryLanguagePair,
  StringEntry,
} from '@zercade-dev/narn-shared';
import { entryCollection, isExcludedFromAi, toErrorMessage } from '@zercade-dev/narn-shared';
import { orphanManager, type AcceptOrphanOutcome } from '../modules/M11-orphan-manager.js';
import { getOrphanIds, removeOrphanId } from '../modules/orphan-id-store.js';
import {
  relinkRetranslateEngine,
  type RelinkRetranslateRequest,
} from '../modules/M30-relink-retranslate-engine.js';
import { logger } from '../modules/M15-console-logger.js';
import { buildOrphanReview, proposalsForPair } from '../services/orphan-review.js';
import { validateBody } from '../middleware/validate.js';
import { asyncHandler } from '../http/index.js';
import { requireUnlockedVault } from '../middleware/require-vault.js';
import { getSessionId } from '../middleware/session.js';
import { projectIdParam } from '../middleware/path-params.js';
import { getProjectStore, getStringStore } from '../storage/registry.js';
import { assertProjectAccess } from '../middleware/authz.js';
import { EntryNotFoundError, ValidationError } from '../types/errors.js';
import { resolveRecordManualEdits } from './strings.js';

export const orphansRouter: Router = Router();

// Validate the project id against path traversal for every route below — runs
// whenever `:id` is matched so no handler can reach a store with a hostile id.
orphansRouter.param('id', projectIdParam);

// GET /api/projects/:id/orphans
orphansRouter.get(
  '/:id/orphans',
  asyncHandler(async (req, res) => {
    const ids = getOrphanIds(req.params.id as string);
    const orphans = await orphanManager.listOrphans(req.params.id as string, ids);
    res.json(orphans);
  }),
);

// DELETE /api/projects/:id/orphans/:entryId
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
        // skip entries that no longer exist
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
  moduleId: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  reasoningEffort: z.string().min(1).optional(),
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
  moduleId: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  reasoningEffort: z.string().min(1).optional(),
});

/**
 * One language's resolution. An empty `text` passes here and is refused by
 * the accept itself, so in a bulk request it fails only its own item.
 */
const decisionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string(), edited: z.boolean().optional() }),
  z.object({ kind: z.literal('ai') }),
  z.object({ kind: z.literal('keep-target') }),
]);

export const acceptSchema = z.object({
  targetId: z.string().min(1),
  /** The resolution for each language, keyed by language code. */
  decisions: z.record(z.string(), decisionSchema),
  /** Module, model and effort for the AI pass and the AI review the accept starts. */
  aiOptions: aiOptionsSchema.optional(),
  /** Also queues an AI review of the translations the accept patched. */
  aiReviewPatched: z.boolean().optional(),
});

export const bulkAcceptSchema = z.object({
  /**
   * The orphans to accept, each with its target and decisions. An item's own
   * AI options or review flag are dropped: one module serves a whole AI run,
   * so the request's apply to every item.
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
});

/**
 * Entries per AI-pass run of a bulk accept. A run sends one provider call per
 * entry, two at a time, under a 10-minute wall-clock ceiling, so a much larger
 * run could time out before its last entries.
 */
const RETRANSLATE_RUN_SIZE = 40;

/**
 * Refuses what a review never pairs: an `orphanId` that is not an orphan (404;
 * an accept deletes it) and a target that is one (400). The orphan must carry
 * the `orphanedAt` stamp: an import stamps every id it tracks, so a tracked id
 * without the stamp comes from a stale list (after a snapshot restore, say)
 * and names a live entry. A target is refused when tracked, here, or stamped,
 * further down where the entries are read.
 */
async function assertOrphanPair(
  projectId: string,
  orphanId: string,
  targetId: string,
): Promise<void> {
  const orphan = await getStringStore().getById(projectId, orphanId);
  if (orphan.orphanedAt == null) throw new EntryNotFoundError(orphanId);
  if (getOrphanIds(projectId).includes(targetId)) {
    throw new ValidationError('the target is itself an orphan');
  }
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
  request: { targetId: string; decisions: Record<string, OrphanAcceptDecision> },
  recordManualEdits: () => Promise<boolean>,
): Promise<AcceptOrphanOutcome> {
  await assertOrphanPair(projectId, orphanId, request.targetId);
  const edited = Object.values(request.decisions).some(
    (decision) => decision.kind === 'text' && decision.edited === true,
  );
  const outcome = await orphanManager.acceptOrphan(projectId, orphanId, {
    targetId: request.targetId,
    decisions: request.decisions,
    ...(edited ? { recordManualEdits: await recordManualEdits() } : {}),
  });
  removeOrphanId(projectId, orphanId);
  return outcome;
}

/** Whether an AI pass may run on the entry: it needs translation and is not excluded from AI. */
function takesAiPass(entry: StringEntry): boolean {
  return entry.needsTranslation !== false && !isExcludedFromAi(entry);
}

/** The AI pass for an accept: its AI languages, with the texts captured before it wrote. */
function retranslateRequest(
  outcome: AcceptOrphanOutcome,
  aiOptions: OrphanAiOptions,
): RelinkRetranslateRequest {
  return {
    entryId: outcome.entry.id,
    oldSourceText: outcome.oldSourceText,
    previousTranslations: outcome.previousTranslations,
    currentTranslations: outcome.currentTranslations,
    languages: outcome.aiLanguages,
    ...aiOptions,
  };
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
  aiOptions: OrphanAiOptions,
): Promise<string | undefined> {
  try {
    const { judgeEngine } = await import('../modules/M25-judge-engine.js');
    const run = await judgeEngine.enqueue(projectId, undefined, sessionId, {
      pairs,
      ...aiOptions,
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

// GET /api/projects/:id/orphans/count — stamped orphans plus the tracked ids.
orphansRouter.get(
  '/:id/orphans/count',
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    await assertProjectAccess(projectId, { type: 'manage' });
    const count = await getStringStore().countOrphans(projectId, getOrphanIds(projectId));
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
    const review = await buildOrphanReview(projectId, getOrphanIds(projectId), {
      summaryOnly: req.query.summary === '1',
      aiAvailable,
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
    await assertOrphanPair(projectId, orphanId, targetId);
    const aiAvailable = await relinkRetranslateEngine.canRetranslate(projectId, getSessionId(res));
    res.json(await proposalsForPair(projectId, orphanId, targetId, { aiAvailable }));
  }),
);

// POST /api/projects/:id/orphans/:orphanId/accept
orphansRouter.post(
  '/:id/orphans/:orphanId/accept',
  requireUnlockedVault,
  validateBody(acceptSchema),
  asyncHandler(async (req, res) => {
    const projectId = req.params.id as string;
    const access = await assertProjectAccess(projectId, { type: 'manage' });
    const body = req.body as z.infer<typeof acceptSchema>;
    const aiOptions = body.aiOptions ?? {};
    const outcome = await acceptOne(
      projectId,
      req.params.orphanId as string,
      body,
      manualEditAudit(projectId, access),
    );
    const { entry, aiLanguages, patchedLanguages } = outcome;
    const sessionId = getSessionId(res);

    // The AI pass and the review are background runs started once the accept
    // is written. One that cannot start never fails the accept: the response
    // says so instead, and the AI languages stay flagged for review.
    let retranslateRunId: string | undefined;
    let retranslateError: string | undefined;
    const retranslateSkipped = aiLanguages.length > 0 && !takesAiPass(entry);
    if (aiLanguages.length > 0 && !retranslateSkipped) {
      try {
        const run = await relinkRetranslateEngine.enqueueMany(
          projectId,
          [retranslateRequest(outcome, aiOptions)],
          sessionId,
        );
        retranslateRunId = run.runId;
      } catch (err) {
        retranslateError = toErrorMessage(err);
      }
    }
    const judgeRunId =
      body.aiReviewPatched === true && patchedLanguages.length > 0 && !isExcludedFromAi(entry)
        ? await startPatchedReview(projectId, sessionId, patchedPairs(outcome), aiOptions)
        : undefined;

    const result: OrphanAcceptResult = {
      entry,
      aiLanguages,
      patchedLanguages,
      ...(retranslateRunId ? { retranslateRunId } : {}),
      ...(retranslateError ? { retranslateError } : {}),
      ...(retranslateSkipped ? { retranslateSkipped } : {}),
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
    const sessionId = getSessionId(res);
    const recordManualEdits = manualEditAudit(projectId, access);
    // The request's options serve every run and the review: one module serves
    // a whole run.
    const aiOptions = body.aiOptions ?? {};
    const review = body.aiReviewPatched === true;

    // Each item stands alone: one that fails is reported and the others go on,
    // as a bulk delete does.
    const accepted: string[] = [];
    const failed: OrphanBulkAcceptResult['failed'] = [];
    const retranslate: RelinkRetranslateRequest[] = [];
    const reviewPairs: RunEntryLanguagePair[] = [];
    for (const item of body.items) {
      let outcome: AcceptOrphanOutcome;
      try {
        outcome = await acceptOne(projectId, item.orphanId, item, recordManualEdits);
      } catch (err) {
        failed.push(failureOf(projectId, item.orphanId, err));
        continue;
      }
      accepted.push(item.orphanId);
      if (outcome.aiLanguages.length > 0 && takesAiPass(outcome.entry)) {
        retranslate.push(retranslateRequest(outcome, aiOptions));
      }
      if (review && outcome.patchedLanguages.length > 0 && !isExcludedFromAi(outcome.entry)) {
        reviewPairs.push(...patchedPairs(outcome));
      }
    }

    // Runs that cannot start leave their accepts standing, with the AI
    // languages flagged for review; the first error is reported.
    const retranslateRunIds: string[] = [];
    let retranslateError: string | undefined;
    for (let start = 0; start < retranslate.length; start += RETRANSLATE_RUN_SIZE) {
      try {
        const run = await relinkRetranslateEngine.enqueueMany(
          projectId,
          retranslate.slice(start, start + RETRANSLATE_RUN_SIZE),
          sessionId,
        );
        retranslateRunIds.push(run.runId);
      } catch (err) {
        retranslateError ??= toErrorMessage(err);
      }
    }
    const judgeRunId =
      reviewPairs.length > 0
        ? await startPatchedReview(projectId, sessionId, reviewPairs, aiOptions)
        : undefined;

    const result: OrphanBulkAcceptResult = {
      accepted,
      failed,
      retranslateRunIds,
      ...(retranslateError ? { retranslateError } : {}),
      ...(judgeRunId ? { judgeRunId } : {}),
    };
    res.json(result);
  }),
);
