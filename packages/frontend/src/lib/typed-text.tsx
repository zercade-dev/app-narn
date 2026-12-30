import i18n from '../i18n/index.js';
import { ApiError } from '../hooks/use-api.js';
import { languageName } from './language-name.js';
import { translationKey } from './sent-texts.js';
import { toast } from './toast.js';
import { errorMessage } from './utils.js';

/** A text somebody has typed, and the translation it is for. */
export interface TypedText {
  readonly projectId: string;
  readonly entryId: string;
  readonly language: string;
  readonly text: string;
}

/**
 * Gives a typed text back, because its string has left the project and it can't be saved
 * any more. The message stays until it is closed or the text is copied.
 */
export function handBack({ projectId, entryId, language, text }: TypedText): void {
  if (!text) return;
  const id = `typed:${translationKey(projectId, entryId, language)}`;
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      toast.dismiss(id);
      toast.success(i18n.t('stage-details:copied'));
    } catch {
      // Some browsers refuse. It can still be selected by hand.
      toast.error(i18n.t('stage-details:copyFailed'));
    }
  };
  toast.warning(i18n.t('strings:editor.gone'), {
    id,
    duration: Infinity,
    description: (
      <>
        <p>{i18n.t('strings:editor.goneText', { language: languageName(language) })}</p>
        <p className="mt-1 max-h-40 overflow-y-auto break-words whitespace-pre-wrap" data-content>
          {text}
        </p>
      </>
    ),
    action: {
      label: i18n.t('collab:invites.copy'),
      onClick: (event) => {
        event.preventDefault();
        void copy();
      },
    },
  });
}

/** Says that a typed text couldn't be saved. */
export function reportUnsaved(err: unknown, typed: TypedText, fallback: string): void {
  if (err instanceof ApiError && err.status === 404 && typed.text) handBack(typed);
  else toast.error(errorMessage(err, fallback));
}
