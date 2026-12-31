import { useTranslation } from 'react-i18next';
import { say, sentence, type Sentence } from './sentence.js';

/** Says a sentence of the vault dialog in the language of the app. */
export function useSay() {
  const { t, i18n } = useTranslation('vault');
  return (what: string | Sentence | Sentence[], values?: Sentence['values']): string =>
    say(t, typeof what === 'string' ? sentence(what, values) : what, i18n.language);
}
