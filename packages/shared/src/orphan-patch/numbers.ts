export interface NumberToken {
  value: string;
  start: number;
  end: number;
}

export const NUMBER_SLOT = '⟨#⟩';

/*
 * Alternation order matters: skip regions are tried at each position before a
 * digit run, so digits inside them are consumed as part of the skipped region.
 * Both scans share these regions: placeholders, tags, printf tokens, escapes.
 */
const SKIP_REGIONS = String.raw`\{[^{}]*\}|<[^<>]*>|%(?:\d+\$)?[-+#0]*\d*(?:\.\d+)?[a-zA-Z]|\\[a-zA-Z\\"']`;
const GROUP_SPACES = '\u202F\u00A0';
const SCAN = new RegExp(String.raw`${SKIP_REGIONS}|(\d+(?:[.,${GROUP_SPACES}]\d+)*)`, 'g');

/*
 * A translation may write a number in any decimal-digit script and with any
 * locale's marks: the Arabic decimal and group marks, the Arabic comma, a Swiss
 * apostrophe, a raised decimal dot, a full-width comma or full stop, or a typed
 * space of any width. Joining digit runs across all of them keeps each such
 * number one whole token, so part of a number (the 11 of 11.5 written with an
 * Arabic decimal mark, the 5 of "5 000", the 1 of 1,500 written with a
 * full-width comma) never reads as a number of its own.
 */
const LOCALIZED_SEPARATORS = String.raw`.,'\u00B7\u2019\u060C\u066B\u066C\uFF0C\uFF0E\p{Zs}`;
const localizedScan = (extraSeparators: string): RegExp =>
  new RegExp(
    String.raw`${SKIP_REGIONS}|(\p{Nd}+(?:[${LOCALIZED_SEPARATORS}${extraSeparators}]\p{Nd}+)*)`,
    'gu',
  );
const LOCALIZED_SCAN = localizedScan('');
/* Persian often writes the decimal point as a slash; elsewhere a slash separates ratios such as 10/20/30. */
const PERSIAN_SCAN = localizedScan('/');

function scanTokens(text: string, scan: RegExp): NumberToken[] {
  const tokens: NumberToken[] = [];
  for (const match of text.matchAll(scan)) {
    const value = match[1];
    if (value === undefined) continue;
    tokens.push({ value, start: match.index, end: match.index + value.length });
  }
  return tokens;
}

export function findNumberTokens(text: string): NumberToken[] {
  return scanTokens(text, SCAN);
}

/**
 * Number tokens as a translation may write them: digits of any decimal script,
 * joined across any locale's decimal or group mark or a space, and across a
 * slash when `language` is Persian. Skips the same regions as `findNumberTokens`.
 */
export function findLocalizedNumberTokens(text: string, language = ''): NumberToken[] {
  const persian = language.toLowerCase().split('-')[0] === 'fa';
  return scanTokens(text, persian ? PERSIAN_SCAN : LOCALIZED_SCAN);
}

/** Applies `fn` to the prose between skipped regions (placeholders, tags, printf tokens, escapes), leaving those regions untouched. */
export function mapProse(text: string, fn: (prose: string) => string): string {
  let out = '';
  let cursor = 0;
  for (const match of text.matchAll(SCAN)) {
    if (match[1] !== undefined) continue;
    out += fn(text.slice(cursor, match.index)) + match[0];
    cursor = match.index + match[0].length;
  }
  return out + fn(text.slice(cursor));
}

export function slotNumbers(text: string): { slotted: string; numbers: string[] } {
  const tokens = findNumberTokens(text);
  let slotted = '';
  let cursor = 0;
  for (const token of tokens) {
    slotted += text.slice(cursor, token.start) + NUMBER_SLOT;
    cursor = token.end;
  }
  slotted += text.slice(cursor);
  return { slotted, numbers: tokens.map((t) => t.value) };
}

const separatorCache = new Map<string, { group: string; decimal: string }>();

function formatParts(language: string): Intl.NumberFormatPart[] {
  try {
    return new Intl.NumberFormat(language).formatToParts(1234567.5);
  } catch (err) {
    if (err instanceof RangeError) return new Intl.NumberFormat('en').formatToParts(1234567.5);
    throw err;
  }
}

/** The language's own group and decimal marks. */
function separatorsFor(language: string): { group: string; decimal: string } {
  const cached = separatorCache.get(language);
  if (cached !== undefined) return cached;
  const parts = formatParts(language);
  const separators = {
    group: parts.find((p) => p.type === 'group')?.value ?? '',
    decimal: parts.find((p) => p.type === 'decimal')?.value ?? '.',
  };
  separatorCache.set(language, separators);
  return separators;
}

const SPACE = /\p{Zs}/u;

/**
 * The token as a plain decimal string ("1500", "2.50"), or undefined when it is
 * not a well-formed number in the language or its reading is in doubt.
 * - A group mark is the language's group separator or any space (a space is never
 *   a decimal point). It counts only between well-formed groups: one to three
 *   digits without a leading zero, then groups of exactly three. So "1,5" and
 *   "0,250" in English are not numbers.
 * - Any other mark is the decimal point, which may appear once, after every
 *   group mark, so a chained "1.2.3" is not a number.
 * - A decimal point that is not the language's own, followed by exactly three
 *   digits, may be a thousands group to its readers (French readers take
 *   "1.125" as 1125), so that reading is in doubt.
 */
export function toPlainDecimal(token: string, language: string): string | undefined {
  const { group, decimal } = separatorsFor(language);
  const isGroup = (ch: string): boolean => ch === group || SPACE.test(ch);
  const runs = [''];
  const marks: string[] = [];
  for (const ch of token) {
    if (ch >= '0' && ch <= '9') runs[runs.length - 1] += ch;
    else {
      marks.push(ch);
      runs.push('');
    }
  }
  if (runs.some((run) => run === '')) return undefined;
  const point = marks.findIndex((mark) => !isGroup(mark));
  if (point !== -1 && point !== marks.length - 1) return undefined;
  const groups = point === -1 ? marks.length : point;
  const integerRuns = runs.slice(0, groups + 1);
  const wellGrouped = integerRuns.every((run, i) =>
    i === 0 ? run.length <= 3 && !run.startsWith('0') : run.length === 3,
  );
  if (groups > 0 && !wellGrouped) return undefined;
  const fraction = runs[runs.length - 1];
  if (point !== -1 && marks[point] !== decimal && fraction.length === 3) return undefined;
  const integer = integerRuns.join('');
  return point === -1 ? integer : `${integer}.${fraction}`;
}

/** A plain decimal string without leading zeros or trailing fraction zeros, so equal values compare equal ("2.0" and "02" are both "2"). */
export function canonicalDecimal(decimal: string): string {
  const [integer = '', fraction = ''] = decimal.split('.');
  const digits = integer.replace(/^0+(?=\d)/, '');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed === '' ? digits : `${digits}.${trimmed}`;
}

export function parseNumber(token: string, language: string): number {
  const decimal = toPlainDecimal(token, language);
  return decimal === undefined ? Number.NaN : Number(decimal);
}
