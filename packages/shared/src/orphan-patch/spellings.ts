import { parseNumber } from './numbers.js';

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

function formatValue(
  value: number,
  language: string,
  system: string,
  useGrouping: boolean,
): string {
  return makeFormat(language, {
    useGrouping,
    maximumFractionDigits: 20,
    numberingSystem: system,
  }).format(value);
}

function decimalFor(language: string, system: string): string {
  const parts = makeFormat(language, { numberingSystem: system }).formatToParts(1.5);
  return parts.find((p) => p.type === 'decimal')?.value ?? '.';
}

function groupFor(language: string): string {
  return (
    makeFormat(language, {})
      .formatToParts(1234567)
      .find((p) => p.type === 'group')?.value ?? ''
  );
}

export function numberSpellings(
  token: string,
  sourceLanguage: string,
  targetLanguage: string,
): string[] {
  const value = parseNumber(token, sourceLanguage);
  if (Number.isNaN(value)) return [token];
  const out = new Set<string>([token]);
  for (const system of systemsFor(targetLanguage)) {
    out.add(formatValue(value, targetLanguage, system, true));
    out.add(formatValue(value, targetLanguage, system, false));
  }
  out.add(formatValue(value, 'en', 'latn', false));
  return [...out];
}

const digitMaps = new Map<string, Map<string, number>>();

function digitMap(system: string): Map<string, number> {
  const cached = digitMaps.get(system);
  if (cached) return cached;
  const map = new Map<string, number>();
  const fmt = makeFormat('en', { numberingSystem: system, useGrouping: false });
  for (let d = 0; d <= 9; d++) map.set(fmt.format(d), d);
  digitMaps.set(system, map);
  return map;
}

const isSpaceLike = (ch: string): boolean => ch === ' ' || ch === '\u00A0' || ch === '\u202F';

function splitSource(token: string, language: string): { int: string; frac: string } {
  const group = groupFor(language);
  let int = '';
  let frac = '';
  let inFraction = false;
  for (const ch of token) {
    if (ch >= '0' && ch <= '9') {
      if (inFraction) frac += ch;
      else int += ch;
    } else if (ch === group || (isSpaceLike(ch) && isSpaceLike(group))) continue;
    else inFraction = true;
  }
  return { int, frac };
}

function groupDigits(int: string, separator: string): string {
  let out = '';
  for (let i = 0; i < int.length; i++) {
    if (i > 0 && (int.length - i) % 3 === 0) out += separator;
    out += int[i];
  }
  return out;
}

export function formatLike(
  newToken: string,
  foundSpelling: string,
  sourceLanguage: string,
  targetLanguage: string,
): string {
  if (Number.isNaN(parseNumber(newToken, sourceLanguage))) return newToken;
  const { int, frac } = splitSource(newToken, sourceLanguage);

  const chars = [...foundSpelling];
  let system = 'latn';
  for (const candidate of systemsFor(targetLanguage)) {
    const map = digitMap(candidate);
    if (chars.some((ch) => map.has(ch))) {
      system = candidate;
      break;
    }
  }
  const map = digitMap(system);
  const glyphs = new Map<number, string>();
  for (const [glyph, digit] of map) glyphs.set(digit, glyph);
  const write = (text: string): string =>
    [...text].map((ch) => (ch >= '0' && ch <= '9' ? (glyphs.get(Number(ch)) ?? ch) : ch)).join('');

  let foundGroup: string | undefined;
  let foundDecimal: string | undefined;
  chars.forEach((ch, i) => {
    if (map.has(ch)) return;
    let following = 0;
    while (map.has(chars[i + 1 + following] ?? '')) following++;
    if (following === 3) foundGroup = ch;
    else foundDecimal = ch;
  });

  const integer = foundGroup === undefined ? int : groupDigits(int, foundGroup);
  if (frac === '') return write(integer);
  const decimal = foundDecimal ?? decimalFor(targetLanguage, system);
  return write(integer + decimal + frac);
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
