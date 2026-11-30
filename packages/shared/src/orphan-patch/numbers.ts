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
 * apostrophe, or a typed space of any width. Joining digit runs across all of
 * them keeps each such number one whole token, so part of a number (the 11 of
 * 11.5 written with an Arabic decimal mark, the 5 of "5 000") never reads as a
 * number of its own.
 */
const LOCALIZED_SEPARATORS = String.raw`.,'\u2019\u060C\u066B\u066C\p{Zs}`;
const LOCALIZED_SCAN = new RegExp(
  String.raw`${SKIP_REGIONS}|(\p{Nd}+(?:[${LOCALIZED_SEPARATORS}]\p{Nd}+)*)`,
  'gu',
);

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
 * joined across any locale's decimal or group mark or a space. Skips the same
 * regions as `findNumberTokens`.
 */
export function findLocalizedNumberTokens(text: string): NumberToken[] {
  return scanTokens(text, LOCALIZED_SCAN);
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

const groupCache = new Map<string, string>();

function formatParts(language: string): Intl.NumberFormatPart[] {
  try {
    return new Intl.NumberFormat(language).formatToParts(1234567.5);
  } catch (err) {
    if (err instanceof RangeError) return new Intl.NumberFormat('en').formatToParts(1234567.5);
    throw err;
  }
}

function groupSeparatorFor(language: string): string {
  const cached = groupCache.get(language);
  if (cached !== undefined) return cached;
  const group = formatParts(language).find((p) => p.type === 'group')?.value ?? '';
  groupCache.set(language, group);
  return group;
}

const isSpaceLike = (ch: string): boolean => ch === ' ' || ch === ' ' || ch === ' ';

/**
 * The token as a plain decimal string ("1500", "2.50"): the language's group
 * separator is dropped and any other separator is a decimal point, so a chained
 * token such as "1.2.3" keeps two points and has no value.
 */
export function toPlainDecimal(token: string, language: string): string {
  const group = groupSeparatorFor(language);
  let normalized = '';
  for (const ch of token) {
    if (ch >= '0' && ch <= '9') normalized += ch;
    else if (ch === group || (isSpaceLike(ch) && isSpaceLike(group))) continue;
    else normalized += '.';
  }
  return normalized;
}

export function parseNumber(token: string, language: string): number {
  return Number(toPlainDecimal(token, language));
}
