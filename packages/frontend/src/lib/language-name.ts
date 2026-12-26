import { LANG_NAMES, PSEUDO_LANGUAGE_CODE } from '@zercade-dev/narn-shared';
import i18n from '../i18n/index.js';

/**
 * A language code as a name inside a sentence ("fr" -> "French" in an English
 * UI, "francés" in a Spanish one). Falls back to the raw code, which is what
 * the synthetic `pseudo-test` language and any non-standard tag resolve to.
 *
 * English uses the names of the registry, so a name reads the same here, in
 * the CSV columns and in the texts of the server.
 *
 * `Intl.DisplayNames` parses any syntactically valid BCP-47 tag, even one
 * whose primary subtag it doesn't recognise: `"pseudo-test"` gets read as
 * language `pseudo` plus the script subtag `Test`, producing the misleading
 * `"pseudo (Test)"` instead of throwing or echoing the code. So the primary
 * subtag is checked in isolation first: an unrecognised primary subtag
 * (resolves to itself) means the whole tag is untrustworthy, regardless of
 * what the full multi-subtag lookup returns.
 */
export function languageName(code: unknown): string {
  if (typeof code !== 'string' || code === '') return '?';
  if (code === PSEUDO_LANGUAGE_CODE) return code;
  const locale = i18n.resolvedLanguage ?? 'en';
  if (locale === 'en' && code in LANG_NAMES) return LANG_NAMES[code];
  try {
    // `Intl.DisplayNames` resolves this locale list to one best-fit locale up
    // front, and answers every `.of()` call from it: 'en' is only reached when
    // ICU does not support the locale, never for a single unknown code.
    const displayNames = new Intl.DisplayNames([locale, 'en'], { type: 'language' });
    const primarySubtag = code.split('-')[0];
    if (displayNames.of(primarySubtag) === primarySubtag) return code;
    const display = displayNames.of(code);
    return display && display !== code ? display : code;
  } catch {
    return code;
  }
}

/**
 * A language code as a name that stands alone: a column header, a checkbox, an
 * option of a list. Many languages write these names in lowercase inside a
 * sentence, so the first letter is raised here. The pseudo language has a name
 * in this place, and an unknown code stays as it is.
 */
export function languageLabel(code: string): string {
  if (code === PSEUDO_LANGUAGE_CODE) return LANG_NAMES[code];
  const name = languageName(code);
  if (name === code) return code;
  const [first = ''] = name;
  return first.toLocaleUpperCase(i18n.resolvedLanguage ?? 'en') + name.slice(first.length);
}
