import {
  decodeLeakedHtmlEntities,
  entryCollection,
  MASK_TOKEN_SOURCE,
  type GlossaryTerm,
  type LQAIssue,
  type StringEntry,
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
  return lines
    .filter(Boolean)
    .map((line, i, all) => {
      const alreadyBroken = i === 0 || all[i - 1]!.endsWith('\\n') || line.startsWith('\\n');
      return alreadyBroken ? line : ` ${line}`;
    })
    .join('');
}

/** Undoes what goes wrong on the way: HTML entities, line breaks, lost spaces at the ends. */
export function cleanAgentText(source: string, text: string): string {
  const decoded = decodeLeakedHtmlEntities(text, source);
  return restoreEdgeWhitespace(source, repairLineBreaks(source, decoded));
}

/** What counts as markup in the texts of an entry. */
export const maskOptions = (entry: StringEntry): MaskOptions => ({
  runtimePlaceholders: entryCollection(entry) === 'client',
});

type Plan = ReturnType<typeof maskText>['plan'];

/** The opening tag of every pair, as it is written, by its number. */
const tagsOf = ({ tags }: Plan): Map<number, string> =>
  new Map(
    Array.from(tags, ([id, { tagName, attribute }]) => [
      id,
      attribute ? `<${tagName}=${attribute}>` : `<${tagName}>`,
    ]),
  );

/** The tags, variables and escapes of a text, as written there. */
function markupOf(plan: Plan): string[] {
  return [
    ...Array.from(plan.vars.values(), (slot) => slot.original),
    ...tagsOf(plan).values(),
    ...Array.from(plan.escapes.values(), (slot) => slot.original),
  ];
}

/** What `list` holds more often than `other`. */
function surplus(list: readonly string[], other: readonly string[]): string[] {
  const rest = new Map<string, number>();
  for (const item of other) rest.set(item, (rest.get(item) ?? 0) + 1);
  return list.filter((item) => {
    const left = rest.get(item) ?? 0;
    if (left === 0) return true;
    rest.set(item, left - 1);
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
  const { plan } = maskText(source, [], opts);
  const wanted = markupOf(plan);
  const found = markupOf(maskText(text, [], opts).plan);
  const missing = surplus(wanted, found);
  const extra = surplus(found, wanted);
  const underPlan = maskApprovedForMemory(source, text, [], opts);
  const issues = underPlan
    ? maskDiagnosticsToIssues(verifyMaskedTranslation(underPlan.maskedTranslation, plan))
    : [];
  // The numbers of the tags mean something only inside of NARN.
  const tags = tagsOf(plan);
  for (const issue of issues) {
    issue.detail = issue.detail.replace(
      /\{t:(\d+)\}/g,
      (token, id) => tags.get(Number(id)) ?? token,
    );
  }
  return { missing, extra, issues };
}

/** What a translation has lost and added, in words. Empty if its markup is complete. */
export function markupReason({ missing, extra }: MarkupCheck): string {
  return [
    ...(missing.length > 0 ? [`missing ${missing.join(' ')}`] : []),
    ...(extra.length > 0 ? [`not in the source: ${extra.join(' ')}`] : []),
  ].join('; ');
}

/** The errors for which a text is refused, as they are stored with one that is kept anyway. */
export function blockingIssues(
  markup: MarkupCheck,
  isForeign: boolean,
  language: string,
): LQAIssue[] {
  const broken = markupReason(markup);
  const errors = [
    ...(broken ? [{ type: 'mask-mismatch', detail: broken }] : []),
    ...(isForeign
      ? [{ type: 'wrong-language', detail: `not written in the script of ${language}` }]
      : []),
  ];
  return errors.map((error) => ({ ...error, severity: 'blocking' }));
}

interface FixedName {
  term: GlossaryTerm;
  /** The name as the glossary writes it, and in capitals. */
  spellings: [string, string];
}

/** The fixed names of a list, longest first. A call asks the same list for every text. */
const nameLists = new WeakMap<readonly GlossaryTerm[], FixedName[]>();

/**
 * The fixed names that may occur in a text, longest first. Masking is slow with
 * every name of the official glossaries, and the others make no difference to
 * it. `terms` must not change afterwards.
 */
export function namesIn(text: string, terms: readonly GlossaryTerm[]): FixedName[] {
  let names = nameLists.get(terms);
  if (!names) {
    names = terms
      .filter((term) => term.constant && term.source.trim() !== '')
      .map((term): FixedName => {
        const name = term.source.trim();
        return { term, spellings: [name, name.toUpperCase()] };
      })
      .sort((a, b) => b.spellings[0].length - a.spellings[0].length);
    nameLists.set(terms, names);
  }
  return names.filter(({ spellings }) => spellings.some((one) => text.includes(one)));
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
  const names = namesIn(source, terms).map(({ term }) => term);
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
/** How much of a text has to be in the script of its language. */
const MIN_SHARE = 0.7;
const LATIN = /\p{Script=Latin}/u;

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
  const own = letters.filter((letter) => expected.test(letter)).length;
  // Latin names and abbreviations stand in texts of every script, so they prove nothing.
  const foreign = letters.filter((l) => !expected.test(l) && !LATIN.test(l)).length;
  return own === 0 || own / (own + foreign) < MIN_SHARE;
}
