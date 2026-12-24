/**
 * Parity checks ported from translate-toolkit's pofilter catalogue —
 * native LQACheck implementations, no external dependency. All compare a
 * surface property of the source text against the translation.
 */
import {
  entryCollection,
  extractRuntimePlaceholders,
  isPrintfPlaceholder,
  type LQAIssue,
} from '@zercade-dev/narn-shared';
import { runTrivialMatchers } from '../trivial-matchers.js';
import { MASK_PLACEHOLDER_RE, type LQACheck } from './types.js';

// A number: digits joined by , . ' groups or decimals, or by whitespace before exactly three digits.
const NUMBER_RE = /\d+(?:[.,'\u2019]\d+|\s\d{3}(?!\d))*/g;
const TIME_RE = /(?<![\d.,:])(\d{1,2}):(\d{2})(?!\d)/g;

/** One canonical value for a number, whatever grouping and decimal separators it uses. */
function canonicalNumber(raw: string): string {
  const s = raw.replace(/[\s'\u2019]/g, '');
  const seps = s.match(/[.,]/g) ?? [];
  if (seps.length === 0) return s;
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const kinds = new Set(seps);
  const [intPart, fraction] = [s.slice(0, last), s.slice(last + 1)];
  const lastIsGrouping =
    kinds.size === 1 && (seps.length > 1 || (fraction.length === 3 && /[1-9]/.test(intPart)));
  if (lastIsGrouping) return s.replace(/[.,]/g, '');
  return `${intPart.replace(/[.,]/g, '')}.${fraction}`;
}

/** Numerals in the text, canonicalized. Mask placeholders are ignored (their integrity has its own check). */
function extractNumbers(text: string): string[] {
  const matches = text.replace(MASK_PLACEHOLDER_RE, ' ').match(NUMBER_RE) ?? [];
  return matches.map(canonicalNumber);
}

/** Pull each source time out of the source, and its HH.MM / HH h MM / HHhMM form out of the translation. */
function splitTimes(source: string, translated: string) {
  const times: string[] = [];
  const sourceRest = source.replace(TIME_RE, (_m, h: string, min: string) => {
    times.push(`${Number(h)}:${min}`);
    return ' ';
  });
  const found: string[] = [];
  let translatedRest = translated;
  for (const t of times) {
    const [h, min] = t.split(':');
    const re = new RegExp(`(?<![\\d.,:])0?${h}(?:\\s?[:.]\\s?|\\s?h\\s?)${min}(?!\\d)`);
    if (!re.test(translatedRest)) continue;
    translatedRest = translatedRest.replace(re, ' ');
    found.push(t);
  }
  return { sourceRest, translatedRest, times, found };
}

function countByValue(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return counts;
}

/**
 * Closes the sentence of a number issue. Only the sentence tells two issues of
 * the same number apart, so an ignored one would otherwise hide the next.
 */
const howOften = (count: number): string => (count > 1 ? ` (${count} times)` : '');

// A pattern such as /\s*$/ would try again at every space of a long row of them.
const leadingWhitespace = (s: string): string => s.slice(0, s.length - s.trimStart().length);
const trailingWhitespace = (s: string): string => s.slice(s.trimEnd().length);

const LITERAL_NEWLINE_RE = /\\n/g;
const REAL_NEWLINE_RE = /\r\n|\r|\n/g;
const countMatches = (text: string, re: RegExp): number => text.match(re)?.length ?? 0;

/** Numbers present in the source must survive into the translation, and vice versa. */
export const numberParityCheck: LQACheck = {
  id: 'number-parity',
  defaultSeverity: 'warning',
  defaultEnabled: true,
  run(entry, translatedText) {
    const issues: LQAIssue[] = [];
    const { sourceRest, translatedRest, times, found } = splitTimes(
      entry.sourceText,
      translatedText,
    );
    const source = countByValue([...extractNumbers(sourceRest), ...times]);
    const translated = countByValue([...extractNumbers(translatedRest), ...found]);
    for (const [value, count] of source) {
      const missing = count - (translated.get(value) ?? 0);
      if (missing > 0) {
        issues.push({
          type: 'number-missing',
          detail: `number "${value}" from the source is missing in the translation${howOften(missing)}`,
        });
      }
    }
    for (const [value, count] of translated) {
      const added = count - (source.get(value) ?? 0);
      if (added > 0) {
        issues.push({
          type: 'number-added',
          detail: `number "${value}" appears in the translation but not in the source${howOften(added)}`,
        });
      }
    }
    return issues;
  },
};

/** Leading/trailing whitespace must match the source exactly. */
export const whitespaceParityCheck: LQACheck = {
  id: 'whitespace-parity',
  defaultSeverity: 'warning',
  defaultEnabled: true,
  run(entry, translatedText) {
    const issues: LQAIssue[] = [];
    if (leadingWhitespace(entry.sourceText) !== leadingWhitespace(translatedText)) {
      issues.push({
        type: 'whitespace-leading',
        detail: 'leading whitespace differs from the source',
      });
    }
    if (trailingWhitespace(entry.sourceText) !== trailingWhitespace(translatedText)) {
      issues.push({
        type: 'whitespace-trailing',
        detail: 'trailing whitespace differs from the source',
      });
    }
    return issues;
  },
};

/**
 * Line breaks must carry over exactly. Game strings use literal `\n` escape
 * sequences (see M14); a translation that drops one, adds one, or turns a
 * literal `\n` into a real newline renders wrong in-game. Literal escapes and
 * real newline characters are counted separately so a conversion between the
 * two is flagged even when the total stays the same.
 */
export const lineBreakParityCheck: LQACheck = {
  id: 'line-break-parity',
  defaultSeverity: 'blocking',
  defaultEnabled: true,
  run(entry, translatedText) {
    const issues: LQAIssue[] = [];

    const sourceLiteral = countMatches(entry.sourceText, LITERAL_NEWLINE_RE);
    const translatedLiteral = countMatches(translatedText, LITERAL_NEWLINE_RE);
    if (sourceLiteral !== translatedLiteral) {
      issues.push({
        type: 'line-break-mismatch',
        detail: `source has ${sourceLiteral} literal \\n escape(s), translation has ${translatedLiteral}`,
      });
    }

    const sourceReal = countMatches(entry.sourceText, REAL_NEWLINE_RE);
    const translatedReal = countMatches(translatedText, REAL_NEWLINE_RE);
    if (sourceReal !== translatedReal) {
      issues.push({
        type: 'line-break-mismatch',
        detail: `source has ${sourceReal} line break(s), translation has ${translatedReal}`,
      });
    }

    return issues;
  },
};

const ESCAPED_PERCENT_RE = /%%/g;

/**
 * Client script strings carry runtime placeholders (`{player}`, `%s`, `%d`)
 * that the game fills in. Every placeholder in the source must appear in the
 * translation the same number of times. Named tokens may be reordered freely;
 * a reordered printf sequence is only a warning, since some languages need a
 * different word order but positional tokens then bind to different values.
 * Applies to client-collection entries only.
 */
export const runtimePlaceholderParityCheck: LQACheck = {
  id: 'runtime-placeholder-parity',
  defaultSeverity: 'blocking',
  defaultEnabled: true,
  run(entry, translatedText) {
    if (entryCollection(entry) !== 'client') return [];
    const issues: LQAIssue[] = [];
    const sourceTokens = extractRuntimePlaceholders(entry.sourceText);
    const translatedTokens = extractRuntimePlaceholders(translatedText);
    const source = countByValue(sourceTokens);
    const translated = countByValue(translatedTokens);
    for (const [token, count] of source) {
      if ((translated.get(token) ?? 0) < count) {
        issues.push({
          type: 'placeholder-missing',
          detail: `placeholder "${token}" from the source is missing in the translation`,
        });
      }
    }
    for (const [token, count] of translated) {
      if ((source.get(token) ?? 0) < count) {
        issues.push({
          type: 'placeholder-extra',
          detail: `placeholder "${token}" appears in the translation but not in the source`,
        });
      }
    }
    if (issues.length === 0) {
      const sourcePrintf = sourceTokens.filter(isPrintfPlaceholder);
      const translatedPrintf = translatedTokens.filter(isPrintfPlaceholder);
      if (sourcePrintf.some((token, i) => token !== translatedPrintf[i])) {
        issues.push({
          type: 'placeholder-order',
          severity: 'warning',
          detail: `printf placeholders are in a different order: source ${sourcePrintf.join(' ')}, translation ${translatedPrintf.join(' ')}`,
        });
      }
    }
    const sourceEscapes = countMatches(entry.sourceText, ESCAPED_PERCENT_RE);
    const translatedEscapes = countMatches(translatedText, ESCAPED_PERCENT_RE);
    if (sourceEscapes !== translatedEscapes) {
      issues.push({
        type: 'printf-escape-mismatch',
        severity: 'warning',
        detail: `source has ${sourceEscapes} literal %% escape(s), translation has ${translatedEscapes}`,
      });
    }
    return issues;
  },
};

const CJK_EQUIVALENTS: Record<string, string[]> = {
  '.': ['。', '.'],
  '?': ['？', '?'],
  '!': ['！', '!'],
  ':': ['：', ':'],
};

const PUNCTUATION_EQUIVALENTS: Record<string, Record<string, string[]>> = {
  ja: CJK_EQUIVALENTS,
  ko: CJK_EQUIVALENTS,
  'zh-hans': CJK_EQUIVALENTS,
  'zh-hant': CJK_EQUIVALENTS,
};

const TERMINAL_MARKS = ['.', '…', '?', '!', ':', ';', '。', '？', '！', '：'];

/**
 * The text's terminal punctuation mark, or null. Trailing whitespace is
 * trimmed first (\s covers NBSP and narrow NBSP, so the French narrow space
 * before !?;: never affects the comparison; Spanish ¿¡ are sentence-initial
 * and never terminal). "..." normalizes to the ellipsis character.
 */
function terminalMark(text: string): string | null {
  const trimmed = text.trimEnd();
  if (!trimmed) return null;
  const last = trimmed.slice(-1);
  if (trimmed.endsWith('...')) return '…';
  return TERMINAL_MARKS.includes(last) ? last : null;
}

/** Terminal punctuation must carry over, with per-language equivalents (CJK fullwidth forms). */
export const endPunctuationCheck: LQACheck = {
  id: 'end-punctuation',
  defaultSeverity: 'warning',
  defaultEnabled: false,
  run(entry, translatedText, targetLanguage) {
    const sourceMark = terminalMark(entry.sourceText);
    const translatedMark = terminalMark(translatedText);
    if (sourceMark === translatedMark) return [];
    const equivalents = PUNCTUATION_EQUIVALENTS[targetLanguage.toLowerCase()] ?? {};
    if (sourceMark !== null && translatedMark !== null) {
      const accepted = equivalents[sourceMark] ?? [sourceMark];
      if (accepted.includes(translatedMark)) return [];
    }
    return [
      {
        type: 'end-punctuation-mismatch',
        detail: `terminal punctuation differs: source ends with ${
          sourceMark ? `"${sourceMark}"` : 'no mark'
        }, translation ends with ${translatedMark ? `"${translatedMark}"` : 'no mark'}`,
      },
    ];
  },
};

/** Repeated spaces in the translation that the source does not have. */
export const doubleSpacingCheck: LQACheck = {
  id: 'double-spacing',
  defaultSeverity: 'warning',
  defaultEnabled: false,
  run(entry, translatedText) {
    const doubled = / {2,}/;
    if (doubled.test(translatedText) && !doubled.test(entry.sourceText)) {
      return [
        {
          type: 'double-spacing',
          detail: 'translation contains repeated spaces not present in the source',
        },
      ];
    }
    return [];
  },
};

/** Accidentally repeated word ("the the"). */
export const doubleWordsCheck: LQACheck = {
  id: 'double-words',
  defaultSeverity: 'warning',
  defaultEnabled: false,
  run(_entry, translatedText) {
    const repeated = /(?<![\p{L}\p{N}])(\p{L}{2,})\s+\1(?![\p{L}\p{N}])/iu.exec(translatedText);
    if (repeated) {
      return [
        {
          type: 'double-words',
          detail: `word "${repeated[1]}" is repeated in the translation`,
        },
      ];
    }
    return [];
  },
};

/**
 * Translation identical to the source — likely returned untranslated.
 * Skips entries the trivial matchers would short-circuit anyway (numbers,
 * URLs, empty strings, …).
 */
export const untranslatedCheck: LQACheck = {
  id: 'untranslated',
  defaultSeverity: 'warning',
  defaultEnabled: false,
  run(entry, translatedText, targetLanguage, ctx) {
    const source = entry.sourceText.trim();
    if (!source || source.toLowerCase() !== translatedText.trim().toLowerCase()) return [];
    const sourceLanguage = ctx.project?.sourceLanguage ?? 'en';
    if (sourceLanguage === targetLanguage) return [];
    if (runTrivialMatchers(entry.sourceText, sourceLanguage, targetLanguage) !== null) return [];
    return [
      {
        type: 'untranslated',
        detail: 'translation is identical to the source text',
      },
    ];
  },
};

export const PARITY_CHECKS: readonly LQACheck[] = [
  numberParityCheck,
  whitespaceParityCheck,
  lineBreakParityCheck,
  runtimePlaceholderParityCheck,
  endPunctuationCheck,
  doubleSpacingCheck,
  doubleWordsCheck,
  untranslatedCheck,
];
