import { readDialogSettings } from '../hooks/use-dialog-settings.js';
import { useUiSettings } from '../stores/ui-settings-store.js';

/** What the reviews write in unless a request names another language. */
export const DEFAULT_REVIEW_LANGUAGE = 'en';

/** Where the dialog of the AI review of translations keeps its last-used settings. */
export const AI_REVIEW_DIALOG_KEY = 'ai-review';

/** The part of those settings that is about the reply language. */
export const REVIEW_LANGUAGE_SETTINGS = {
  responseLanguage: DEFAULT_REVIEW_LANGUAGE,
  // False while `responseLanguage` is only the default that a start wrote down.
  responseLanguageChosen: false,
};

/**
 * The reply language somebody chose, or null: then it is the language of the
 * app. A remembered English without the flag is no choice, because every start
 * stores the default.
 */
export function chosenReviewLanguage(remembered: string, isChosen: boolean): string | null {
  return isChosen || remembered !== DEFAULT_REVIEW_LANGUAGE ? remembered || null : null;
}

/**
 * The reply language for an AI review of translations that starts without its
 * dialog, as a request field. Empty for English, which the server writes anyway.
 */
export function reviewLanguageField(): { responseLanguage?: string } {
  const remembered = readDialogSettings(AI_REVIEW_DIALOG_KEY, REVIEW_LANGUAGE_SETTINGS);
  const language =
    chosenReviewLanguage(remembered.responseLanguage, remembered.responseLanguageChosen) ??
    useUiSettings.getState().language;
  return language === DEFAULT_REVIEW_LANGUAGE ? {} : { responseLanguage: language };
}
