import {
  AGENT_MODULE_ID,
  AGENT_REPORT,
  isBlockingIssue,
  type LQAIssue,
  type LQAResult,
  type StringEntry,
  type TranslationRecord,
} from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { translationEngine } from '../../modules/M9-translation-engine.js';
import { recordAgentApprovals } from '../../services/agent-runs.js';
import { getStringStore } from '../../storage/registry.js';
import type { ApprovedPair } from '../../storage/types.js';
import { EntryNotFoundError } from '../../types/errors.js';
import { readNamedRows, refusedPart, type Refusal } from '../inputs.js';
import { issuesToFix } from '../issues.js';
import { knownProblems, knownText, newsAbout, problemsIn, type Knowledge } from '../knowledge.js';
import { pickLanguages, writableLanguages } from '../languages.js';
import { readCell, rowsInput } from '../rows.js';
import { findStrings, readReference, refersTo } from '../string-ids.js';
import { defineProjectTool, type ProjectScope } from '../tool.js';
import { ToolError } from '../tool-error.js';
import { FROM_GLOSSARY } from '../work-filters.js';

const MAX_REASON = 300;

const GONE = 'no longer in the project';
const CHANGED = 'changed just now';

/** What an agent wants done with the text of one string. */
interface Wish {
  action: 'approve' | 'report' | 'dismiss';
  reference: string;
  entry: StringEntry;
  record: TranslationRecord;
  /** What is wrong with the text. Only for a report. */
  reason: string;
}

/** What the wishes of a call are carried out with. */
interface Task {
  scope: ProjectScope;
  language: string;
  refused: Refusal[];
}

const idsInput = (description: string) =>
  z
    .array(z.union([z.string(), z.number()]))
    .max(300)
    .default([])
    .describe(description);

function writableLanguage(wanted: string, { project, access }: ProjectScope): string {
  const language = pickLanguages(project, [wanted])[0]!;
  const writable = writableLanguages(project, access);
  if (writable.includes(language)) return language;
  const open = writable.join(', ') || 'none';
  throw new ToolError(
    `You can't write ${language} in this project. Languages you may write: ${open}.`,
  );
}

/** Finds the texts of all three lists and refuses those nothing can be done with. */
async function readWishes(
  projectId: string,
  language: string,
  lists: { approve: unknown[]; report?: unknown; dismiss: unknown[] },
): Promise<{ wishes: Wish[]; refused: Refusal[] }> {
  const refused: Refusal[] = [];
  const reports = readNamedRows('report', lists.report, ['reason'], refused, {
    readName: readReference,
  });
  // Everything refused so far is a report. An agent that tried to report a text
  // doesn't want it approved, even if its row is no use.
  const unusable = refused.map(([reference]) => reference);
  const reasonOf = (reference: string) => readCell(reports.get(reference)?.cells[0])?.trim() ?? '';
  const named = [
    ...lists.approve.map((id) => ({ action: 'approve' as const, reference: readReference(id) })),
    ...[...reports.keys()].map((reference) => ({ action: 'report' as const, reference })),
    ...lists.dismiss.map((id) => ({ action: 'dismiss' as const, reference: readReference(id) })),
  ];
  const { entries, problems } = await findStrings(
    projectId,
    named.map(({ reference }) => reference),
  );
  refused.push(...problems);

  // By their full ids, because two references of different length may mean the same string.
  const byString = new Map<string, typeof named>();
  for (const one of named) {
    const entry = entries.get(one.reference);
    if (entry) byString.set(entry.id, [...(byString.get(entry.id) ?? []), one]);
  }
  const wishes: Wish[] = [];
  for (const same of byString.values()) {
    const { action, reference } = same.at(-1)!;
    const reason = action === 'report' ? reasonOf(reference) : '';
    const entry = entries.get(reference)!;
    const record = entry.translations[language];
    const isInTwoLists =
      same.some((one) => one.action !== action) ||
      (action !== 'report' && unusable.some((one) => refersTo(one, entry.id)));
    if (isInTwoLists) {
      refused.push([reference, 'in two lists, nothing was done with it']);
    } else if (entry.orphanedAt != null) {
      refused.push([reference, GONE]);
    } else if (!record?.text) {
      refused.push([reference, `no text in ${language}`]);
    } else if (action === 'report' && reason === '') {
      refused.push([reference, 'say what is wrong with it']);
    } else {
      wishes.push({ action, reference, entry, record, reason });
    }
  }
  return { wishes, refused };
}

/** Whether the agent knows a text as it is stored now. One that is gone can't be judged. */
function knowsText(
  known: Knowledge,
  id: string,
  language: string,
  record: TranslationRecord | undefined,
): boolean {
  const text = knownText(record);
  return text !== '' && known.has(id, language, text);
}

/**
 * Why an agent can't judge a text: it doesn't know the text, or what was found
 * in it, as they are stored now.
 */
function unread(known: Knowledge, entry: StringEntry, language: string): string | undefined {
  if (!knowsText(known, entry.id, language, entry.translations[language])) {
    return 'not read yet, or changed since. Read it as it is now first';
  }
  return known.has(entry.id, problemsIn(language), knownProblems(entry, language))
    ? undefined
    : "has a problem you haven't read yet. Read it as it is now first";
}

/** Why an agent may not approve a text, however good it is. */
function approvalProblem({ status, moduleId }: TranslationRecord): string | undefined {
  if (status === 'reviewed') return 'already approved';
  if (status !== 'translated') return `marked as ${status}, a person has to decide`;
  if (moduleId === AGENT_MODULE_ID) return 'written by an agent, a person has to approve it';
  return FROM_GLOSSARY.has(moduleId)
    ? 'filled in from the glossary, a person has to approve it'
    : undefined;
}

/** Approves what this agent may approve and returns how many texts that were. */
async function approve(
  wishes: readonly Wish[],
  { scope: { agent, project, known }, language, refused }: Task,
): Promise<number> {
  const isNews = ({ id }: StringEntry, record: TranslationRecord) =>
    known.takeNews(id, language, knownText(record))
      ? `${newsAbout(record.text)}. Approve it again if it is right`
      : undefined;
  const open = wishes.filter(({ reference, entry, record }) => {
    const problem =
      approvalProblem(record) ?? unread(known, entry, language) ?? isNews(entry, record);
    if (problem) refused.push([reference, problem]);
    return !problem;
  });
  if (open.length === 0) return 0;

  const approved = new Map<string, ApprovedPair>();
  const pairs = open.map(({ entry }) => ({ entryId: entry.id, targetLanguage: language }));
  await recordAgentApprovals(project.id, agent, async (runId) => {
    await translationEngine.approveTranslations(project.id, pairs, {
      approvedIn: runId,
      // Only for what a person approved: undoing the run takes nothing out of the memory.
      remember: false,
      // Others may save meanwhile, so each text is judged again as it is stored by then.
      onlyIf(pair, current) {
        const { entryId } = pair;
        if (approvalProblem(current) || !knowsText(known, entryId, language, current)) return false;
        known.wrote(entryId, language, knownText({ ...current, status: 'reviewed' }));
        const { needsReview, reviewSource } = current;
        approved.set(entryId, { ...pair, needsReview, reviewSource });
        return true;
      },
    });
    return [...approved.values()];
  });
  for (const { reference, entry } of open) {
    if (!approved.has(entry.id)) refused.push([reference, CHANGED]);
  }
  return approved.size;
}

/**
 * Changes the check result of a text and returns its string. Refuses it when
 * the string was deleted, or is not as the agent has read it any more.
 */
async function changeResult(
  { reference, entry: { id } }: Wish,
  { scope: { project, known }, language, refused }: Task,
  change: (current: LQAResult | undefined) => LQAResult | undefined,
): Promise<StringEntry | undefined> {
  let isAsRead = false;
  try {
    const stored = await getStringStore().mutateLqaResult(
      project.id,
      id,
      language,
      (result, current) => {
        isAsRead = unread(known, current, language) === undefined;
        return isAsRead ? change(result) : undefined;
      },
    );
    if (isAsRead) {
      known.wrote(id, problemsIn(language), knownProblems(stored, language));
      return stored;
    }
    refused.push([reference, CHANGED]);
  } catch (error) {
    if (!(error instanceof EntryNotFoundError)) throw error;
    refused.push([reference, GONE]);
  }
  return undefined;
}

function withReport(result: LQAResult | undefined, reason: string): LQAResult {
  const others = (result?.issues ?? []).filter((issue) => issue.type !== AGENT_REPORT);
  const report: LQAIssue = {
    type: AGENT_REPORT,
    checkId: AGENT_REPORT,
    severity: 'warning',
    detail: [...reason].slice(0, MAX_REASON).join(''),
  };
  const unchecked = { passed: true, overflow: false, overflowRatio: 0 };
  return { ...unchecked, ...result, issues: [...others, report] };
}

/** Leaves the reports at the texts. Also returns which of these stay approved. */
async function report(
  wishes: readonly Wish[],
  task: Task,
): Promise<{ reported: number; stillApproved: string[] }> {
  let reported = 0;
  const stillApproved: string[] = [];
  for (const wish of wishes) {
    const stored = await changeResult(wish, task, (current) => withReport(current, wish.reason));
    if (!stored) continue;
    reported += 1;
    if (stored.translations[task.language]?.status === 'reviewed') {
      stillApproved.push(wish.reference);
    }
  }
  return { reported, stillApproved };
}

/** Marks the warnings as ignored that agents are shown. The others stay open. */
function withoutWarnings(result: LQAResult | undefined): LQAResult | undefined {
  const shown = new Set(issuesToFix(result?.issues));
  return (
    result && {
      ...result,
      issues: result.issues.map((issue) =>
        shown.has(issue) && !isBlockingIssue(issue) ? { ...issue, ignored: true } : issue,
      ),
    }
  );
}

/** Marks the warnings as no problem and returns at how many texts. */
async function dismiss(wishes: readonly Wish[], task: Task): Promise<number> {
  let dismissed = 0;
  for (const wish of wishes) {
    const issues = issuesToFix(wish.entry.lqaResults[task.language]?.issues);
    const errors = issues.filter(isBlockingIssue);
    const hasWarnings = issues.length > errors.length;
    if (errors.length > 0) {
      task.refused.push([wish.reference, "has an error that can't be dismissed"]);
    } else if (!hasWarnings) {
      task.refused.push([wish.reference, 'has no open warning']);
    }
    if (hasWarnings && (await changeResult(wish, task, withoutWarnings))) dismissed += 1;
  }
  await task.scope.note('warnings', dismissed);
  return dismissed;
}

export const reviewTranslations = defineProjectTool({
  name: 'review_translations',
  title: 'Review translations',
  description:
    'Approves translations you have read, reports problems to the person, and marks warnings as fine. Read the texts with get_work or search_strings first. Texts that an agent wrote or that came from the glossary can only be approved by a person. To correct a text, use save_translations. Reported texts listed under still_approved stay approved, so tell the person about them.',
  permission: 'review',
  effect: 'write',
  heavy: true,
  needs: 'by-language',
  onWeb: true,
  input: {
    language: z.string().max(20),
    approve: idsInput('Ids'),
    report: rowsInput('[["3f9a12bc","what is wrong"], …]').optional(),
    dismiss: idsInput('Ids whose warnings are no problem'),
  },
  async run({ language: wanted, ...lists }, scope) {
    const language = writableLanguage(wanted, scope);
    const { wishes, refused } = await readWishes(scope.project.id, language, lists);
    const task = { scope, language, refused };
    const wishesTo = (action: Wish['action']) => wishes.filter((wish) => wish.action === action);
    const isRead = ({ reference, entry }: Wish) => {
      const problem = unread(scope.known, entry, language);
      if (problem) refused.push([reference, problem]);
      return !problem;
    };
    const approved = await approve(wishesTo('approve'), task);
    const { reported, stillApproved } = await report(wishesTo('report').filter(isRead), task);
    const dismissed = await dismiss(wishesTo('dismiss').filter(isRead), task);
    return {
      approved,
      ...(reported > 0 && { reported }),
      ...(dismissed > 0 && { dismissed }),
      ...(stillApproved.length > 0 && { still_approved: stillApproved }),
      ...refusedPart(refused),
    };
  },
});
