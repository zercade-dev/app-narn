import { loadLocale } from '../i18n/index.js';
import { useUiSettings, type UiLanguage } from '../stores/ui-settings-store.js';
import { THEME_STORAGE_KEY } from '../themes/theme-registry.js';
import { isSharedEntry, scoped, sharedKeyId } from './shared-project.js';
import { isUiLang, UI_LANGS } from './url-state.js';

/** The first language of the browser that NARN speaks. */
export function browserLanguage(wanted: readonly string[]): UiLanguage {
  for (const tag of wanted.map((language) => language.toLowerCase())) {
    if (isUiLang(tag)) return tag;
    if (/^zh\b/.test(tag)) return /\b(hant|tw|hk|mo)\b/.test(tag) ? 'zh-hant' : 'zh-hans';
    const similar = UI_LANGS.find((code) => code.split('-')[0] === tag.split('-')[0]);
    if (similar) return similar;
  }
  return 'en';
}

/**
 * People reach these pages by a link, often without having seen NARN before, and
 * nobody asks them for a language, a look or a mode. So it starts in the language of
 * the address or of their browser, with the look the chooser recommends, and a
 * shared project in Simple mode. Whatever they have chosen here before wins.
 */
export async function startForGuests(): Promise<void> {
  const { language, setLanguage, uiMode, setUiMode } = useUiSettings.getState();
  const asked = new URLSearchParams(globalThis.location.search).get('lang');
  const isChosen = localStorage.getItem(scoped('translator-ui-settings')) !== null;
  const start = isUiLang(asked)
    ? asked
    : isChosen
      ? language
      : browserLanguage(navigator.languages ?? []);
  // English is always there, and good enough when the texts can't be loaded.
  await loadLocale(start).catch(() => {});
  if (start !== language || isUiLang(asked)) setLanguage(start);
  // From now on the one chosen on the page counts, also after a reload. In a shared
  // project the address keeps up with it.
  if (isSharedEntry) globalThis.history.replaceState(null, '', globalThis.location.pathname);
  if (sharedKeyId !== null && uiMode === null) setUiMode('simple');
  // Not saved, so somebody who gets an account later is still asked.
  if (localStorage.getItem(THEME_STORAGE_KEY) === null) useUiSettings.setState({ theme: 'techno' });
}
