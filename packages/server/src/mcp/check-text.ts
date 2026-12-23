import {
  decodeLeakedHtmlEntities,
  MASK_TOKEN_SOURCE,
  type GlossaryTerm,
  type LQAIssue,
} from '@zercade-dev/narn-shared';
import {
  maskApprovedForMemory,
  maskDiagnosticsToIssues,
  maskText,
  restoreEdgeWhitespace,
  restoreText,
  verifyMaskedTranslation,
  type MaskOptions,
} from '../modules/M17-translation-masker.js';

/**
 * An agent writes JSON, where "\n" is a real line break. The texts spell a line
 * break with those two characters, so a real one is either a slip or layout.
 */
function repairLineBreaks(source: string, text: string): string {
  if (/[\r\n]/.test(source) || !/[\r\n]/.test(text)) return text;
  const spelledOut = (value: string) => value.split('\\n').length;
  if (spelledOut(text) < spelledOut(source)) return text.replace(/\r\n|\r|\n/g, '\\n');
  const lines = text.split(/[\r\n]+/).map((line) => line.trim());
  return lines.filter(Boolean).reduce((joined, line) => {
    const glue = joined.endsWith('\\n') || line.startsWith('\\n') ? '' : ' ';
    return joined + glue + line;
  }, '');
}

/** Undoes what goes wrong on the way: HTML entities, line breaks, lost spaces at the ends. */
export function cleanAgentText(source: string, text: string): string {
  const decoded = decodeLeakedHtmlEntities(text, source);
  return restoreEdgeWhitespace(source, repairLineBreaks(source, decoded));
}

/** The tags, variables and escapes of a text, as written there. */
function markupOf(text: string, opts: MaskOptions): string[] {
  const { vars, tags, escapes } = maskText(text, [], opts).plan;
  return [
    ...Array.from(vars.values(), (slot) => slot.original),
    ...Array.from(tags.values(), ({ tagName, attribute }) =>
      attribute ? `<${tagName}=${attribute}>` : `<${tagName}>`,
    ),
    ...Array.from(escapes.values(), (slot) => slot.original),
  ];
}

/** What `list` holds more often than `other`. */
function surplus(list: readonly string[], other: readonly string[]): string[] {
  const rest = [...other];
  return list.filter((item) => {
    const i = rest.indexOf(item);
    if (i === -1) return true;
    rest.splice(i, 1);
    return false;
  });
}

export interface MarkupCheck {
  missing: string[];
  extra: string[];
  /** The markup is complete but sits in an odd place. Worth a look, not proof of an error. */
  issues: LQAIssue[];
}

/** Compares the tags, variables and escapes of a translation with its source. */
export function checkMarkup(source: string, text: string, opts: MaskOptions): MarkupCheck {
  const wanted = markupOf(source, opts);
  const found = markupOf(text, opts);
  const missing = surplus(wanted, found);
  const extra = surplus(found, wanted);
  const underPlan = maskApprovedForMemory(source, text, [], opts);
  const issues = underPlan
    ? maskDiagnosticsToIssues(
        verifyMaskedTranslation(underPlan.maskedTranslation, maskText(source, [], opts).plan),
      )
    : [];
  return { missing, extra, issues };
}

/**
 * Names that must stay as the glossary spells them but don't appear in the
 * translation. Only a warning, because some languages inflect names.
 */
export function missingNames(
  source: string,
  text: string,
  terms: readonly GlossaryTerm[],
  language: string,
  opts: MaskOptions,
): LQAIssue[] {
  const names = terms.filter((term) => term.constant);
  if (names.length === 0) return [];
  const { plan } = maskText(source, names, opts);
  const byId = new Map(names.map((term) => [term.id, term]));
  const expected = new Set(
    Array.from(plan.glossary.keys(), (id) => restoreText(`{g:${id}}`, plan, byId, language)),
  );
  return [...expected]
    .filter((name) => !text.includes(name))
    .map((name) => ({
      type: 'mask-mismatch',
      detail: `the name "${name}" is missing`,
      severity: 'warning',
    }));
}

/** Fewer letters than this say nothing about the language. */
const MIN_LETTERS = 4;

/** Languages written with more than one script, or with one Unicode names differently. */
const WRITTEN_WITH: Record<string, readonly string[]> = {
  Hans: ['Hani'],
  Hant: ['Hani'],
  Jpan: ['Hani', 'Hira', 'Kana'],
  Kore: ['Hang', 'Hani'],
};

const letterPatterns = new Map<string, RegExp | undefined>();

function lettersOf(language: string): RegExp | undefined {
  if (!letterPatterns.has(language)) {
    let pattern: RegExp | undefined;
    try {
      const script = new Intl.Locale(language).maximize().script ?? '';
      const scripts = WRITTEN_WITH[script] ?? [script];
      const classes = scripts.map((one) => `\\p{Script_Extensions=${one}}`).join('');
      pattern = new RegExp(`[${classes}]`, 'u');
    } catch {
      // A code nobody knows, so there is nothing to compare with.
    }
    letterPatterns.set(language, pattern);
  }
  return letterPatterns.get(language);
}

/**
 * True when a text isn't written in the script of its language, which is how
 * swapped or shifted columns show. A text left as in the source is fine.
 */
export function wrongScript(
  source: string,
  text: string,
  language: string,
  opts: MaskOptions,
): boolean {
  if (text === source) return false;
  const expected = lettersOf(language);
  if (!expected) return false;
  const { masked } = maskText(text, [], opts);
  const letters = masked.replace(new RegExp(MASK_TOKEN_SOURCE, 'g'), ' ').match(/\p{L}/gu) ?? [];
  if (letters.length < MIN_LETTERS) return false;
  const matching = letters.filter((letter) => expected.test(letter)).length / letters.length;
  // Other scripts mix in Latin names and abbreviations all the time, not the other way round.
  return matching < (expected.test('a') ? 0.7 : 0.5);
}
