export interface NumberToken {
  value: string;
  start: number;
  end: number;
}

export const NUMBER_SLOT = '⟨#⟩';

/*
 * Alternation order matters: skip regions are tried at each position before a
 * digit run, so digits inside them are consumed as part of the skipped region.
 */
const GROUP_SPACES = '  ';
const SCAN = new RegExp(
  String.raw`\{[^{}]*\}|<[^<>]*>|%(?:\d+\$)?[-+#0]*\d*(?:\.\d+)?[a-zA-Z]|\\[a-zA-Z\\"']|(\d+(?:[.,${GROUP_SPACES}]\d+)*)`,
  'g',
);

export function findNumberTokens(text: string): NumberToken[] {
  const tokens: NumberToken[] = [];
  for (const match of text.matchAll(SCAN)) {
    const value = match[1];
    if (value === undefined) continue;
    tokens.push({ value, start: match.index, end: match.index + value.length });
  }
  return tokens;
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

export function parseNumber(token: string, language: string): number {
  // Any separator that is not the language's group separator is a decimal point.
  const group = groupSeparatorFor(language);
  let normalized = '';
  for (const ch of token) {
    if (ch >= '0' && ch <= '9') normalized += ch;
    else if (ch === group || (isSpaceLike(ch) && isSpaceLike(group))) continue;
    else normalized += '.';
  }
  return Number(normalized);
}
