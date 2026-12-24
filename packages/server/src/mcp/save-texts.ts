import {
  AGENT_MODULE_ID,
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
import { AGENT_NOTE, issuesToFix } from './issues.js';
import { rememberShown, wasShown } from './shown-texts.js';
import { termLookup, type TermLookup } from './terms.js';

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
  /** Already stored word for word, so nothing was written. */
  unchanged: number;
  /** Not saved, and why. */
  refused: (TextRef & { reason: string })[];
  /** Saved, but a check found something worth another look. */
  problems: (TextRef & { issues: LQAIssue[] })[];
}

interface TextToStore {
  entry: StringEntry;
  language: string;
  text: string;
  moduleId: string;
  verdict: LQAResult;
}

const silent = { info() {}, warn() {} };

const quietGate = (terms: TermLookup) =>
  new LQAGate({
    logger: silent,
    glossaryTermsProvider: (_id, _project, entry, language) => terms.all(entry, language),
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
 * ones: a text somebody changed since its entry was read is left out.
 */
async function storeTexts<T extends TextToStore>(
  project: Project,
  agent: AgentContext,
  texts: readonly T[],
): Promise<Set<T>> {
  const byEntry = new Map<string, T[]>();
  for (const one of texts) {
    const others = byEntry.get(one.entry.id);
    if (others) others.push(one);
    else byEntry.set(one.entry.id, [one]);
  }
  const stored = new Set<T>();
  await recordAgentWork(project.id, agent, async (runId) => {
    const saved: AgentSavedPair[] = [];
    await getStringStore().updateMany(project.id, [...byEntry.keys()], (current) => {
      const translations: Record<string, TranslationRecord> = {};
      const lqaResults: Record<string, LQAResult> = {};
      for (const one of byEntry.get(current.id)!) {
        const { entry, language, text, moduleId, verdict } = one;
        const before = current.translations[language];
        if (!isSame(before, entry.translations[language])) continue;
        stored.add(one);
        translations[language] = {
          text,
          status: 'translated',
          moduleId,
          timestamp: Date.now(),
          needsReview: true,
          runId,
        };
        lqaResults[language] = verdict;
        saved.push({
          entryId: entry.id,
          targetLanguage: language,
          sourceChars: entry.sourceText.length,
          translatedChars: text.length,
          previousValue: before ?? null,
        });
      }
      return Object.keys(translations).length > 0 ? { translations, lqaResults } : undefined;
    });
    return saved;
  });
  return stored;
}

/**
 * Checks and saves what an agent translated. Broken markup and texts in the
 * wrong language are refused so the agent can correct them. Everything else a
 * check finds is saved with the text and reported.
 */
export async function saveAgentTexts(input: {
  project: Project;
  agent: AgentContext;
  texts: readonly AgentText[];
  /** Save what would be refused for its markup or language. A person sees it as failed. */
  keepFailing?: boolean;
  /** Also replace texts a person typed or approved, if the agent has read them and may do it. */
  overwrite?: boolean;
}): Promise<SaveOutcome> {
  const { project, agent, keepFailing = false, overwrite = false } = input;
  const { mayOverwrite, becauseOfKey } = overwriteFor(agent, overwrite);
  const outcome: SaveOutcome = { saved: 0, unchanged: 0, refused: [], problems: [] };
  const terms = termLookup(project);
  const gate = quietGate(terms);

  const texts = input.texts.map((one) => {
    const { entry, language } = one;
    const text = cleanAgentText(entry.sourceText, one.text);
    const isForeign = wrongScript(entry.sourceText, text, language, maskOptions(entry));
    return { ...one, text, isForeign };
  });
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

  const placeOf = (entry: StringEntry, language: string) => ({
    keyId: agent.keyId,
    projectId: project.id,
    entryId: entry.id,
    language,
  });
  /**
   * Why the text that is there stays. One a person typed or approved does unless
   * the agent was told to change it, and no text is replaced by an agent that
   * doesn't know it: it was probably not even meant to write this language.
   */
  const keptBecause = (entry: StringEntry, language: string): string | undefined => {
    const record = entry.translations[language];
    if (!record?.text) return undefined;
    const isApproved = record.status === 'reviewed';
    const isByPerson = isApproved || record.moduleId === 'manual';
    if (isByPerson && !mayOverwrite) {
      return (isApproved ? 'approved' : 'written by a person') + becauseOfKey;
    }
    if (wasShown(placeOf(entry, language), record)) return undefined;
    return isByPerson
      ? 'read this text again first, it is not as you saw it'
      : "has a text already that you haven't read";
  };

  const ready: (TextToStore & { problems: LQAIssue[] })[] = [];
  for (const { entry, language, text, note, isForeign } of texts) {
    if (refusedEntries.has(entry.id)) continue;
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
      continue;
    }

    const known = await terms.all(entry, language);
    const verdict = await gate.check(entry, text, language, {
      project,
      projectId: project.id,
      extraIssues: [
        ...markup.issues,
        ...missingNames(entry.sourceText, text, known, language, options),
        ...blockingIssues(markup, isForeign, language),
      ],
    });
    // Off in most projects, but the terms a person chose are worth telling the agent.
    const ownTerms = await glossaryAdherenceCheck.run(entry, text, language, {
      project,
      glossaryTerms: await terms.own(entry, language),
      options: {},
    });
    const problems = issuesToFix(verdict.issues);
    problems.push(...ownTerms.filter((term) => problems.every((p) => p.detail !== term.detail)));
    if (note) {
      verdict.issues.push({
        type: AGENT_NOTE,
        detail: note,
        severity: 'warning',
        checkId: AGENT_NOTE,
      });
    }
    ready.push({ entry, language, text, moduleId: AGENT_MODULE_ID, verdict, problems });
  }
  if (ready.length === 0) return outcome;

  const stored = await storeTexts(project, agent, ready);
  for (const one of ready) {
    const ref = { entryId: one.entry.id, language: one.language };
    if (!stored.has(one)) {
      outcome.refused.push({ ...ref, reason: 'changed just now' });
      continue;
    }
    outcome.saved += 1;
    rememberShown(placeOf(one.entry, one.language), { status: 'translated', text: one.text });
    if (one.problems.length > 0) outcome.problems.push({ ...ref, issues: one.problems });
  }
  return outcome;
}

/**
 * Fills the texts that need no translator and were counted when this key last
 * asked for work, in the languages the person may write. Returns how many.
 */
export async function fillFreeAnswers(
  project: Project,
  agent: AgentContext,
  writable: readonly string[],
): Promise<number> {
  const gaps = takeKept(agent.keyId, project.id);
  const entries = await getStringStore().findByIdPrefix(project.id, [...gaps.keys()]);
  const terms = termLookup(project);
  const gate = quietGate(terms);
  const ready: TextToStore[] = [];
  for (const entry of entries) {
    if (excludedBecause(entry)) continue;
    for (const language of gaps.get(entry.id) ?? []) {
      if (!writable.includes(language) || !needsTranslation(entry, language, false)) continue;
      const answer = freeAnswer(
        entry,
        language,
        project.sourceLanguage,
        await terms.all(entry, language),
      );
      if (!answer) continue;
      const verdict = await gate.check(entry, answer.text, language, {
        project,
        projectId: project.id,
      });
      ready.push({ entry, language, ...answer, verdict });
    }
  }
  return ready.length === 0 ? 0 : (await storeTexts(project, agent, ready)).size;
}
