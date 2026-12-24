import type { TranslationRecord } from '@zercade-dev/narn-shared';
import { translationKey } from './sent-texts.js';

/**
 * By translation, while a save of it has no answer: the texts the person has seen there
 * and those this page has sent. Any of them can be stored by now.
 */
const unanswered = new Map<string, readonly string[]>();

interface Seen {
  /** By language, for the server. */
  readonly texts: Readonly<Record<string, readonly string[]>>;
  /** Once the server has answered. */
  readonly forget: () => void;
}

/**
 * Collects what the person knew when they wrote `translations`. In a copy of a web project,
 * a sync can store another text there at any time, and they don't mean to replace that one.
 */
export function noteSeen(
  projectId: string,
  entryId: string,
  translations: Readonly<Record<string, Pick<TranslationRecord, 'text'>>>,
  textBefore: (language: string) => string,
): Seen {
  const saves = Object.entries(translations).map(([language, { text }]) => {
    const key = translationKey(projectId, entryId, language);
    const seen = [...new Set([...(unanswered.get(key) ?? []), textBefore(language)])];
    const withSent = [...seen, text];
    unanswered.set(key, withSent);
    return { language, key, seen, withSent };
  });
  return {
    texts: Object.fromEntries(saves.map(({ language, seen }) => [language, seen])),
    forget() {
      for (const { key, withSent } of saves) {
        // Unless one more was sent since.
        if (unanswered.get(key) === withSent) unanswered.delete(key);
      }
    },
  };
}
