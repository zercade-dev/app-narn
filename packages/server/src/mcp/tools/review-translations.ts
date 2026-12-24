import {
  AGENT_MODULE_ID,
  isBlockingIssue,
  type LQAIssue,
  type LQAResult,
  type StringEntry,
  type TranslationRecord,
} from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { translationEngine } from '../../modules/M9-translation-engine.js';
import { getStringStore } from '../../storage/registry.js';
import { EntryNotFoundError } from '../../types/errors.js';
import { readNamedRows, refusedPart, type Refusal } from '../inputs.js';
import { AGENT_NOTE, AGENT_REPORT } from '../issues.js';
import { pickLanguages, writableLanguages } from '../languages.js';
import { readCell, rowsInput } from '../rows.js';
import { wasShown } from '../shown-texts.js';
import { findStrings, readReference, refersTo } from '../string-ids.js';
import { defineProjectTool, type ProjectScope } from '../tool.js';
import { ToolError } from '../tool-error.js';

const MAX_REASON = 300;

const GONE = 'no longer in the project';
const CHANGED = 'changed just now';

/** Origins of texts NARN takes from the glossary, which agents can write. */
const FROM_GLOSSARY = new Set(['trivial-glossary-exact', 'glossary-constant']);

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

/** Why an agent may not approve a text, however good it is. */
function approvalProblem(record: TranslationRecord, wasRead: boolean): string | undefined {
  if (record.status === 'reviewed') return 'already approved';
  if (record.status !== 'translated') return `marked as ${record.status}, a person has to decide`;
  if (record.moduleId === AGENT_MODULE_ID) return 'written by an agent, a person has to approve it';
  if (FROM_GLOSSARY.has(record.moduleId)) {
    return 'filled in from the glossary, a person has to approve it';
  }
  if (!wasRead) return 'not read yet, or changed since. Read it as it is now, then approve it';
  return undefined;
}

/** Approves what this key may approve and returns how many texts that were. */
async function approve(
  wishes: readonly Wish[],
  { scope: { agent, project, backUp }, language, refused }: Task,
): Promise<number> {
  const problemWith = (entryId: string, record: TranslationRecord) => {
    const place = { keyId: agent.keyId, projectId: project.id, entryId, language };
    return approvalProblem(record, wasShown(place, record));
  };
  const open = wishes.filter(({ reference, entry, record }) => {
    const problem = problemWith(entry.id, record);
    if (problem) refused.push([reference, problem]);
    return !problem;
  });
  if (open.length === 0) return 0;

  await backUp();
  const approved = new Set<string>();
  const pairs = open.map(({ entry }) => ({ entryId: entry.id, targetLanguage: language }));
  await translationEngine.approveTranslations(project.id, pairs, {
    // The memory spans all projects of the person, so a limited key adds nothing to it.
    remember: agent.projectIds === null,
    // Others may save meanwhile, so each text is judged again as it is stored by then.
    onlyIf({ entryId }, current) {
      if (problemWith(entryId, current)) return false;
      approved.add(entryId);
      return true;
    },
  });
  for (const { reference, entry } of open) {
    if (!approved.has(entry.id)) refused.push([reference, CHANGED]);
  }
  return approved.size;
}

/**
 * Changes the check result a text has by now and returns its string. Refuses it
 * when the string was deleted or `change` finds nothing left to do.
 */
async function changeResult(
  { reference, entry }: Wish,
  { scope, language, refused }: Task,
  change: (current: LQAResult | undefined) => LQAResult | undefined,
): Promise<StringEntry | undefined> {
  let isChanged = false;
  try {
    const stored = await getStringStore().mutateLqaResult(
      scope.project.id,
      entry.id,
      language,
      (current) => {
        const next = change(current);
        isChanged = next !== undefined;
        return next;
      },
    );
    if (isChanged) return stored;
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

/** Remarks for the reviewer stay open: agents aren't shown them, so they can't mean them. */
const isOpenWarning = (issue: LQAIssue) =>
  !issue.ignored && !isBlockingIssue(issue) && issue.type !== AGENT_NOTE;

/** Marks those of these warnings as ignored that are still open, if there are any. */
function withoutWarnings(
  result: LQAResult | undefined,
  warnings: readonly LQAIssue[],
): LQAResult | undefined {
  // Issues have no id of their own: type and detail together name one.
  const isMeant = (issue: LQAIssue) =>
    isOpenWarning(issue) &&
    warnings.some(({ type, detail }) => type === issue.type && detail === issue.detail);
  if (!result?.issues.some(isMeant)) return undefined;
  return {
    ...result,
    issues: result.issues.map((issue) => (isMeant(issue) ? { ...issue, ignored: true } : issue)),
  };
}

/** Marks the warnings that were read as no problem and returns at how many texts. */
async function dismiss(wishes: readonly Wish[], task: Task): Promise<number> {
  let dismissed = 0;
  for (const wish of wishes) {
    const issues = wish.entry.lqaResults[task.language]?.issues ?? [];
    const warnings = issues.filter(isOpenWarning);
    if (issues.some(isBlockingIssue)) {
      task.refused.push([wish.reference, "has an error that can't be dismissed"]);
    } else if (warnings.length === 0) {
      task.refused.push([wish.reference, 'has no open warning']);
    }
    if (warnings.length === 0) continue;
    const stored = await changeResult(wish, task, (current) => withoutWarnings(current, warnings));
    if (stored) dismissed += 1;
  }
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
    const approved = await approve(wishesTo('approve'), task);
    const { reported, stillApproved } = await report(wishesTo('report'), task);
    const dismissed = await dismiss(wishesTo('dismiss'), task);
    return {
      approved,
      ...(reported > 0 && { reported }),
      ...(dismissed > 0 && { dismissed }),
      ...(stillApproved.length > 0 && { still_approved: stillApproved }),
      ...refusedPart(refused),
    };
  },
});
