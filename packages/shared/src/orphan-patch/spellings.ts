import { canonicalDecimal, toPlainDecimal } from './numbers.js';

/** Extra numbering systems a target language may write digits in; `latn` is always tried. Keyed by primary subtag. */
export const NATIVE_DIGIT_SYSTEMS: Readonly<Record<string, readonly string[]>> = {
  ar: ['arab'],
  fa: ['arabext'],
  ur: ['arabext'],
  hi: ['deva'],
  mr: ['deva'],
  ne: ['deva'],
  bn: ['beng'],
  th: ['thai'],
  ja: ['fullwide'],
  zh: ['fullwide'],
  ko: ['fullwide'],
};

function nativeSystems(language: string): readonly string[] {
  const primary = language.toLowerCase().split('-')[0] ?? '';
  return Object.hasOwn(NATIVE_DIGIT_SYSTEMS, primary) ? (NATIVE_DIGIT_SYSTEMS[primary] ?? []) : [];
}

function systemsFor(language: string): string[] {
  return ['latn', ...nativeSystems(language)];
}

/** Entries a cache of Intl objects holds before it starts over. */
const INTL_CACHE_LIMIT = 500;

/**
 * Intl objects are immutable and far costlier to build than to use, and a
 * review formats and classifies the same few numbers in the same languages
 * many times, so each is built once per locale and options.
 */
function cachedIntl<T>(cache: Map<string, T>, key: string, build: () => T): T {
  let value = cache.get(key);
  if (value === undefined) {
    if (cache.size >= INTL_CACHE_LIMIT) cache.clear();
    value = build();
    cache.set(key, value);
  }
  return value;
}

const numberFormats = new Map<string, Intl.NumberFormat>();

/** The language's number format with exactly `digits` fraction digits; an unknown language formats as English. */
function makeFormat(
  language: string,
  numberingSystem: string,
  useGrouping: boolean,
  digits: number,
): Intl.NumberFormat {
  return cachedIntl(
    numberFormats,
    `${language}|${numberingSystem}|${useGrouping}|${digits}`,
    () => {
      const options: Intl.NumberFormatOptions = {
        numberingSystem,
        useGrouping,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      };
      try {
        return new Intl.NumberFormat(language, options);
      } catch (err) {
        if (err instanceof RangeError) return new Intl.NumberFormat('en', options);
        throw err;
      }
    },
  );
}

const pluralRules = new Map<string, Intl.PluralRules>();

/** The language's plural rules for numbers shown with `minimumFractionDigits`; an unknown language follows English. */
function makePluralRules(language: string, minimumFractionDigits: number): Intl.PluralRules {
  return cachedIntl(pluralRules, `${language}|${minimumFractionDigits}`, () => {
    try {
      return new Intl.PluralRules(language, { minimumFractionDigits });
    } catch (err) {
      if (!(err instanceof RangeError)) throw err;
      return new Intl.PluralRules('en', { minimumFractionDigits });
    }
  });
}

/** Intl writes at most this many fraction digits. */
const MAX_FRACTION_DIGITS = 100;
const DIGIT = /\p{Nd}/u;

function fractionDigits(decimal: string): number {
  const point = decimal.indexOf('.');
  return point === -1 ? 0 : decimal.length - point - 1;
}

/**
 * The token's exact value as a plain decimal string, or undefined when it has
 * none Intl can write: a token that is not a well-formed number in the language
 * (a chained "1.2.3", or a group mark between digits that are not groups of
 * three), a value beyond the floating-point range (which Intl writes as ∞), or
 * more fraction digits than Intl accepts.
 */
export function exactDecimal(token: string, language: string): string | undefined {
  const decimal = toPlainDecimal(token, language);
  if (decimal === undefined || !Number.isFinite(Number(decimal))) return undefined;
  return fractionDigits(decimal) <= MAX_FRACTION_DIGITS ? decimal : undefined;
}

/** One way a translation may write a source number. */
export interface SpellingStyle {
  /** The old source token written in this style. */
  spelling: string;
  /** Writes a new source token in this same style. */
  render: (newToken: string) => string;
  /** True for the target locale's own formats; false for the token as the source wrote it and for the plain form. */
  localized: boolean;
}

/**
 * Every style a translation may write `token` in, in order of preference: the
 * token as the source wrote it; the target locale's formats in Latin digits and
 * then each native digit system, each with grouping and without; and the plain
 * form with a "." decimal point and no grouping. A render formats the new token
 * from its exact decimal string, never through a floating-point number, with as
 * many fraction digits as the new token has; a new token with no exact value is
 * written verbatim. A token with no exact value has only the first style.
 */
export function spellingStyles(
  token: string,
  sourceLanguage: string,
  targetLanguage: string,
): SpellingStyle[] {
  const styles: SpellingStyle[] = [
    { spelling: token, render: (newToken) => newToken, localized: false },
  ];
  if (exactDecimal(token, sourceLanguage) === undefined) return styles;
  const add = (render: (newToken: string) => string, localized: boolean): void => {
    styles.push({ spelling: render(token), render, localized });
  };
  for (const numberingSystem of systemsFor(targetLanguage)) {
    for (const useGrouping of [true, false]) {
      add((newToken) => {
        const decimal = exactDecimal(newToken, sourceLanguage);
        if (decimal === undefined) return newToken;
        const format = makeFormat(
          targetLanguage,
          numberingSystem,
          useGrouping,
          fractionDigits(decimal),
        );
        // Intl formats a decimal string exactly; the ES2022 lib only types numbers.
        return format.format(decimal as unknown as number);
      }, true);
    }
  }
  add((newToken) => exactDecimal(newToken, sourceLanguage) ?? newToken, false);
  return styles;
}

export function numberSpellings(
  token: string,
  sourceLanguage: string,
  targetLanguage: string,
): string[] {
  return [...new Set(spellingStyles(token, sourceLanguage, targetLanguage).map((s) => s.spelling))];
}

/** The rendered number without group marks: its digits and, when it has a fraction, the mark before the last `fractionDigitCount` digits. */
function withoutGrouping(rendered: string, fractionDigitCount: number): string {
  let out = '';
  let digits = 0;
  for (const ch of [...rendered].reverse()) {
    if (DIGIT.test(ch)) {
      out = ch + out;
      digits++;
    } else if (fractionDigitCount > 0 && digits === fractionDigitCount) {
      out = ch + out;
    }
  }
  return out;
}

/**
 * Writes `newToken` the way a translation wrote `spelling`, or gives undefined
 * when that is in doubt. A new token with no exact value is never written. Every
 * style that spells the old token as `spelling` is a reading of how the
 * translator wrote it. The target locale's own formats are right by
 * construction; the source's spelling and the plain form must read back as the
 * new value in the target language, so a copied "1.125" that German reads as
 * 1125 is a doubt. The readings must then agree, except in grouping alone:
 * German "0,125" cannot show whether grouping was on, and "2.000" and "2000" are
 * both correct German, so the first reading is used. Any other disagreement,
 * such as the source's "2.5" against German "2,5", is a doubt.
 */
export function rewriteSpelling(
  styles: SpellingStyle[],
  spelling: string,
  newToken: string,
  sourceLanguage: string,
  targetLanguage: string,
): string | undefined {
  const decimal = exactDecimal(newToken, sourceLanguage);
  if (decimal === undefined) return undefined;
  const value = canonicalDecimal(decimal);
  const renders: string[] = [];
  for (const style of styles) {
    if (style.spelling !== spelling) continue;
    const rendered = style.render(newToken);
    if (!style.localized) {
      const readBack = toPlainDecimal(rendered, targetLanguage);
      if (readBack === undefined || canonicalDecimal(readBack) !== value) return undefined;
    }
    renders.push(rendered);
  }
  const [first] = renders;
  if (first === undefined) return undefined;
  const digits = fractionDigits(decimal);
  const shape = withoutGrouping(first, digits);
  return renders.every((r) => withoutGrouping(r, digits) === shape) ? first : undefined;
}

/**
 * The token's plural category in the target language. Visible fraction digits
 * count, as in CLDR: English "1" is one but "1.0" is other. A token with no
 * value is other.
 */
export function pluralCategory(
  token: string,
  sourceLanguage: string,
  targetLanguage: string,
): Intl.LDMLPluralRule {
  const decimal = toPlainDecimal(token, sourceLanguage);
  const value = decimal === undefined ? Number.NaN : Number(decimal);
  const minimumFractionDigits =
    decimal === undefined ? 0 : Math.min(fractionDigits(decimal), MAX_FRACTION_DIGITS);
  return makePluralRules(targetLanguage, minimumFractionDigits).select(value);
}
