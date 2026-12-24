import { isDeepStrictEqual } from 'node:util';
import type { StringEntry, TranslationRecord } from '@zercade-dev/narn-shared';
import { withTranslationHistory } from '../../storage/pg-string-store.js';
import { getWebCopyStore } from '../../storage/registry.js';
import type { CopyText, WebCopy } from '../../storage/types.js';
import { ProjectNotFoundError } from '../../types/errors.js';
import { withoutSettings } from '../../utils/readable-project.js';
import { takeTurns } from '../../utils/take-turns.js';
import { isSameText, type SentText } from '../protocol.js';
import type { WebAnswer } from './answer.js';
import type { Outbox } from './outbox.js';
import { settle, settleGone, type TextState } from './settle.js';

/** What an exchange did to a copy. */
export interface MergeResult {
  /** Strings that others have changed or added. */
  received: number;
  /** Whether texts of this side now follow another text of the web version, so they can go. */
  canSendMore: boolean;
  copy: WebCopy;
}

const keyOf = (entryId: string, language: string) => `${language}:${entryId}`;

/**
 * Brings the answer of an exchange into a copy: everything as it is in the web version,
 * plus the texts that haven't arrived there. All of it or, after an error, nothing.
 */
export function mergeAnswer(
  copy: WebCopy,
  { texts, entryIds }: Outbox,
  { start, refused, project, glossaries, entries, end }: WebAnswer,
): Promise<MergeResult> {
  const sentTexts = new Map(texts.map((one) => [keyOf(one.id, one.language), one]));
  const refusals = new Map(refused.map((one) => [keyOf(one.id, one.language), one.reason]));
  return getWebCopyStore().change(copy.projectId, async (writer) => {
    const letOthers = takeTurns();
    const now = Date.now();
    // It may have come to an end while the web version was answering.
    if (copy.cursor !== '' && !(await writer.readCopy())) {
      throw new ProjectNotFoundError(copy.projectId);
    }
    const there = new Set(entries.map(({ entry }) => entry.id));
    const ids = start.full ? undefined : [...new Set([...there, ...entryIds])];
    const here = await writer.readEntries(ids);
    const mineById = new Map(here.map((entry) => [entry.id, entry]));
    const noted = new Map(
      (await writer.readTexts(ids)).map((one) => [keyOf(one.entryId, one.language), one]),
    );
    const notedLanguages = new Map<string, string[]>();
    for (const { entryId, language } of noted.values()) {
      notedLanguages.set(entryId, [...(notedLanguages.get(entryId) ?? []), language]);
    }

    const notes: CopyText[] = [];
    const settled: CopyText[] = [];
    const note = (key: string, after: CopyText | undefined) => {
      const before = noted.get(key);
      if (!after) settled.push(...(before ? [before] : []));
      else if (!isDeepStrictEqual(after, before)) notes.push(after);
    };
    const decide = (
      entryId: string,
      language: string,
      state: Pick<TextState, 'theirs' | 'entry' | 'author'>,
    ) => {
      const key = keyOf(entryId, language);
      const ours = mineById.get(entryId);
      const { keep, note: after } = settle({
        ...state,
        noted: noted.get(key),
        mine: ours?.translations[language],
        check: ours?.lqaResults[language],
        sent: sentTexts.get(key),
        refusal: refusals.get(key),
      });
      note(key, after);
      return keep;
    };

    /** A string as it is in the web version, with the texts of this side that stay. */
    const merge = ({ entry, authors }: (typeof entries)[number]): StringEntry => {
      const mine = mineById.get(entry.id);
      const translations: StringEntry['translations'] = {};
      const lqaResults = { ...entry.lqaResults };
      const languages = new Set([
        ...Object.keys(entry.translations),
        ...Object.keys(mine?.translations ?? {}),
        // Of texts that may be gone on both sides.
        ...(notedLanguages.get(entry.id) ?? []),
      ]);
      for (const language of languages) {
        const ours = mine?.translations[language];
        const theirs = entry.translations[language];
        const keep = decide(entry.id, language, { theirs, entry, author: authors?.[language] });
        let text = ours;
        if (isSameText(ours, theirs)) {
          // Stays as it is here, so its run can still be undone.
          text ??= theirs;
        } else if (keep === 'theirs') {
          text = theirs && withTranslationHistory(ours, theirs);
        } else {
          delete lqaResults[language];
          const check = mine?.lqaResults[language];
          if (check) lqaResults[language] = check;
        }
        if (text) translations[language] = text;
      }
      return { ...entry, translations, lqaResults, updatedAt: mine?.updatedAt ?? now };
    };

    const changed: StringEntry[] = [];
    const all: StringEntry[] = [];
    let received = 0;
    for (const part of entries) {
      await letOthers();
      const before = mineById.get(part.entry.id);
      let after = merge(part);
      if (!isDeepStrictEqual(before, after)) {
        after = { ...after, updatedAt: now };
        changed.push(after);
        if (!before || hasNews(before, after)) received += 1;
      }
      if (start.full) all.push(after);
    }

    for (const [key, one] of noted) {
      const { entryId, language, base, isUnsent } = one;
      if (there.has(entryId)) continue;
      const entry = mineById.get(entryId);
      if (entry && start.full) {
        note(key, settleGone(one, entry));
      } else if (isUnsent && refusals.get(key) !== 'gone') {
        // Nothing new about its string, so the web version has what it had or what was sent.
        const text = sentTexts.get(key);
        decide(entryId, language, { theirs: text ? recordOf(text, now) : (base ?? undefined) });
      }
    }

    if (project) {
      // The web version never sends settings of AI providers. Those of another server could
      // lead the person's own keys somewhere else.
      const moduleConfigs = withoutSettings(project.project.moduleConfigs);
      await writer.writeProject({ ...project.project, moduleConfigs, id: copy.projectId });
    }
    if (project || !isDeepStrictEqual(copy.access, start.access)) {
      await writer.writeLanguages(start.access.writable);
    }
    const hasOtherOrder =
      start.full &&
      (all.length !== here.length || all.some(({ id }, position) => id !== here[position]!.id));
    if (hasOtherOrder) await writer.removeAllEntries();
    await writer.writeEntries(hasOtherOrder ? all : changed);
    if (glossaries) await writer.writeGlossaries(glossaries.glossaries, glossaries.overrides);
    await writer.removeTexts(settled);
    await writer.writeTexts(notes);
    const after: WebCopy = {
      ...copy,
      cursor: end.cursor,
      have: {
        project: project?.digest ?? copy.have.project,
        glossaries: glossaries?.digest ?? copy.have.glossaries,
      },
      isComplete: (await writer.readStrings()) === end.strings,
      access: start.access,
      syncedAt: now,
    };
    await writer.writeCopy(after);
    return { received, canSendMore: notes.some(({ isUnsent }) => isUnsent), copy: after };
  });
}

const recordOf = ({ text, status, needsReview }: SentText, now: number): TranslationRecord => ({
  text,
  status,
  needsReview,
  moduleId: 'manual',
  timestamp: now,
});

/** Whether a string has other texts or another context than before. */
function hasNews(before: StringEntry, after: StringEntry): boolean {
  const rest = ({ translations: _t, lqaResults: _c, updatedAt: _u, ...others }: StringEntry) =>
    others;
  const languages = new Set([before, after].flatMap((one) => Object.keys(one.translations)));
  return (
    [...languages].some(
      (language) => !isSameText(before.translations[language], after.translations[language]),
    ) || !isDeepStrictEqual(rest(before), rest(after))
  );
}
