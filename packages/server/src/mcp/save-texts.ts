import {
  AGENT_MODULE_ID,
  AGENT_NOTE,
  type LQAIssue,
  type LQAResult,
  type Project,
  type StringEntry,
  type TranslationRecord,
} from '@zercade-dev/narn-shared';
import { LQAGate } from '../modules/M10-lqa-gate.js';
import { glossaryAdherenceCheck } from '../modules/M10/content-checks.js';
import { needsTranslation } from '../modules/trivial-matchers.js';
import { recordAgentWork, type AgentSavedPair } from '../services/agent-runs.js';
import { getStringStore } from '../storage/registry.js';
import { settleWithNewTexts } from '../sync/local/conflicts.js';
import { takeTurns } from '../utils/take-turns.js';
import type { AgentContext } from './agent.js';
import {
  blockingIssues,
  checkMarkup,
  cleanAgentText,
  markupReason,
  maskOptions,
  missingNames,
  wrongScript,
} from './check-text.js';
import { freeAnswer, takeKept } from './free-answers.js';
import { overwriteFor } from './inputs.js';
import { issuesToFix } from './issues.js';
import {
  knownProblems,
  knownText,
  newsAbout,
  problemsIn,
  whyItStays,
  type Knowledge,
} from './knowledge.js';
import { isByPerson, isImported } from './string-columns.js';
import { termLookup, termsIn, type TermLookup } from './terms.js';

export interface AgentText {
  entry: StringEntry;
  language: string;
  text: string;
  /** A doubt or remark for the person who reviews the text. */
  note?: string;
}

export interface TextRef {
  entryId: string;
  /** Empty when all texts of the entry are meant. */
  language: string;
}

export interface SaveOutcome {
  saved: number;
  /** How many of them took the place of a text from a file of a person. */
  replacedImported: number;
  /** Already stored word for word, so nothing was written. */
  unchanged: number;
  /** Not saved, and why. */
  refused: (TextRef & { reason: string })[];
  /** Saved, but a check found something worth another look. */
  problems: (TextRef & { issues: LQAIssue[] })[];
}

export interface TextToStore {
  entry: StringEntry;
  language: string;
  text: string;
  moduleId: string;
  /** There is nothing to check where a text goes away. */
  verdict?: LQAResult;
  /** Whether a person has to look at it. */
  needsReview: boolean;
}

const silent = { info() {}, warn() {} };

const quietGate = (terms: TermLookup) =>
  new LQAGate({
    logger: silent,
    glossaryTermsProvider: async (_id, _project, entry, language) =>
      termsIn(entry.sourceText, await terms.all(entry, language)),
  });

function excludedBecause(entry: StringEntry): string | undefined {
  if (entry.orphanedAt != null) return 'no longer in the project';
  if (entry.ignored) return 'ignored by the person';
  if (entry.needsTranslation === false) return 'marked as not to be translated';
  return undefined;
}

const isSame = (a: TranslationRecord | undefined, b: TranslationRecord | undefined) =>
  a?.text === b?.text && a?.status === b?.status && a?.moduleId === b?.moduleId;

/**
 * Stores texts as the work of an agent, all in one write. Returns the stored
 * ones with their entries as they are now: a text somebody changed since its
 * entry was read is left out.
 */
export async function storeTexts<T extends TextToStore>(
  project: Project,
  agent: AgentContext,
  texts: readonly T[],
  opts?: { recordManualEdits?: boolean },
): Promise<Map<T, StringEntry>> {
  const byEntry = new Map<string, T[]>();
  for (const one of texts) {
    const others = byEntry.get(one.entry.id);
    if (others) others.push(one);
    else byEntry.set(one.entry.id, [one]);
  }
  const stored = new Set<T>();
  const now = new Map<string, StringEntry>();
  const save = async (runId: string) => {
    const saved: AgentSavedPair[] = [];
    const ids = [...byEntry.keys()];
    const decide = (current: StringEntry) => {
      const translations: Record<string, TranslationRecord> = {};
      const lqaResults: Record<string, LQAResult> = {};
      for (const one of byEntry.get(current.id)!) {
        const { entry, language, text, moduleId, verdict, needsReview } = one;
        const before = current.translations[language];
        if (!isSame(before, entry.translations[language])) continue;
        stored.add(one);
        translations[language] = {
          text,
          status: text === '' ? 'pending' : 'translated',
          moduleId,
          timestamp: Date.now(),
          needsReview,
          runId,
        };
        if (verdict) lqaResults[language] = verdict;
        saved.push({
          entryId: entry.id,
          targetLanguage: language,
          sourceChars: entry.sourceText.length,
          translatedChars: text.length,
          previousValue: before ?? null,
          isTyped: moduleId === 'manual',
        });
      }
      return Object.keys(translations).length > 0 ? { translations, lqaResults } : undefined;
    };
    const written = await getStringStore().updateMany(project.id, ids, decide, opts);
    for (const entry of written) now.set(entry.id, entry);
    return saved;
  };
  await recordAgentWork(project.id, agent, save, { areManualEdits: opts?.recordManualEdits });
  return new Map([...stored].map((one) => [one, now.get(one.entry.id)!]));
}

/** The checks a text goes through before it is stored. */
export function textChecks(project: Project) {
  const terms = termLookup(project);
  const gate = quietGate(terms);
  const check = (entry: StringEntry, language: string, text: string, extraIssues?: LQAIssue[]) =>
    gate.check(entry, text, language, { project, projectId: project.id, extraIssues });
  return {
    terms,
    check,
    /** Also finds what goes wrong when a model writes a text. */
    async checkOfAgent(
      { entry, language, text }: Pick<AgentText, 'entry' | 'language' | 'text'>,
      options = maskOptions(entry),
      isForeign = wrongScript(entry.sourceText, text, language, options),
      markup = checkMarkup(entry.sourceText, text, options),
    ): Promise<LQAResult> {
      const known = await terms.all(entry, language);
      return check(entry, language, text, [
        ...markup.issues,
        ...missingNames(entry.sourceText, text, known, language, options),
        ...blockingIssues(markup, isForeign, language),
      ]);
    },
  };
}

/** Leaves a remark for the reviewer with what the checks found. */
export function addNote(verdict: LQAResult, note: string): void {
  verdict.issues.push({
    type: AGENT_NOTE,
    detail: note,
    severity: 'warning',
    checkId: AGENT_NOTE,
  });
}

/**
 * Checks and saves what an agent translated. Broken markup and texts in the
 * wrong language are refused so the agent can correct them. Everything else a
 * check finds is saved with the text and reported.
 */
export async function saveAgentTexts(input: {
  project: Project;
  agent: AgentContext;
  /** What the agent has read and written in the project. */
  known: Knowledge;
  texts: readonly AgentText[];
  /** Save what would be refused for its markup or language. A person sees it as failed. */
  keepFailing?: boolean;
  /** Also replace texts a person typed or approved, if the agent has read them and may do it. */
  overwrite?: boolean;
}): Promise<SaveOutcome> {
  const { project, agent, known, keepFailing = false, overwrite = false } = input;
  const { mayOverwrite, becauseOfKey } = overwriteFor(agent, overwrite);
  const outcome: SaveOutcome = {
    saved: 0,
    replacedImported: 0,
    unchanged: 0,
    refused: [],
    problems: [],
  };
  const { terms, checkOfAgent } = textChecks(project);
  const letOthers = takeTurns();

  const texts: (AgentText & { isForeign: boolean })[] = [];
  for (const one of input.texts) {
    await letOthers();
    const { entry, language } = one;
    const text = cleanAgentText(entry.sourceText, one.text);
    const isForeign = wrongScript(entry.sourceText, text, language, maskOptions(entry));
    texts.push({ ...one, text, isForeign });
  }
  const refusedEntries = new Map<string, string>();
  for (const { entry, language, isForeign } of texts) {
    if (refusedEntries.has(entry.id)) continue;
    // One text in the wrong script means the columns of its row may have shifted,
    // so the others in the row can't be trusted either.
    const shifted = `the text for ${language} looks like another language`;
    const reason = excludedBecause(entry) ?? (isForeign && !keepFailing ? shifted : undefined);
    if (!reason) continue;
    refusedEntries.set(entry.id, reason);
    outcome.refused.push({ entryId: entry.id, language: '', reason });
  }

  /**
   * Why the text that is there stays. One a person typed or approved does unless
   * the agent was told to change it, and no text is replaced by an agent that
   * doesn't know it: it was probably not even meant to write this language.
   */
  const keptBecause = (entry: StringEntry, language: string): string | undefined => {
    const record = entry.translations[language];
    if (!record?.text) return undefined;
    if (isByPerson(record) && !mayOverwrite) {
      const whose = record.status === 'reviewed' ? 'approved' : 'written by a person';
      return whose + becauseOfKey;
    }
    const stored = [entry.id, language, knownText(record)] as const;
    if (!isByPerson(record)) {
      return known.has(...stored) ? undefined : "has a text already that you haven't read";
    }
    const unread = 'read this text again first, it is not as you saw it';
    const what = record.status === 'reviewed' ? 'approved' : 'changed';
    return whyItStays(known, stored, unread, newsAbout(record.text, what));
  };

  const ready: (TextToStore & { problems: LQAIssue[] })[] = [];
  for (const { entry, language, text, note, isForeign } of texts) {
    if (refusedEntries.has(entry.id)) continue;
    await letOthers();
    const before = entry.translations[language];
    const options = maskOptions(entry);
    const markup = checkMarkup(entry.sourceText, text, options);
    const broken = markupReason(markup);
    const reason =
      (text.trim() === '' ? 'empty' : undefined) ??
      (broken && !keepFailing ? broken : undefined) ??
      (text === before?.text ? undefined : keptBecause(entry, language));
    if (reason) {
      outcome.refused.push({ entryId: entry.id, language, reason });
      continue;
    }
    if (text === before?.text) {
      outcome.unchanged += 1;
      const notes = entry.lqaResults[language]?.issues.filter(({ type }) => type === AGENT_NOTE);
      if (note && !notes?.some(({ detail }) => detail === note)) {
        const noteReason = 'the text is there already, so your note was not saved';
        outcome.refused.push({ entryId: entry.id, language, reason: noteReason });
      }
      continue;
    }

    const verdict = await checkOfAgent({ entry, language, text }, options, isForeign, markup);
    // Off in most projects, but the terms a person chose are worth telling the agent.
    const ownTerms = await glossaryAdherenceCheck.run(entry, text, language, {
      project,
      glossaryTerms: termsIn(entry.sourceText, await terms.own(entry, language)),
      options: {},
    });
    const problems = issuesToFix(verdict.issues);
    problems.push(...ownTerms.filter((term) => problems.every((p) => p.detail !== term.detail)));
    if (note) addNote(verdict, note);
    ready.push({
      entry,
      language,
      text,
      moduleId: AGENT_MODULE_ID,
      verdict,
      needsReview: true,
      problems,
    });
  }
  if (ready.length === 0) return outcome;

  const stored = await storeTexts(project, agent, ready);
  const written = [...stored.keys()].map(({ entry, language, text }) => ({
    entryId: entry.id,
    language,
    text,
  }));
  await settleWithNewTexts(project.id, written, ({ entryId, language }, setAside) =>
    known.has(entryId, language, knownText(setAside)),
  );
  for (const one of ready) {
    const { language } = one;
    const ref = { entryId: one.entry.id, language };
    const now = stored.get(one);
    if (!now) {
      outcome.refused.push({ ...ref, reason: 'changed just now' });
      continue;
    }
    outcome.saved += 1;
    if (isImported(one.entry.translations[language])) outcome.replacedImported += 1;
    known.wrote(now.id, language, knownText(now.translations[language]));
    known.wrote(now.id, problemsIn(language), knownProblems(now, language));
    if (one.problems.length > 0) outcome.problems.push({ ...ref, issues: one.problems });
  }
  return outcome;
}

/**
 * Fills the texts that need no translator and were counted when this agent last
 * asked for work, in the languages the person may write. Returns how many.
 */
export async function fillFreeAnswers(
  project: Project,
  agent: AgentContext,
  writable: readonly string[],
): Promise<number> {
  const gaps = takeKept(agent.id, project.id);
  const entries = await getStringStore().findByIdPrefix(project.id, [...gaps.keys()]);
  const { terms, check } = textChecks(project);
  const letOthers = takeTurns();
  const ready: TextToStore[] = [];
  for (const entry of entries) {
    if (excludedBecause(entry)) continue;
    for (const language of gaps.get(entry.id) ?? []) {
      await letOthers();
      if (!writable.includes(language) || !needsTranslation(entry, language, false)) continue;
      const answer = freeAnswer(
        entry,
        language,
        project.sourceLanguage,
        await terms.all(entry, language),
      );
      if (!answer) continue;
      const verdict = await check(entry, language, answer.text);
      ready.push({ entry, language, ...answer, verdict, needsReview: true });
    }
  }
  return ready.length === 0 ? 0 : (await storeTexts(project, agent, ready)).size;
}
