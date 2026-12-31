import { randomUUID } from 'node:crypto';
import {
  RunStatusCode,
  type AgentChange,
  type AgentRunSummary,
  type RunDetailPreviousValue,
  type RunDetails,
  type RunStatus,
  type TranslationRecord,
} from '@zercade-dev/narn-shared';
import { logger } from '../modules/M15-console-logger.js';
import { requireTenant } from '../storage/pg/tenant-context.js';
import { withoutApproval } from '../storage/pg-string-store.js';
import { getRunStore, getStringStore } from '../storage/registry.js';
import type { ApprovedPair } from '../storage/types.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';

/** Whose work it is. All that one agent does in a row becomes one run. */
export interface AgentIdentity {
  id: string;
  name?: string;
}

/** A text an agent has saved, and what it replaced. */
export interface AgentSavedPair {
  entryId: string;
  targetLanguage: string;
  sourceChars: number;
  translatedChars: number;
  previousValue: TranslationRecord | null;
  /** A person typed it, in a copy that this agent works on, too. */
  isTyped?: boolean;
}

/** What an agent did in one go. */
interface AgentWork {
  saved?: readonly AgentSavedPair[];
  approved?: readonly ApprovedPair[];
  changed?: AgentRunSummary['changed'];
}

export const AGENT_RUN_IDLE_MS = 30 * 60_000;
/** Every save rewrites the details of its whole run, so a run has to end somewhere. */
export const AGENT_RUN_MAX_PAIRS = 5_000;

/** The run each agent works on in each project. Lost on a restart, then a new one starts. */
const currentRuns = new Map<string, { runId: string; savedAt: number }>();
const workLock = new KeyedAsyncLock();

const workKey = (projectId: string, agentId: string): string => `${projectId}:${agentId}`;
const pairKey = (pair: { entryId: string; targetLanguage: string }): string =>
  `${pair.targetLanguage}:${pair.entryId}`;

/**
 * Runs `save` with the id of the run its texts belong to and adds what it
 * returns to that run. Calls for one agent and project happen one after another.
 * When the texts can't be noted in a run, they are taken back, because nobody
 * could undo them later. `areManualEdits` says that they are in the edit history,
 * too, so the summary for the owner doesn't count them twice.
 */
export function recordAgentWork(
  projectId: string,
  agent: AgentIdentity,
  save: (runId: string) => Promise<AgentSavedPair[]>,
  opts: { areManualEdits?: boolean } = {},
): Promise<void> {
  return addToRun(projectId, agent, async (runId) => ({ saved: await save(runId) }), opts);
}

/**
 * The same for texts of others that an agent approves. `approve` marks them with the id
 * of the run (`approvedIn`), so undoing it leaves what people have approved.
 */
export function recordAgentApprovals(
  projectId: string,
  agent: AgentIdentity,
  approve: (runId: string) => Promise<ApprovedPair[]>,
): Promise<void> {
  return addToRun(projectId, agent, async (runId) => ({ approved: await approve(runId) }));
}

/**
 * Notes in the agent's run what else it has changed, so its person sees that. Undoing
 * the run doesn't take it back. The change itself is done by now, so a problem here only
 * goes to the log: after an error, the agent would do everything once more.
 */
export async function noteAgentChange(
  projectId: string,
  agent: AgentIdentity,
  what: AgentChange,
  count: number,
): Promise<void> {
  if (count === 0) return;
  try {
    await addToRun(projectId, agent, () => Promise.resolve({ changed: { [what]: count } }));
  } catch (err) {
    logger.warn('agent-run:note-failed', { projectId, what, error: String(err) });
  }
}

function addToRun(
  projectId: string,
  agent: AgentIdentity,
  work: (runId: string) => Promise<AgentWork>,
  opts: { areManualEdits?: boolean } = {},
): Promise<void> {
  const key = workKey(projectId, agent.id);
  return workLock.withLock(key, async () => {
    const current = await findCurrentRun(projectId, key);
    const runId = current?.runId ?? randomUUID();
    const startedAt = current?.startedAt ?? Date.now();
    const done = await work(runId);
    const { saved = [], approved = [], changed } = done;
    if (saved.length + approved.length === 0 && !changed) return;
    const savedAt = Date.now();
    try {
      await writeRun(projectId, agent, { runId, startedAt, savedAt, before: current }, done, opts);
    } catch (err) {
      await getStringStore().undoRun(projectId, runId, saved, approved);
      throw err;
    }
    currentRuns.set(key, { runId, savedAt });
  });
}

async function writeRun(
  projectId: string,
  agent: AgentIdentity,
  run: { runId: string; startedAt: number; savedAt: number; before: RunStatus | null },
  { saved = [], approved = [], changed = {} }: AgentWork,
  { areManualEdits = false }: { areManualEdits?: boolean },
): Promise<void> {
  const { runId, startedAt, savedAt, before } = run;
  const { details, added } = await addToDetails(projectId, runId, saved, approved);
  const summary = before?.agentSummary;
  const edits = (summary?.edits ?? 0) + (areManualEdits ? added : 0);
  const approvals = details.approved ?? [];
  const allChanged = { ...summary?.changed };
  for (const [what, count] of Object.entries(changed) as [AgentChange, number][]) {
    allChanged[what] = (allChanged[what] ?? 0) + count;
  }
  const pairs = details.entries.map(({ entryId, targetLanguage }) => ({
    entryId,
    targetLanguage,
  }));
  // The run comes first: its details can only be stored once it exists.
  await getRunStore().updateRun(projectId, {
    runId,
    projectId,
    kind: 'agent',
    agentSummary: {
      id: agent.id,
      ...(agent.name !== undefined && { name: agent.name }),
      ...(edits > 0 && { edits }),
      ...(approvals.length > 0 && { approved: approvals.length }),
      ...(Object.keys(allChanged).length > 0 && { changed: allChanged }),
    },
    createdBy: requireTenant().userId,
    status: RunStatusCode.Completed,
    total: pairs.length,
    completed: pairs.length,
    failed: 0,
    errors: [],
    startedAt,
    finishedAt: savedAt,
    // The score of a review doesn't cover texts that are added now.
    ...(saved.length === 0 && before?.aiScore !== undefined && { aiScore: before.aiScore }),
    // With `pairs`, an AI review of this run covers the texts it saved and no others. The
    // languages are all it touched: only who may write them can undo it.
    request: {
      entryIds: [...new Set(pairs.map((pair) => pair.entryId))],
      targetLanguages: [
        ...new Set([...pairs, ...approvals].map(({ targetLanguage }) => targetLanguage)),
      ],
      pairs,
      reTranslate: false,
    },
  });
  await getRunStore().saveRunDetails(projectId, runId, details);
}

/**
 * Puts back what an agent run replaced, takes back what it approved, and marks the run
 * reverted, unless there was nothing left to undo. It waits for a save in progress, whose
 * texts would otherwise stay in a run that can't be reverted again.
 */
export function revertAgentRun(run: RunStatus): Promise<{ reverted: number; total: number }> {
  const { projectId, runId } = run;
  return workLock.withLock(workKey(projectId, run.agentSummary!.id), async () => {
    const store = getRunStore();
    const details = await store.getRunDetails(projectId, runId);
    const approvals = details?.approved ?? [];
    const previousValues = await skipRevertedRuns(projectId, runId, details);
    const reverted = await getStringStore().undoRun(projectId, runId, previousValues, approvals);
    if (reverted > 0) {
      const current = (await store.getRun(projectId, runId))!;
      await store.updateRun(projectId, { ...current, reverted: true, revertedAt: Date.now() });
    }
    const total = new Set([...previousValues, ...approvals].map(pairKey)).size;
    return { reverted, total };
  });
}

/** Then it stays, even if the run it came from is undone. */
const isApprovedByPerson = ({ status, approvedIn }: TranslationRecord): boolean =>
  status === 'reviewed' && approvedIn === undefined;

/** All that a run has replaced in one place, the oldest first. */
const allReplaced = ({ earlier = [], previousValue }: RunDetailPreviousValue) => [
  ...earlier,
  previousValue,
];

/**
 * What the run `reverting` replaced can come from another run that has been reverted
 * since. Then the text from before that run goes back instead. Two runs can have taken
 * turns on a text, so this can lead back to `reverting` itself. The same goes for a text
 * that one of them had approved.
 */
export async function skipRevertedRuns(
  projectId: string,
  reverting: string,
  details: RunDetails | null,
): Promise<RunDetailPreviousValue[]> {
  const byPair = ({ previousValues = [], approved = [] }: Partial<RunDetails>) => ({
    replaced: new Map(previousValues.map((value) => [pairKey(value), allReplaced(value)])),
    approved: new Map(approved.map((approval) => [pairKey(approval), approval])),
  });
  const known = new Map([[reverting, byPair(details ?? {})]]);
  /** What a reverted run had done. Nothing for any other run. */
  const undoneBy = async (runId: string) => {
    let undone = known.get(runId);
    if (!undone) {
      const run = await getRunStore().getRun(projectId, runId);
      const its = run?.reverted ? await getRunStore().getRunDetails(projectId, runId) : null;
      undone = byPair(its ?? {});
      known.set(runId, undone);
    }
    return undone;
  };
  const withoutUndoneApproval = async (pair: string, record: TranslationRecord | null) => {
    if (!record?.approvedIn) return record;
    const approval = (await undoneBy(record.approvedIn)).approved.get(pair);
    return approval ? withoutApproval(record, approval) : record;
  };
  const result: RunDetailPreviousValue[] = [];
  for (const value of details?.previousValues ?? []) {
    let previousValue = await withoutUndoneApproval(pairKey(value), value.previousValue);
    /** From where on each run has been looked at. It only goes further back from there. */
    const ends = new Map<string, number>();
    while (previousValue?.runId && !isApprovedByPerson(previousValue)) {
      const { runId, timestamp }: TranslationRecord = previousValue;
      const replaced: (TranslationRecord | null)[] =
        (await undoneBy(runId!)).replaced.get(pairKey(value)) ?? [];
      const older = replaced.slice(0, ends.get(runId!));
      if (older.length === 0) break;
      // The run may have written this text more than once. What counts is what it
      // replaced last before it wrote the text that is looked at.
      let at = older.length - 1;
      while (at > 0 && (older[at]?.timestamp ?? 0) > timestamp) at -= 1;
      ends.set(runId!, at);
      previousValue = await withoutUndoneApproval(pairKey(value), older[at]!);
    }
    const { entryId, targetLanguage } = value;
    result.push({ entryId, targetLanguage, previousValue });
  }
  return result;
}

/** So that undoing the run doesn't go past this text. */
function withoutRun({ runId: _, ...record }: TranslationRecord): TranslationRecord {
  return record;
}

/** The run a save goes to, or null when a new one has to start. */
async function findCurrentRun(projectId: string, key: string): Promise<RunStatus | null> {
  const oldest = Date.now() - AGENT_RUN_IDLE_MS;
  for (const [other, { savedAt }] of currentRuns) {
    if (savedAt < oldest) currentRuns.delete(other);
  }
  const current = currentRuns.get(key);
  const run = current ? await getRunStore().getRun(projectId, current.runId) : null;
  const size = (run?.total ?? 0) + (run?.agentSummary?.approved ?? 0);
  return run && !run.reverted && size < AGENT_RUN_MAX_PAIRS ? run : null;
}

/**
 * The details of the run with `saved` added, and how many texts are new in it. When
 * the run writes a text again, the text it goes back to stays the same, unless
 * somebody else, also another agent, changed or approved the text in between: then it
 * goes back to theirs, and the one from before is kept for the case that theirs is
 * undone, too. That also goes for a text a person typed in a copy, although it came in
 * with this run.
 */
async function addToDetails(
  projectId: string,
  runId: string,
  saved: readonly AgentSavedPair[],
  approved: readonly ApprovedPair[],
): Promise<{ details: RunDetails; added: number }> {
  const details = (await getRunStore().getRunDetails(projectId, runId)) ?? {
    runId,
    entries: [],
    retries: [],
    chars: { inputTotal: 0, inputSource: 0, outputTotal: 0, outputUsed: 0 },
  };
  const previousValues = (details.previousValues ??= []);
  const known = new Map(previousValues.map((value) => [pairKey(value), value]));
  const ids = [...new Set([...saved, ...approved].map((pair) => pair.entryId))];
  const sources = new Map(
    (await getStringStore().findByIdPrefix(projectId, ids)).map((e) => [e.id, e.sourceText]),
  );
  let added = 0;
  for (const pair of saved) {
    const { entryId, targetLanguage, previousValue, isTyped } = pair;
    details.chars.inputTotal += pair.sourceChars;
    details.chars.inputSource += pair.sourceChars;
    details.chars.outputTotal += pair.translatedChars;
    details.chars.outputUsed += pair.translatedChars;
    const before = known.get(pairKey(pair));
    if (before) {
      const isFromHere = previousValue?.runId === runId;
      const wasTypedHere = isFromHere && previousValue.moduleId === 'manual';
      const isOwn = wasTypedHere ? isTyped : isFromHere;
      if (!isOwn || previousValue?.status === 'reviewed') {
        before.earlier = allReplaced(before);
        before.previousValue = wasTypedHere ? withoutRun(previousValue) : previousValue;
      }
      continue;
    }
    added += 1;
    const value = { entryId, targetLanguage, previousValue };
    known.set(pairKey(pair), value);
    previousValues.push(value);
    details.entries.push({ entryId, targetLanguage, sourceText: sources.get(entryId) ?? '' });
  }
  if (approved.length > 0) {
    // Somebody can have taken an approval back in between. What counts is the last one.
    const approvals = new Map((details.approved ?? []).map((one) => [pairKey(one), one]));
    for (const approval of approved) {
      const sourceText = sources.get(approval.entryId) ?? '';
      approvals.set(pairKey(approval), { ...approval, sourceText });
    }
    details.approved = [...approvals.values()];
  }
  return { details, added };
}
