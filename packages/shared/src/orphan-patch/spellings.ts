import { parseNumber, toPlainDecimal } from './numbers.js';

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

function makeFormat(language: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  try {
    return new Intl.NumberFormat(language, options);
  } catch (err) {
    if (err instanceof RangeError) return new Intl.NumberFormat('en', options);
    throw err;
  }
}

/** Intl writes at most this many fraction digits. */
const MAX_FRACTION_DIGITS = 100;
const PLAIN_DECIMAL = /^\d+(?:\.\d+)?$/;
const DIGIT = /\p{Nd}/u;
const ONLY_DIGITS = /^\p{Nd}+$/u;

function fractionDigits(decimal: string): number {
  const point = decimal.indexOf('.');
  return point === -1 ? 0 : decimal.length - point - 1;
}

/**
 * The token's exact value as a plain decimal string, or undefined when Intl
 * cannot write it exactly: a chained token such as "1.2.3", a value beyond the
 * floating-point range (which Intl writes as ∞), or more fraction digits than
 * Intl accepts.
 */
function exactDecimal(token: string, language: string): string | undefined {
  const decimal = toPlainDecimal(token, language);
  if (!PLAIN_DECIMAL.test(decimal) || !Number.isFinite(Number(decimal))) return undefined;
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
        const digits = fractionDigits(decimal);
        const format = makeFormat(targetLanguage, {
          numberingSystem,
          useGrouping,
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        });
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
 * Writes `newToken` the way a translation wrote `spelling`. Every style that
 * spells the old token as `spelling` is a reading of how the translator wrote
 * it, and they must agree on the new text. Renderings that are each correct in
 * the target locale may differ in grouping alone: German "0,125" cannot show
 * whether grouping was on, and "2.000" and "2000" are both correct German; the
 * first style's rendering is used. Any other disagreement, such as the source's
 * "2.5" against German "2,5", or the source's "1,000", which German reads as
 * one, is a doubt and gives undefined.
 */
export function rewriteSpelling(
  styles: SpellingStyle[],
  spelling: string,
  newToken: string,
  sourceLanguage: string,
): string | undefined {
  const renders = styles.filter((s) => s.spelling === spelling).map((s) => s.render(newToken));
  const [first] = renders;
  if (first === undefined || renders.every((r) => r === first)) return first;
  const localized = new Set(styles.filter((s) => s.localized).map((s) => s.render(newToken)));
  if (!renders.every((r) => localized.has(r) || ONLY_DIGITS.test(r))) return undefined;
  const decimal = exactDecimal(newToken, sourceLanguage);
  if (decimal === undefined) return undefined;
  const digits = fractionDigits(decimal);
  const shape = withoutGrouping(first, digits);
  return renders.every((r) => withoutGrouping(r, digits) === shape) ? first : undefined;
}

export function pluralCategory(
  token: string,
  sourceLanguage: string,
  targetLanguage: string,
): Intl.LDMLPluralRule {
  const value = parseNumber(token, sourceLanguage);
  let rules: Intl.PluralRules;
  try {
    rules = new Intl.PluralRules(targetLanguage);
  } catch (err) {
    if (!(err instanceof RangeError)) throw err;
    rules = new Intl.PluralRules('en');
  }
  return rules.select(value);
}
