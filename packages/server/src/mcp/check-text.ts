import {
  decodeLeakedHtmlEntities,
  entryCollection,
  LANG_NAMES,
  MASK_TOKEN_SOURCE,
  type GlossaryTerm,
  type LQAIssue,
  type StringEntry,
  type TagNode,
} from '@zercade-dev/narn-shared';
import { parse } from '../modules/M14-tag-parser.js';
import {
  maskText,
  restoreEdgeWhitespace,
  restoreText,
  type MaskOptions,
} from '../modules/M17-translation-masker.js';
import { isStorable } from './rows.js';

/** A backslash that starts none of the escapes the game knows. */
const STRAY_BACKSLASH = String.raw`\\(?![nrt])`;

/** Characters nobody sees, but for tabs and line breaks. */
const INVISIBLE = /[^\P{Cc}\t\n\r]/gu;
/** How an agent is told about one. */
const INVISIBLE_NAME = '(invisible character)';

/**
 * Some agents escape their JSON once too often, so `\\\\n`, `\\"` or `\\u00e9` arrives. Only a source
 * without a backslash of its own shows that it is a slip.
 */
function repairEscapes(source: string, text: string): string {
  if (!text.includes('\\') || new RegExp(STRAY_BACKSLASH).test(source)) return text;
  return text
    .replace(/(?:\\+u[\da-fA-F]{4})+/g, (codes) => {
      const characters = JSON.parse(`"${codes.replace(/\\+u/g, '\\u')}"`) as string;
      return isStorable(characters) && !characters.match(INVISIBLE) ? characters : codes;
    })
    .replace(/\\+(?=\\[nrt])/g, '')
    .replace(/\\+(?=["'/])/g, '');
}

/** Letters and punctuation of scripts that put no space between words. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\u3000-\u303f\uff00-\uffef]/u;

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
      const before = all[i - 1] ?? '';
      const alreadyBroken = i === 0 || before.endsWith('\\n') || line.startsWith('\\n');
      const isUnspaced = [before.slice(-1), line.slice(0, 1)].every((one) => UNSPACED.test(one));
      return alreadyBroken || isUnspaced ? line : ` ${line}`;
    })
    .join('');
}

/** Undoes what goes wrong on the way: HTML entities, escapes, line breaks, lost spaces at the ends. */
export function cleanAgentText(source: string, text: string): string {
  const decoded = repairEscapes(source, decodeLeakedHtmlEntities(text, source));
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

/** The tags of a text whose other half is missing. */
function strayTags(nodes: readonly TagNode[]): string[] {
  return nodes.flatMap(({ type, content, children = [] }) => {
    if (type !== 'error') return strayTags(children);
    return `${content} without ${content.startsWith('</') ? 'its opening' : 'its closing'} tag`;
  });
}

/** Placeholders of client scripts of which masking only knows the inner part, `{name}`. */
const WRAPPED_PLACEHOLDER = /\$\{[^{}]+\}|\{\{[^{}]+\}\}/g;

/** The tags, variables, escapes, backslashes and line breaks of a text, as written there. */
function markupOf(text: string, plan: Plan, opts: MaskOptions): string[] {
  const wrapped = opts.runtimePlaceholders ? (text.match(WRAPPED_PLACEHOLDER) ?? []) : [];
  const inner = wrapped.map((one) => `{${one.replace(/[${}]/g, '')}}`);
  const variables = Array.from(plan.vars.values(), (slot) => slot.original);
  return [
    ...surplus(variables, inner),
    ...wrapped,
    ...tagsOf(plan).values(),
    ...strayTags(parse(text)),
    ...Array.from(plan.escapes.values(), (slot) => slot.original),
    ...Array.from(text.matchAll(new RegExp(STRAY_BACKSLASH, 'g')), () => '\\'),
    // Texts of client scripts have real ones.
    ...Array.from(text.matchAll(/\r\n|\r|\n/g), () => '(line break)'),
    // Left over from an emoji whose code has five digits.
    ...Array.from(text.matchAll(INVISIBLE), () => INVISIBLE_NAME),
  ];
}

interface TagPair {
  tag: string;
  /** The tag and the markup between it and its other half, in no order. */
  contents: string;
  hasText: boolean;
}

function pairsOf(plan: Plan): TagPair[] {
  const tags = tagsOf(plan);
  const asWritten = (token: string): string => {
    const [, slash, kind, digits] = /^\{(\/?)([tve]):(\d+)\}$/.exec(token)!;
    const id = Number(digits);
    if (kind === 't') return `${slash}${tags.get(id)}`;
    return (kind === 'v' ? plan.vars : plan.escapes).get(id)!.original;
  };
  return Array.from(plan.tags, ([id, { enclosed, enclosedHasText }]) => {
    const tag = tags.get(id)!;
    const markup = Object.entries(enclosed).flatMap(([token, count]) =>
      Array<string>(count).fill(asWritten(token)),
    );
    return { tag, contents: JSON.stringify([tag, ...markup.sort()]), hasText: enclosedHasText };
  });
}

/**
 * Tags that enclose something else than in the source. Tags, variables and line
 * breaks that look the same may change places: nobody can tell them apart.
 */
function pairIssues(source: Plan, translation: Plan): LQAIssue[] {
  const wanted = pairsOf(source);
  const found = pairsOf(translation);
  const contentsOf = (pairs: readonly TagPair[]) => pairs.map(({ contents }) => contents);
  const withText = (pairs: readonly TagPair[]) => contentsOf(pairs.filter((one) => one.hasText));

  const shifted = surplus(contentsOf(wanted), contentsOf(found));
  const emptied = surplus(withText(wanted), withText(found)).filter(
    (one) => !shifted.includes(one),
  );
  const issue = (contents: string, problem: string): LQAIssue => {
    const tag = wanted.find((one) => one.contents === contents)!.tag;
    return { type: 'mask-mismatch', detail: `tag pair ${tag} ${problem}`, severity: 'warning' };
  };
  return [
    ...shifted.map((one) => issue(one, 'encloses different placeholders than in the source')),
    ...emptied.map((one) => issue(one, 'lost its text content')),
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
  const { plan: textPlan } = maskText(text, [], opts);
  const wanted = markupOf(source, plan, opts);
  const found = markupOf(text, textPlan, opts);
  // Somebody may write "Sí/No" for "Yes\No". One too many comes from escaping a text twice.
  // And nobody needs an invisible character.
  const isNeeded = (one: string) => one !== '\\' && one !== INVISIBLE_NAME;
  const missing = surplus(wanted, found).filter(isNeeded);
  const extra = surplus(found, wanted);
  const isComplete = missing.length === 0 && extra.length === 0;
  return { missing, extra, issues: isComplete ? pairIssues(plan, textPlan) : [] };
}

const markupReasons = ({ missing, extra }: MarkupCheck): string[] => [
  ...(missing.length > 0 ? [`missing ${missing.join(' ')}`] : []),
  ...(extra.length > 0 ? [`not in the source: ${extra.join(' ')}`] : []),
];

/** What a translation has lost and added, in words. Empty if its markup is complete. */
export const markupReason = (markup: MarkupCheck): string => markupReasons(markup).join('; ');

/**
 * The errors for which a text is refused, as they are stored with one that is kept anyway.
 * The page translates these sentences, and those of the warnings (`lib/lqa-detail.ts`).
 */
export function blockingIssues(
  markup: MarkupCheck,
  isForeign: boolean,
  language: string,
): LQAIssue[] {
  const script = `not written in the script of ${LANG_NAMES[language] ?? language}`;
  const errors = [
    ...markupReasons(markup).map((detail) => ({ type: 'mask-mismatch', detail })),
    ...(isForeign ? [{ type: 'wrong-language', detail: script }] : []),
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
      detail: `the name "${name}" is missing in the translation`,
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
 * Whether a text has only names from the source, in any order and with any punctuation, such as
 * "Anna" for "Credits: Anna". Words in small letters are none, so a sentence isn't one either.
 */
function hasOnlyNames(source: readonly string[], text: readonly string[]): boolean {
  if (source.length > 1 && text.some((word) => /^\p{Ll}/u.test(word))) return false;
  const inSmall = (words: readonly string[]) => words.map((word) => word.toLowerCase());
  const known = inSmall(source);
  const words = inSmall(text);
  // "Wi-Fi" for "WiFi" has other words, but the same letters.
  return words.every((word) => known.includes(word)) || known.join('').includes(words.join(''));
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
  if (text.toLowerCase() === source.toLowerCase()) return false;
  const expected = lettersOf(language);
  if (!expected) return false;
  const wordsOf = (value: string) =>
    maskText(value, [], opts)
      .masked.replace(new RegExp(MASK_TOKEN_SOURCE, 'g'), ' ')
      .match(/\p{L}+/gu) ?? [];
  // A name can be in another script in an English text, too. In a Chinese text with a
  // Latin abbreviation, the Chinese words are no names.
  const inSource = [...wordsOf(source).join('')];
  const isMostlyLatin = inSource.filter((l) => LATIN.test(l)).length * 2 > inSource.length;
  if (isMostlyLatin && hasOnlyNames(wordsOf(source), wordsOf(text))) return false;
  const isName = (word: string) =>
    isMostlyLatin && !LATIN.test(word) && !expected.test(word) && source.includes(word);
  const words = wordsOf(text).filter((word) => !isName(word));
  const letters = [...words.join('')];
  if (letters.length < MIN_LETTERS) return false;
  const own = letters.filter((letter) => expected.test(letter)).length;
  // Latin names and abbreviations stand in texts of every script, so they prove nothing.
  const foreign = letters.filter((l) => !expected.test(l) && !LATIN.test(l)).length;
  if (own + foreign > 0) return own / (own + foreign) < MIN_SHARE;
  // Games write short labels like "STAGE CLEAR" in Latin capitals in many languages. If the
  // source has capitals as well, it can just as well be the text of another column.
  const hasSmall = (value: readonly string[]) => value.some((word) => /\p{Ll}/u.test(word));
  return hasSmall(words) || !hasSmall(wordsOf(source));
}
