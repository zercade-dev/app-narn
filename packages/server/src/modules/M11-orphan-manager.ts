import type {
  LanguageProposal,
  OrphanAcceptDecision,
  OrphanAiDraftRecord,
  OrphanEntry,
  StringEntry,
  TranslationRecord,
  TranslationVersion,
} from '@zercade-dev/narn-shared';
import { entryCollection } from '@zercade-dev/narn-shared';
import type { ImportDiff } from './M2-csv-importer.js';
import type { StringStore } from '../storage/types.js';
import { getStringStore } from '../storage/registry.js';
import { logger } from './M15-console-logger.js';
import { lqaGate } from './M10-lqa-gate.js';
import { EntryNotFoundError, OrphanReviewStaleError, ValidationError } from '../types/errors.js';
import { acceptedDraft, currentDraft, largeRewriteIssue } from '../services/orphan-drafts.js';

// Defined with the other HTTP-mapped errors, so the error handler can answer it
// without importing this module.
export { OrphanReviewStaleError };

function countTranslations(entry: StringEntry): number {
  let count = 0;
  for (const rec of Object.values(entry.translations)) {
    if (rec?.text && rec.text.length > 0) count += 1;
  }
  return count;
}

/**
 * Entry-level curation an accepted orphan hands to its target. Each field is
 * copied only where the target still holds its import default, so curation
 * done on the target itself always wins.
 */
export const CURATION_FIELDS = [
  'categories',
  'context',
  'metadata',
  'promptOptions',
  'manualGlossaryIds',
  'achievementType',
  'achievementId',
  'ignoreOverflow',
  'ignored',
] as const;

type CurationField = (typeof CURATION_FIELDS)[number];

export interface AcceptOrphanInput {
  targetId: string;
  /** The resolution for each language, keyed by language code. */
  decisions: Record<string, OrphanAcceptDecision>;
  /**
   * Audits into `manual_edits`, as an editor save does, the texts the person
   * edited in place: `text` decisions marked `edited`, and texts or flagged
   * drafts other than what the review proposes. Patched, carried, AI-draft and
   * flagged texts are nobody's edit and are never audited. A function is
   * asked only when the accept writes such a text.
   */
  recordManualEdits?: boolean | (() => Promise<boolean>);
  /**
   * Writes each accepted AI draft marked for review and tagged as from an
   * orphan. Texts the person edited, patched texts and carried texts are not
   * affected.
   */
  draftsToReview?: boolean;
}

export interface AcceptOrphanOutcome {
  /** The target as stored after the accept. */
  entry: StringEntry;
  /** Languages left on the orphan's text or a draft, flagged for review: no AI draft was accepted. */
  aiLanguages: string[];
  /**
   * Languages a `text` decision wrote with a text that differs from the
   * orphan's own, other than an accepted AI draft.
   */
  patchedLanguages: string[];
  /** Languages that took an AI draft as it was. */
  draftLanguages: string[];
  /** The orphan's source text: the "previous source" of an AI pass. */
  oldSourceText: string;
  /** The orphan's non-empty texts by language, read before the write. */
  previousTranslations: Record<string, string>;
  /** The target's non-empty texts by language, read before the write. */
  currentTranslations: Record<string, string>;
}

/** Non-empty translation texts keyed by language. */
function textsByLanguage(entry: StringEntry): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const [lang, rec] of Object.entries(entry.translations)) {
    if (rec?.text) texts[lang] = rec.text;
  }
  return texts;
}

/** The entry's own record for a language; an inherited key never counts. */
function ownRecord(entry: StringEntry, lang: string): TranslationRecord | undefined {
  return Object.hasOwn(entry.translations, lang) ? entry.translations[lang] : undefined;
}

function toVersion(rec: TranslationVersion): TranslationVersion {
  return { text: rec.text, moduleId: rec.moduleId, timestamp: rec.timestamp };
}

/**
 * The orphan record's history to seed onto the target: its prior versions,
 * then its own text when `withText` is set and the text is not empty.
 */
function orphanHistory(
  orphanRecord: TranslationRecord | undefined,
  withText: boolean,
): TranslationVersion[] {
  if (!orphanRecord) return [];
  const versions = (orphanRecord.previousVersions ?? []).map(toVersion);
  if (withText && orphanRecord.text) versions.push(toVersion(orphanRecord));
  return versions;
}

/**
 * A record without its history and the runs that wrote or approved it. The
 * accept, not one of those runs, puts a carried record on the target, and the
 * target's history comes from the store's seeding.
 */
function carriedRecord(record: TranslationRecord): TranslationRecord {
  const { runId, approvedIn, previousVersions, ...rest } = record;
  return rest;
}

/**
 * The record a `text` decision writes on its base record. A text the person
 * edited is saved the way an editor save does it: manual and translated,
 * with the review flag kept and without what describes the text it replaced:
 * the Freeway serving details and the mark of an import, which would let the
 * next one replace it. Any other text keeps the base's status,
 * review flag and module tag, so a manual translation stays manual and an AI
 * one stays AI. A text equal to the base's was not really edited and keeps
 * the base record, timestamp included.
 */
function acceptedText(
  base: TranslationRecord,
  text: string,
  edited: boolean,
  now: number,
): TranslationRecord {
  const carried = carriedRecord(base);
  if (text === base.text) return carried;
  if (!edited) return { ...carried, text, timestamp: now };
  const record: TranslationRecord = {
    ...carried,
    text,
    status: 'translated',
    moduleId: 'manual',
    timestamp: now,
  };
  delete record.fromFile;
  delete record.freewayTier;
  delete record.freewayBelowTarget;
  delete record.freewayBucketKey;
  return record;
}

/**
 * The record an accepted AI draft writes on its base record: an AI
 * translation by the draft's module, with the draft's Freeway tier when a
 * free-tier bucket wrote it. A person read it on screen before accepting, so
 * it is flagged for review only when `toReview` asks for it or the draft
 * rewrote much more than the source edit needed; a flagged record is tagged
 * as from an orphan.
 */
function draftRecord(
  base: TranslationRecord,
  draft: OrphanAiDraftRecord,
  text: string,
  now: number,
  toReview: boolean,
): TranslationRecord {
  const needsReview = toReview || draft.largeRewrite === true;
  const record: TranslationRecord = {
    ...carriedRecord(base),
    text,
    status: 'translated',
    moduleId: draft.moduleId ?? base.moduleId,
    timestamp: now,
    needsReview,
  };
  if (needsReview) record.reviewSource = 'orphan';
  else delete record.reviewSource;
  delete record.fromFile;
  delete record.freewayTier;
  delete record.freewayBelowTarget;
  delete record.freewayBucketKey;
  if (draft.freewayTier !== undefined) record.freewayTier = draft.freewayTier;
  if (draft.freewayBucketKey !== undefined) record.freewayBucketKey = draft.freewayBucketKey;
  return record;
}

/**
 * The texts of a proposal's outcomes with one of these verdicts: the row's
 * own outcome and, on a kept row, what choosing the orphan's text makes of it.
 */
function textsWithVerdict(
  proposal: LanguageProposal | undefined,
  verdicts: ReadonlyArray<LanguageProposal['verdict']>,
): Set<string> {
  const texts = new Set<string>();
  if (!proposal) return texts;
  const outcomes = [
    { verdict: proposal.verdict, text: proposal.proposedText },
    proposal.alternative,
  ];
  for (const outcome of outcomes) {
    if (outcome && outcome.text !== '' && verdicts.includes(outcome.verdict)) {
      texts.add(outcome.text);
    }
  }
  return texts;
}

/** A value an import leaves behind: absent, an empty string, array or object. */
function isImportDefault(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

function copyField<K extends CurationField>(
  into: Partial<StringEntry>,
  from: StringEntry,
  field: K,
): void {
  into[field] = from[field];
}

/**
 * The curation fields to copy from the orphan onto the target. Manual
 * glossary assignments also join the target's assigned glossaries, so they
 * apply before the next glossary sweep runs.
 */
function carriedCuration(orphan: StringEntry, target: StringEntry): Partial<StringEntry> {
  const carried: Partial<StringEntry> = {};
  for (const field of CURATION_FIELDS) {
    if (isImportDefault(target[field]) && !isImportDefault(orphan[field])) {
      copyField(carried, orphan, field);
    }
  }
  if (carried.manualGlossaryIds) {
    carried.assignedGlossaryIds = [
      ...new Set([...(target.assignedGlossaryIds ?? []), ...carried.manualGlossaryIds]),
    ];
  }
  return carried;
}

/**
 * How an orphan's translations are folded onto the relink target:
 * `'empty-only'` (the original, still-default behavior) only fills target
 * slots that have no translation yet; `'all'` unconditionally takes the
 * orphan's translation for every language the orphan has, overwriting
 * whatever the target already had.
 */
export type RelinkOverrideMode = 'all' | 'empty-only';

export class OrphanManager {
  // Resolve the string store lazily so a later setStringStore() (e.g. per-test
  // injection) is honored even by the module-level singleton — a bare
  // `?? getStringStore()` constructor default would capture the store at import
  // time and defeat the test seam.
  private readonly _ss?: StringStore;
  private get ss(): StringStore {
    return this._ss ?? getStringStore();
  }

  constructor(ss?: StringStore) {
    this._ss = ss;
  }

  /**
   * Maps each entry to an `OrphanEntry` (adding its translation count, without
   * the review's AI drafts) and
   * sorts descending by `translationCount` so the most-translated orphans
   * surface first (highest effort to recreate). Shared by {@link detectOrphans}
   * and {@link listOrphans}, which differ only in how they pick the entries.
   */
  private toSortedOrphans(entries: StringEntry[]): OrphanEntry[] {
    // The review's AI drafts reach the client on its proposals, never here.
    return entries
      .map(({ orphanAiDrafts: _drafts, ...e }) => ({
        ...e,
        translationCount: countTranslations(e),
      }))
      .sort((a, b) => b.translationCount - a.translationCount);
  }

  /**
   * Returns orphan entries derived from an import diff. An orphan is an entry
   * present in `existingEntries` whose ID appears in `diff.removed` (i.e. it
   * was not produced by the most recent CSV import).
   *
   * Sort: descending by `translationCount` so the most-translated orphans
   * surface first (highest effort to recreate).
   */
  detectOrphans(diff: ImportDiff, existingEntries: StringEntry[]): OrphanEntry[] {
    const byId = new Map(existingEntries.map((e) => [e.id, e]));
    const matched: StringEntry[] = [];
    for (const id of diff.removed) {
      const entry = byId.get(id);
      if (!entry) continue;
      matched.push(entry);
    }
    const orphans = this.toSortedOrphans(matched);
    logger.info('orphan:detected', { count: orphans.length });
    return orphans;
  }

  /**
   * Returns the orphan entries: those stamped `orphanedAt`. Every import
   * stamps the rows it orphans, in either mode, and the stamp survives
   * restarts.
   */
  async listOrphans(projectId: string): Promise<OrphanEntry[]> {
    const entries = await this.ss.load(projectId);
    return this.toSortedOrphans(entries.filter((e) => e.orphanedAt != null));
  }

  /**
   * Deletes an orphan. An entry that is not stamped as one is refused as not
   * found, so no caller can delete a live entry through here.
   */
  async deleteOrphan(projectId: string, entryId: string): Promise<void> {
    const entry = await this.ss.getById(projectId, entryId);
    if (entry.orphanedAt == null) throw new EntryNotFoundError(entryId);
    await this.ss.deleteEntry(projectId, entryId);
    logger.info('orphan:deleted', { projectId, entryId });
  }

  /**
   * Moves translations from an orphaned entry onto a different (live) entry
   * and removes the orphan.
   *
   * `overrideMode` (default `'empty-only'`, the original behavior) controls how
   * each orphan translation is folded onto the target: `'empty-only'` only
   * fills a target slot that has no translation yet; `'all'` unconditionally
   * takes the orphan's translation for every language the orphan has,
   * overwriting whatever the target already had for that language.
   *
   * An `orphanId` that is not stamped as an orphan is refused as not found:
   * the relink deletes it, so a live entry must never pass.
   */
  async relinkOrphan(
    projectId: string,
    orphanId: string,
    newSourceId: string,
    overrideMode: RelinkOverrideMode = 'empty-only',
  ): Promise<StringEntry> {
    if (orphanId === newSourceId) {
      throw new ValidationError('orphanId and newSourceId must differ');
    }
    const entries = await this.ss.load(projectId);
    const orphan = entries.find((e) => e.id === orphanId);
    if (orphan?.orphanedAt == null) throw new EntryNotFoundError(orphanId);
    const target = entries.find((e) => e.id === newSourceId);
    if (!target) throw new EntryNotFoundError(newSourceId);
    if (entryCollection(orphan) !== entryCollection(target)) {
      throw new ValidationError('orphan and target must belong to the same collection');
    }

    const mergedTranslations = { ...target.translations };
    // Languages whose translation text this merge actually overwrites — the
    // incoming text comes from the ORPHAN's translation of a DIFFERENT
    // source string, so the pair is tracked to recompute LQA below.
    const overwrittenLanguages: string[] = [];
    for (const [lang, rec] of Object.entries(orphan.translations)) {
      const existing = mergedTranslations[lang];
      if (overrideMode === 'all' || !existing?.text) {
        mergedTranslations[lang] = rec;
        overwrittenLanguages.push(lang);
      }
    }

    // Recompute LQA for every overwritten language against the TARGET's own
    // (unchanged) sourceText — mirrors every other translation-writing path
    // (M9, the strings PUT route's buildTranslationLqa). Without this, the
    // target's pre-merge lqaResults for that language — computed against
    // text that this merge just replaced — would keep being shown (or a slot
    // would go unchecked) against text they no longer describe.
    const lqaResults: StringEntry['lqaResults'] = {};
    for (const lang of overwrittenLanguages) {
      const text = mergedTranslations[lang]?.text;
      if (text) {
        lqaResults[lang] = await lqaGate.check(target, text, lang, { projectId });
      }
    }

    const updated = await this.ss.updateEntry(projectId, newSourceId, {
      translations: mergedTranslations,
      ...(Object.keys(lqaResults).length > 0 ? { lqaResults } : {}),
    });
    await this.ss.deleteEntry(projectId, orphanId);
    logger.info('orphan:linked', { projectId, orphanId, newSourceId, overrideMode });
    return updated;
  }

  /**
   * Accepts a live entry as what an orphan became: writes each language's
   * resolved translation onto the target, keeps the orphan's version history
   * there, copies the orphan's curation where the target has none, clears the
   * target's new flag, then deletes the orphan. The orphan must be stamped
   * `orphanedAt` (an unstamped one is not found) and the target must not be.
   *
   * Per language, with the orphan's record and the target's:
   * - `text` writes the text on the orphan's record (the target's when the
   *   orphan has none); an edited text is saved as an editor save would be.
   *   A text that names the orphan's stored AI draft for this target must
   *   match it and is saved as an AI translation by the draft's module,
   *   marked for review and tagged as from an orphan when `draftsToReview`
   *   is set (it is not flagged otherwise, unless it rewrote too much); a
   *   draft that changed or went stale since the review loaded throws
   *   `OrphanReviewStaleError`. An unedited text sent without provenance
   *   that the review proposes for the row, a patch or a carried text, or
   *   that is the base's own text, is neither edited nor a draft. Any other
   *   one equal to a ready stored draft is that draft, whatever the request
   *   says of it; one that is not is saved as an edited text. The orphan's
   *   prior versions, and its text when the accepted text differs, are added
   *   to the target's history.
   * - `ai` writes the orphan's text, or its `draft`, flagged for review and
   *   tagged as from an orphan, so a
   *   reviewed record drops to translated because its source changed: no AI
   *   draft was accepted for it, and the person reviews it later. A `draft`
   *   other than the one the review proposes, the plural draft, is saved as
   *   an edited text instead.
   * - `keep-target` keeps the target's record and adds the orphan's prior
   *   versions and text to its history, where they stay restorable.
   *
   * Every language the orphan has text in needs a decision. A missing one
   * means the orphan changed after the review was loaded, and
   * `OrphanReviewStaleError` is thrown before anything is written; so does an
   * `ai` decision for a text the orphan no longer has, or a `keep-target`
   * decision for a translation the target no longer has. An empty orphan
   * record needs no decision; its prior versions are kept on the target's
   * record for that language when there is one.
   *
   * Every written text gets a fresh LQA verdict, checked against the target
   * with its carried curation; a failing verdict never blocks the accept.
   * Every decision is validated before anything is written, and the target is
   * written before the orphan is deleted, so a failed accept keeps the orphan.
   */
  async acceptOrphan(
    projectId: string,
    orphanId: string,
    input: AcceptOrphanInput,
  ): Promise<AcceptOrphanOutcome> {
    const { targetId, decisions, recordManualEdits } = input;
    if (orphanId === targetId) {
      throw new ValidationError('orphanId and targetId must differ');
    }
    const orphan = await this.ss.getById(projectId, orphanId);
    // An accept deletes the orphan, so a live entry is never taken for one.
    if (orphan.orphanedAt == null) throw new EntryNotFoundError(orphanId);
    const target = await this.ss.getById(projectId, targetId);
    if (entryCollection(orphan) !== entryCollection(target)) {
      throw new ValidationError('orphan and target must belong to the same collection');
    }
    if (target.orphanedAt != null) {
      throw new ValidationError('the target is itself an orphan');
    }
    const previousTranslations = textsByLanguage(orphan);
    const currentTranslations = textsByLanguage(target);
    const undecided = Object.keys(previousTranslations).filter(
      (lang) => !Object.hasOwn(decisions, lang),
    );
    if (undecided.length > 0) {
      throw new OrphanReviewStaleError(
        `the review is out of date: no decision for the orphan's ${undecided.join(', ')} text`,
      );
    }

    const now = Date.now();
    const translations: Record<string, TranslationRecord> = {};
    const seedHistory: Record<string, TranslationVersion[]> = {};
    // Languages whose text this accept writes, each needing a fresh verdict.
    const writtenTexts = new Map<string, string>();
    const aiLanguages: string[] = [];
    const patchedLanguages: string[] = [];
    const draftLanguages: string[] = [];
    // Texts written as the person's own, audited as manual edits.
    const editedLanguages: string[] = [];
    // Accepted drafts that carry the rewrite warning onto their verdict.
    const rewriteWarned = new Set<string>();
    // Keeps the target's record, adding the orphan record's prior versions and
    // its text, if it has one, to that record's history.
    const keepTarget = (
      lang: string,
      targetRecord: TranslationRecord,
      orphanRecord: TranslationRecord | undefined,
    ): void => {
      const seed = orphanHistory(orphanRecord, true);
      if (seed.length === 0) return;
      translations[lang] = targetRecord;
      seedHistory[lang] = seed;
    };
    // What the review proposes, worked out only when a text needs checking.
    // Imported on first use: a static import would add the review's pairing
    // and LQA wiring to everything that imports this module.
    let proposals: Promise<Map<string, LanguageProposal>> | undefined;
    const proposalFor = async (lang: string): Promise<LanguageProposal | undefined> => {
      proposals ??= import('../services/orphan-review.js')
        .then(({ proposalsWithoutAi }) => proposalsWithoutAi(projectId, orphan, target))
        .then((list) => new Map(list.map((proposal) => [proposal.language, proposal])));
      return (await proposals).get(lang);
    };
    for (const [lang, requested] of Object.entries(decisions)) {
      const orphanRecord = ownRecord(orphan, lang);
      const targetRecord = ownRecord(target, lang);
      let decision = requested;
      // A flagged draft other than the review's is the person's own text.
      if (
        decision.kind === 'ai' &&
        decision.draft !== undefined &&
        decision.draft !== '' &&
        orphanRecord?.text &&
        decision.draft !== orphanRecord.text &&
        !textsWithVerdict(await proposalFor(lang), ['needs-review']).has(decision.draft)
      ) {
        decision = { kind: 'text', text: decision.draft, edited: true };
      }
      switch (decision.kind) {
        case 'text': {
          if (decision.text === '') {
            throw new ValidationError(`the accepted ${lang} text is empty`);
          }
          const base = orphanRecord ?? targetRecord;
          if (!base) {
            throw new ValidationError(`neither entry has a ${lang} translation to accept`);
          }
          const changed = decision.text !== orphanRecord?.text;
          let edited = decision.edited === true;
          let draft: OrphanAiDraftRecord | undefined;
          if (!edited && decision.provenance) {
            draft = acceptedDraft(orphan, target, lang, decision.text, decision.provenance);
            if (!draft) {
              throw new OrphanReviewStaleError(
                `the review is out of date: the ${lang} AI draft is not the one stored for this pair`,
              );
            }
          } else if (!edited && decision.text !== base.text) {
            const proposed = textsWithVerdict(await proposalFor(lang), ['patched', 'carried']);
            if (!proposed.has(decision.text)) {
              const stored = currentDraft(orphan, target, lang);
              if (stored?.state === 'ready' && stored.text === decision.text) {
                draft = stored;
              } else {
                edited = true;
              }
            }
          }
          translations[lang] = draft
            ? draftRecord(base, draft, decision.text, now, input.draftsToReview === true)
            : acceptedText(base, decision.text, edited, now);
          seedHistory[lang] = orphanHistory(orphanRecord, changed);
          writtenTexts.set(lang, decision.text);
          if (draft) {
            draftLanguages.push(lang);
            if (draft.largeRewrite) rewriteWarned.add(lang);
          } else if (changed) {
            patchedLanguages.push(lang);
          }
          if (edited) editedLanguages.push(lang);
          break;
        }
        case 'ai': {
          // The review asks for AI only for a text the orphan has.
          if (!orphanRecord?.text) {
            throw new OrphanReviewStaleError(
              `the review is out of date: the orphan has no ${lang} text to carry over for review`,
            );
          }
          if (decision.draft === '') {
            throw new ValidationError(`the ${lang} draft is empty`);
          }
          // A draft is written on the orphan's record, keeping its module tag
          // as a patched text does; the orphan's own text goes to the history.
          const text = decision.draft ?? orphanRecord.text;
          const drafted = text !== orphanRecord.text;
          translations[lang] = {
            ...carriedRecord(orphanRecord),
            text,
            needsReview: true,
            reviewSource: 'orphan',
            timestamp: now,
          };
          seedHistory[lang] = orphanHistory(orphanRecord, drafted);
          writtenTexts.set(lang, text);
          aiLanguages.push(lang);
          break;
        }
        case 'keep-target': {
          // Without a target record the orphan's text would have nowhere to go.
          // The review offers to keep only a text the target has.
          if (!targetRecord) {
            throw new OrphanReviewStaleError(
              `the review is out of date: the target has no ${lang} translation to keep`,
            );
          }
          keepTarget(lang, targetRecord, orphanRecord);
          break;
        }
        default:
          throw new ValidationError(`unknown decision for ${lang}`);
      }
    }
    // The orphan records still undecided are empty ones. Their prior versions
    // go to the target's record for the language, or are dropped without one.
    for (const [lang, orphanRecord] of Object.entries(orphan.translations)) {
      if (Object.hasOwn(decisions, lang)) continue;
      const targetRecord = ownRecord(target, lang);
      if (targetRecord) keepTarget(lang, targetRecord, orphanRecord);
    }

    const curation = carriedCuration(orphan, target);
    const curatedTarget: StringEntry = { ...target, ...curation };
    const lqaResults: StringEntry['lqaResults'] = {};
    for (const [lang, text] of writtenTexts) {
      const verdict = await lqaGate.check(curatedTarget, text, lang, { projectId });
      // The rewrite warning goes with the draft, as the AI pass adds it; a
      // warning never changes `passed`.
      lqaResults[lang] = rewriteWarned.has(lang)
        ? { ...verdict, issues: [...verdict.issues, largeRewriteIssue()] }
        : verdict;
    }
    // Only the texts the person typed are manual edits; the same write also
    // carries patched, carried, AI-draft and flagged texts.
    const auditsEdits = async (): Promise<boolean> =>
      typeof recordManualEdits === 'function' ? recordManualEdits() : recordManualEdits === true;

    const entry = await this.ss.updateEntry(
      projectId,
      targetId,
      {
        ...curation,
        flaggedNew: false,
        ...(Object.keys(translations).length > 0 ? { translations } : {}),
        ...(writtenTexts.size > 0 ? { lqaResults } : {}),
      },
      {
        seedHistory,
        ...(editedLanguages.length > 0 && (await auditsEdits())
          ? { recordManualEdits: editedLanguages }
          : {}),
      },
    );
    await this.ss.deleteEntry(projectId, orphanId);
    logger.info('orphan:accepted', {
      projectId,
      orphanId,
      targetId,
      aiLanguages,
      patchedLanguages,
      draftLanguages,
    });
    return {
      entry,
      aiLanguages,
      patchedLanguages,
      draftLanguages,
      oldSourceText: orphan.sourceText,
      previousTranslations,
      currentTranslations,
    };
  }
}

export const orphanManager = new OrphanManager();
