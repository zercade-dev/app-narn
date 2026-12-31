/** A sentence of the dialog that is put together before anybody translates it. */
import type { TFunction } from 'i18next';

export interface Sentence {
  key: string;
  /** Other sentences and lists of them can stand inside of one. */
  values?: Record<string, string | number | Sentence | Sentence[]>;
}

export const sentence = (key: string, values?: Sentence['values']): Sentence => ({ key, values });

/** Several are a list: "A", "B", and "C". */
export function say(t: TFunction, what: Sentence | Sentence[], language: string): string {
  if (Array.isArray(what)) {
    const parts = what.map((one) => say(t, one, language));
    return new Intl.ListFormat(language, { type: 'conjunction' }).format(parts);
  }
  const filled = Object.entries(what.values ?? {}).map(([name, value]) => [
    name,
    typeof value === 'object' ? say(t, value, language) : value,
  ]);
  return t(what.key, Object.fromEntries(filled) as Record<string, string | number>);
}
