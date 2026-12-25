import type { ConflictDecision, TranslationRecord } from '@zercade-dev/narn-shared';
import { withTranslationHistory } from '../../storage/pg-string-store.js';
import { getStringStore, getWebCopyStore } from '../../storage/registry.js';
import type { CopyText, SetAside } from '../../storage/types.js';

/** A text of a copy that the web version didn't take. */
export interface Conflict extends Pick<SetAside, 'reason' | 'author'> {
  entryId: string;
  language: string;
  source: string;
  mine: TranslationRecord;
  /** What the web version has instead, and so does the copy. */
  theirs?: TranslationRecord;
}

export async function listConflicts(projectId: string): Promise<Conflict[]> {
  const setAside = await getWebCopyStore().listSetAside(projectId);
  if (setAside.length === 0) return [];
  const ids = [...new Set(setAside.map(({ entryId }) => entryId))];
  const entries = await getStringStore().findByIdPrefix(projectId, ids);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return setAside.map(({ entryId, language, setAside: { record, reason, author, source } }) => {
    const entry = byId.get(entryId);
    return {
      entryId,
      language,
      source: entry?.sourceText ?? source ?? '',
      mine: record,
      theirs: entry?.translations[language],
      reason,
      ...(author && { author }),
    };
  });
}

const keyOf = ({ entryId, language }: Pick<CopyText, 'entryId' | 'language'>) =>
  `${language}:${entryId}`;

/**
 * Settles conflicts. `mine` goes to the web version with the next sync and replaces the
 * text there, unless somebody changes that before. A decision only counts while `isShown`
 * says that whoever made it knows the text of the web version. Answers with those that
 * counted.
 */
export function settleConflicts<T extends ConflictDecision>(
  projectId: string,
  decisions: readonly T[],
  isShown: (decision: T, theirs: TranslationRecord | undefined) => boolean,
): Promise<T[]> {
  return getWebCopyStore().change(projectId, async (writer) => {
    const ids = [...new Set(decisions.map(({ entryId }) => entryId))];
    const entries = new Map((await writer.readEntries(ids)).map((entry) => [entry.id, entry]));
    const noted = new Map((await writer.readTexts(ids)).map((one) => [keyOf(one), one]));
    const settled: T[] = [];
    const unsent: CopyText[] = [];
    const changed = new Set<string>();
    const now = Date.now();
    for (const decision of decisions) {
      const { entryId, language, keep } = decision;
      const note = noted.get(keyOf(decision));
      const setAside = note?.setAside;
      const entry = entries.get(entryId);
      const theirs = entry?.translations[language];
      // Once its string is gone, a text has nowhere to go.
      if (!setAside || (keep === 'mine' && !entry) || !isShown(decision, theirs)) continue;
      noted.delete(keyOf(decision));
      settled.push(decision);
      if (keep === 'theirs') {
        // Its status may have been changed here, and that still has to be sent.
        if (note!.isUnsent) unsent.push({ ...note!, setAside: null });
        continue;
      }
      const { [language]: _, ...checks } = entry!.lqaResults;
      // Whoever undoes the run it comes from wants the text back from before that. The web
      // version has had another one since, so this decision isn't part of the run.
      const { runId: _run, ...record } = setAside.record;
      const mine = withTranslationHistory(theirs, { ...record, timestamp: now });
      entries.set(entryId, {
        ...entry!,
        translations: { ...entry!.translations, [language]: mine },
        lqaResults: setAside.check ? { ...checks, [language]: setAside.check } : checks,
        updatedAt: now,
      });
      changed.add(entryId);
      // An approval made here may have arrived already.
      const { base, sent } = note!.isUnsent ? note! : { base: withoutHistory(theirs), sent: [] };
      unsent.push({ entryId, language, base, isUnsent: true, sent, setAside: null });
    }
    await writer.writeEntries([...entries.values()].filter(({ id }) => changed.has(id)));
    await writer.removeTexts(settled);
    await writer.writeTexts(unsent);
    return settled;
  });
}

function withoutHistory(record: TranslationRecord | undefined): TranslationRecord | null {
  if (!record) return null;
  const { previousVersions: _, ...rest } = record;
  return rest;
}
