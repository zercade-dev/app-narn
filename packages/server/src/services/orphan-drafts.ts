/**
 * AI drafts for the orphan review: translations an AI run makes for an
 * orphan's languages before the orphan is accepted. A draft is stored on the
 * orphan itself, so it survives a restart and goes with the orphan when the
 * orphan is accepted or deleted. Nothing here calls a model or writes.
 */
import { createHash } from 'node:crypto';
import type {
  LQAIssue,
  OrphanAiDraft,
  OrphanAiDraftRecord,
  OrphanDraftProvenance,
  StringEntry,
} from '@zercade-dev/narn-shared';
import { isExcludedFromAi } from '@zercade-dev/narn-shared';

function ownText(entry: StringEntry, language: string): string {
  return Object.hasOwn(entry.translations, language)
    ? (entry.translations[language]?.text ?? '')
    : '';
}

/**
 * Fingerprint of what a language's draft is made from: the target, both
 * source texts and both entries' texts in that language. A draft made from
 * other texts no longer fits the pair, so it is ignored.
 */
export function draftInputKey(orphan: StringEntry, target: StringEntry, language: string): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        target.id,
        orphan.sourceText,
        target.sourceText,
        ownText(orphan, language),
        ownText(target, language),
      ]),
    )
    .digest('hex');
}

/**
 * Whether the target takes an AI pass. The accept copies the orphan's ignore
 * flag onto a target that has none, so the orphan's flag counts too.
 */
export function takesAiPass(orphan: StringEntry, target: StringEntry): boolean {
  if (target.needsTranslation === false) return false;
  return !isExcludedFromAi({
    ignored: target.ignored ?? orphan.ignored,
    orphanedAt: target.orphanedAt,
  });
}

/** The orphan's stored draft for a language, when it was made for this target and these texts. */
export function currentDraft(
  orphan: StringEntry,
  target: StringEntry,
  language: string,
): OrphanAiDraftRecord | undefined {
  const drafts = orphan.orphanAiDrafts;
  if (!drafts || !Object.hasOwn(drafts, language)) return undefined;
  const draft = drafts[language];
  if (draft?.targetId !== target.id) return undefined;
  return draft.inputKey === draftInputKey(orphan, target, language) ? draft : undefined;
}

/** A stored draft as the review shows it. */
export function draftView(draft: OrphanAiDraftRecord): OrphanAiDraft {
  return {
    state: draft.state,
    runId: draft.runId,
    ...(draft.text === undefined ? {} : { text: draft.text }),
    ...(draft.moduleId === undefined ? {} : { moduleId: draft.moduleId }),
    ...(draft.model === undefined ? {} : { model: draft.model }),
    ...(draft.freewayTier === undefined ? {} : { freewayTier: draft.freewayTier }),
    ...(draft.largeRewrite ? { largeRewrite: true as const } : {}),
    ...(draft.error === undefined ? {} : { error: draft.error }),
  };
}

/**
 * The ready draft an accepted text names, or undefined when the text is not
 * that draft: no ready draft for this target and these texts, another text,
 * or provenance that differs from what was stored. The stored draft, never
 * the request, says which module wrote it.
 */
export function acceptedDraft(
  orphan: StringEntry,
  target: StringEntry,
  language: string,
  text: string,
  provenance: OrphanDraftProvenance,
): OrphanAiDraftRecord | undefined {
  const draft = currentDraft(orphan, target, language);
  if (draft?.state !== 'ready' || draft.text !== text) return undefined;
  if (draft.moduleId !== provenance.moduleId) return undefined;
  if (provenance.model !== undefined && provenance.model !== draft.model) return undefined;
  if (provenance.freewayTier !== undefined && provenance.freewayTier !== draft.freewayTier) {
    return undefined;
  }
  return draft;
}

/** Check id of the rewrite warning, which the AI pass adds rather than the LQA pipeline. */
export const MINIMAL_EDIT_CHECK_ID = 'relink-minimal-edit';

/** The warning on a translation that rewrote much more of its base than the source edit needed. */
export function largeRewriteIssue(): LQAIssue {
  return {
    type: 'large-rewrite',
    checkId: MINIMAL_EDIT_CHECK_ID,
    severity: 'warning',
    detail:
      'The AI changed much more of this translation than the source edit needed; compare it with the previous version.',
  };
}
