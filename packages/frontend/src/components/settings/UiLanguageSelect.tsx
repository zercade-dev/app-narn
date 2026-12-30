import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { UI_LANGS } from '../../lib/url-state.js';
import { useUiSettings, type UiLanguage } from '../../stores/ui-settings-store.js';

/**
 * Each language named in its own language, never translated — a reader looking
 * for their language scans for the word they know, which is the same word in
 * every UI language. The exhaustive `Record` means adding a code to
 * `UiLanguage` fails the build until its label exists.
 */
export const UI_LANGUAGE_LABELS: Record<UiLanguage, string> = {
  en: 'English',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  id: 'Bahasa Indonesia',
  it: 'Italiano',
  ja: '日本語',
  ko: '한국어',
  'pt-br': 'Português (Brasil)',
  ru: 'Русский',
  th: 'ไทย',
  tr: 'Türkçe',
  vi: 'Tiếng Việt',
  'zh-hans': '简体中文',
  'zh-hant': '繁體中文',
};

export function UiLanguageSelect({ label }: { readonly label: string }) {
  const language = useUiSettings((s) => s.language);
  const setLanguage = useUiSettings((s) => s.setLanguage);
  return (
    <Select
      value={language}
      onValueChange={(v) => {
        if (v) setLanguage(v as UiLanguage);
      }}
    >
      <SelectTrigger className="w-56" aria-label={label} data-testid="ui-language-select">
        <SelectValue>
          {(v: string | null) => (v ? (UI_LANGUAGE_LABELS[v as UiLanguage] ?? v) : v)}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {/*
          Rendered from UI_LANGS rather than hand-listed: a hardcoded list
          here is a second source of truth that can silently disagree with
          the union, which is how a shipped locale can exist everywhere
          except the one control that switches to it.
        */}
        {UI_LANGS.map((code) => (
          <SelectItem key={code} value={code}>
            {UI_LANGUAGE_LABELS[code]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
