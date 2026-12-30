import type { TFunction } from 'i18next';
import { LANGUAGE_REGISTRY, type LQAIssue } from '@zercade-dev/narn-shared';
import { languageName } from './language-name.js';

/**
 * One sentence the server writes for an issue: how to recognise it, and the
 * `quality:checkDetails` text that says the same in the language of the UI.
 * The named groups of the pattern are the values of that text.
 */
interface DetailPattern {
  key: string;
  pattern: RegExp;
}

const TIMES = String.raw`(?: \((?<times>\d+) times\))?`;

/**
 * The sentences of the checks (server: `M10/`, `maskDiagnosticsToIssues`, and
 * `mcp/check-text.ts` for the texts of agents), by issue type. The stored
 * sentence stays in English, because an ignored warning and the answer of an AI
 * review are matched by it: only what the screen shows is translated. A new or
 * changed sentence needs its pattern here; without one it is shown in English.
 */
const PATTERNS: Partial<Record<string, readonly DetailPattern[]>> = {
  'tag-mismatch': [
    { key: 'tagMismatch', pattern: /^inline tags differ between source and translation$/ },
  ],
  'too-long': [
    {
      key: 'tooLong',
      pattern:
        /^translation is (?<chars>\d+) characters \/ (?<bytes>\d+) UTF-8 bytes; (?<language>.+) allows at most (?<maxChars>\d+) characters and (?<maxBytes>\d+) bytes$/,
    },
    {
      key: 'achievementName',
      pattern:
        /^achievement name translation is (?<bytes>\d+) UTF-8 bytes; at most (?<maxBytes>\d+) bytes allowed$/,
    },
    {
      key: 'achievementDescription',
      pattern:
        /^achievement description translation is (?<bytes>\d+) UTF-8 bytes; at most (?<maxBytes>\d+) bytes allowed$/,
    },
  ],
  overflow: [
    {
      key: 'overflow',
      pattern: /^translation length ratio (?<ratio>[\d.]+) exceeds (?<limit>[\d.]+)$/,
    },
  ],
  'number-missing': [
    {
      key: 'numberMissing',
      pattern: new RegExp(
        `^number "(?<value>.+)" from the source is missing in the translation${TIMES}$`,
        's',
      ),
    },
  ],
  'number-added': [
    {
      key: 'numberAdded',
      pattern: new RegExp(
        `^number "(?<value>.+)" appears in the translation but not in the source${TIMES}$`,
        's',
      ),
    },
  ],
  'whitespace-leading': [
    { key: 'whitespaceLeading', pattern: /^leading whitespace differs from the source$/ },
  ],
  'whitespace-trailing': [
    { key: 'whitespaceTrailing', pattern: /^trailing whitespace differs from the source$/ },
  ],
  'line-break-mismatch': [
    {
      key: 'lineBreakEscapes',
      pattern:
        /^source has (?<source>\d+) literal \\n escape\(s\), translation has (?<translation>\d+)$/,
    },
    {
      key: 'lineBreaks',
      pattern: /^source has (?<source>\d+) line break\(s\), translation has (?<translation>\d+)$/,
    },
  ],
  'placeholder-missing': [
    {
      key: 'placeholderMissing',
      pattern: /^placeholder "(?<token>.+)" from the source is missing in the translation$/s,
    },
  ],
  'placeholder-extra': [
    {
      key: 'placeholderExtra',
      pattern: /^placeholder "(?<token>.+)" appears in the translation but not in the source$/s,
    },
  ],
  'placeholder-order': [
    {
      key: 'placeholderOrder',
      pattern:
        /^printf placeholders are in a different order: source (?<source>.+), translation (?<translation>.+)$/s,
    },
  ],
  'printf-escape-mismatch': [
    {
      key: 'percentEscapes',
      pattern:
        /^source has (?<source>\d+) literal %% escape\(s\), translation has (?<translation>\d+)$/,
    },
  ],
  'end-punctuation-mismatch': [
    {
      key: 'endPunctuationMissing',
      pattern:
        /^terminal punctuation differs: source ends with "(?<source>.+)", translation ends with no mark$/,
    },
    {
      key: 'endPunctuationAdded',
      pattern:
        /^terminal punctuation differs: source ends with no mark, translation ends with "(?<translation>.+)"$/,
    },
    {
      key: 'endPunctuation',
      pattern:
        /^terminal punctuation differs: source ends with "(?<source>.+)", translation ends with "(?<translation>.+)"$/,
    },
  ],
  'double-spacing': [
    {
      key: 'doubleSpacing',
      pattern: /^translation contains repeated spaces not present in the source$/,
    },
  ],
  'double-words': [
    { key: 'doubleWords', pattern: /^word "(?<word>.+)" is repeated in the translation$/s },
  ],
  untranslated: [{ key: 'untranslated', pattern: /^translation is identical to the source text$/ }],
  'glossary-term-missing': [
    {
      key: 'glossaryTermMissing',
      pattern:
        /^glossary term "(?<term>.+)" should appear as "(?<expected>.+)" in the translation$/s,
    },
  ],
  'forbidden-term': [
    { key: 'forbiddenTerm', pattern: /^forbidden term "(?<term>.+)" found in translation$/s },
  ],
  'regex-config-error': [
    {
      key: 'regexConfigError',
      pattern: /^regex assertion \/(?<pattern>.+)\/ is invalid, too long, or timed out$/s,
    },
  ],
  // An assertion with a message of its own shows that message, as its author wrote it.
  'regex-assertion-failed': [
    { key: 'regexMustMatch', pattern: /^translation does not match \/(?<pattern>.+)\/$/s },
    { key: 'regexMustNotMatch', pattern: /^translation must not match \/(?<pattern>.+)\/$/s },
  ],
  'html-entity': [
    {
      key: 'htmlEntity',
      pattern: /^translation contains HTML entity (?<entity>\S+) not present in the source$/,
    },
  ],
  'mask-mismatch': [
    { key: 'maskMissing', pattern: /^missing (?<token>.+)$/s },
    { key: 'maskUnknown', pattern: /^unknown (?<token>\{.+\})$/s },
    { key: 'maskDuplicate', pattern: /^duplicate (?<token>\{.+\})$/s },
    {
      key: 'maskPairMoved',
      pattern: /^tag pair (?<token>.+) encloses different placeholders than in the source$/s,
    },
    { key: 'maskPairEmptied', pattern: /^tag pair (?<token>.+) lost its text content$/s },
    { key: 'maskExtra', pattern: /^not in the source: (?<token>.+)$/s },
    { key: 'nameMissing', pattern: /^the name "(?<name>.+)" is missing in the translation$/s },
  ],
  'wrong-language': [
    { key: 'wrongScript', pattern: /^not written in the script of (?<language>.+)$/ },
  ],
};

const CODE_BY_NAME = new Map(LANGUAGE_REGISTRY.map((l) => [l.name, l.code]));

/**
 * The reason of an issue in the language of the UI. What no check wrote stays
 * as it is stored: the findings of an AI review, the message of a regex
 * assertion, and a sentence of an older version.
 */
export function issueDetail(issue: Pick<LQAIssue, 'type' | 'detail'>, t: TFunction): string {
  for (const { key, pattern } of PATTERNS[issue.type] ?? []) {
    const match = pattern.exec(issue.detail);
    if (!match) continue;
    const { times, language, ...values } = match.groups ?? {};
    const text = t(`quality:checkDetails.${key}`, {
      ...values,
      ...(language && { language: languageName(CODE_BY_NAME.get(language) ?? language) }),
      defaultValue: issue.detail,
    });
    return times ? text + t('quality:checkDetails.times', { times }) : text;
  }
  return issue.detail;
}
