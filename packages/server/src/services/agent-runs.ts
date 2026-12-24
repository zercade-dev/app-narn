import { randomUUID } from 'node:crypto';
import {
  AGENT_MODULE_ID,
  RunStatusCode,
  type RunDetailPreviousValue,
  type RunDetails,
  type RunStatus,
  type TranslationRecord,
} from '@zercade-dev/narn-shared';
import { requireTenant } from '../storage/pg/tenant-context.js';
import { getRunStore, getStringStore } from '../storage/registry.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';

/** The API key an agent signed in with. */
export interface AgentIdentity {
  keyId: string;
  keyName: string;
}

/** A text an agent has saved, and what it replaced. */
export interface AgentSavedPair {
  entryId: string;
  targetLanguage: string;
  sourceChars: number;
  translatedChars: number;
  previousValue: TranslationRecord | null;
}

export const AGENT_RUN_IDLE_MS = 30 * 60_000;
/** Every save rewrites the details of its whole run, so a run has to end somewhere. */
export const AGENT_RUN_MAX_PAIRS = 5_000;

/** The run each key works on in each project. Lost on a restart, then a new one starts. */
const currentRuns = new Map<string, { runId: string; savedAt: number }>();
const workLock = new KeyedAsyncLock();

const workKey = (projectId: string, keyId: string): string => `${projectId}:${keyId}`;
const pairKey = (pair: { entryId: string; targetLanguage: string }): string =>
  `${pair.targetLanguage}:${pair.entryId}`;

/**
 * Runs `save` with the id of the run its texts belong to and adds what it
 * returns to that run. Calls for one key and project happen one after another.
 * When the texts can't be noted in a run, they are taken back, because nobody
 * could undo them later.
 */
export function recordAgentWork(
  projectId: string,
  agent: AgentIdentity,
  save: (runId: string) => Promise<AgentSavedPair[]>,
): Promise<void> {
  const key = workKey(projectId, agent.keyId);
  return workLock.withLock(key, async () => {
    const { runId, startedAt } = (await findCurrentRun(projectId, key)) ?? {
      runId: randomUUID(),
      startedAt: Date.now(),
    };
    const saved = await save(runId);
    if (saved.length === 0) return;
    const savedAt = Date.now();
    try {
      await writeRun(projectId, agent, { runId, startedAt, savedAt }, saved);
    } catch (err) {
      await getStringStore().undoRun(projectId, runId, saved);
      throw err;
    }
    currentRuns.set(key, { runId, savedAt });
  });
}

async function writeRun(
  projectId: string,
  agent: AgentIdentity,
  { runId, startedAt, savedAt }: { runId: string; startedAt: number; savedAt: number },
  saved: readonly AgentSavedPair[],
): Promise<void> {
  const details = await addToDetails(projectId, runId, saved);
  const pairs = details.entries.map(({ entryId, targetLanguage }) => ({
    entryId,
    targetLanguage,
  }));
  // The run comes first: its details can only be stored once it exists. It is
  // written anew, since the score of a review doesn't cover the texts added now.
  await getRunStore().updateRun(projectId, {
    runId,
    projectId,
    kind: 'agent',
    agentSummary: { keyId: agent.keyId, keyName: agent.keyName },
    createdBy: requireTenant().userId,
    status: RunStatusCode.Completed,
    total: pairs.length,
    completed: pairs.length,
    failed: 0,
    errors: [],
    startedAt,
    finishedAt: savedAt,
    // With `pairs`, an AI review of this run covers its texts and no others.
    request: {
      entryIds: [...new Set(pairs.map((pair) => pair.entryId))],
      targetLanguages: [...new Set(pairs.map((pair) => pair.targetLanguage))],
      pairs,
      reTranslate: false,
    },
  });
  await getRunStore().saveRunDetails(projectId, runId, details);
}

/**
 * Puts back what an agent run replaced and marks the run reverted, unless there
 * was nothing left to put back. It waits for a save in progress, whose texts
 * would otherwise stay in a run that can't be reverted again.
 */
export function revertAgentRun(run: RunStatus): Promise<{ reverted: number; total: number }> {
  const { projectId, runId } = run;
  return workLock.withLock(workKey(projectId, run.agentSummary!.keyId), async () => {
    const store = getRunStore();
    const details = await store.getRunDetails(projectId, runId);
    const previousValues = await skipRevertedRuns(projectId, details?.previousValues ?? []);
    const reverted = await getStringStore().undoRun(projectId, runId, previousValues);
    if (reverted > 0) {
      const current = (await store.getRun(projectId, runId))!;
      await store.updateRun(projectId, { ...current, reverted: true, revertedAt: Date.now() });
    }
    return { reverted, total: previousValues.length };
  });
}

/**
 * What a run replaced can come from another run that has been reverted since.
 * Then the text from before that run goes back instead.
 */
export async function skipRevertedRuns(
  projectId: string,
  previousValues: readonly RunDetailPreviousValue[],
): Promise<RunDetailPreviousValue[]> {
  const known = new Map<string, Map<string, TranslationRecord | null>>();
  /** What a reverted run had replaced. Empty for any other run. */
  const replacedBy = async (runId: string) => {
    let replaced = known.get(runId);
    if (!replaced) {
      const run = await getRunStore().getRun(projectId, runId);
      const details = run?.reverted ? await getRunStore().getRunDetails(projectId, runId) : null;
      replaced = new Map(
        details?.previousValues?.map((value) => [pairKey(value), value.previousValue]),
      );
      known.set(runId, replaced);
    }
    return replaced;
  };
  const result: RunDetailPreviousValue[] = [];
  for (const value of previousValues) {
    let { previousValue } = value;
    // Two runs that took turns on a text name each other.
    const seen = new Set<string>();
    while (previousValue?.runId && previousValue.status !== 'reviewed') {
      if (seen.has(previousValue.runId)) break;
      seen.add(previousValue.runId);
      const before = (await replacedBy(previousValue.runId)).get(pairKey(value));
      if (before === undefined) break;
      previousValue = before;
    }
    result.push({ ...value, previousValue });
  }
  return result;
}

/** The run a save goes to, or null when a new one has to start. */
async function findCurrentRun(projectId: string, key: string): Promise<RunStatus | null> {
  const oldest = Date.now() - AGENT_RUN_IDLE_MS;
  for (const [other, { savedAt }] of currentRuns) {
    if (savedAt < oldest) currentRuns.delete(other);
  }
  const current = currentRuns.get(key);
  const run = current ? await getRunStore().getRun(projectId, current.runId) : null;
  return run && !run.reverted && run.total < AGENT_RUN_MAX_PAIRS ? run : null;
}

/**
 * The details of the run with `saved` added. When the run writes a text again,
 * the text it goes back to stays the same, unless somebody changed or approved
 * the text in between: then it goes back to theirs. Other agents don't count.
 * Two runs that took turns on a text would only name each other, and the text
 * from before both of them would be lost.
 */
async function addToDetails(
  projectId: string,
  runId: string,
  saved: readonly AgentSavedPair[],
): Promise<RunDetails> {
  const details = (await getRunStore().getRunDetails(projectId, runId)) ?? {
    runId,
    entries: [],
    retries: [],
    chars: { inputTotal: 0, inputSource: 0, outputTotal: 0, outputUsed: 0 },
  };
  const previousValues = (details.previousValues ??= []);
  const known = new Map(previousValues.map((value) => [pairKey(value), value]));
  const ids = [...new Set(saved.map((pair) => pair.entryId))];
  const sources = new Map(
    (await getStringStore().findByIdPrefix(projectId, ids)).map((e) => [e.id, e.sourceText]),
  );
  for (const pair of saved) {
    const { entryId, targetLanguage, previousValue } = pair;
    details.chars.inputTotal += pair.sourceChars;
    details.chars.inputSource += pair.sourceChars;
    details.chars.outputTotal += pair.translatedChars;
    details.chars.outputUsed += pair.translatedChars;
    const before = known.get(pairKey(pair));
    if (before) {
      const isByAgent =
        previousValue?.runId === runId || previousValue?.moduleId === AGENT_MODULE_ID;
      if (!isByAgent || previousValue?.status === 'reviewed') before.previousValue = previousValue;
      continue;
    }
    const added = { entryId, targetLanguage, previousValue };
    known.set(pairKey(pair), added);
    previousValues.push(added);
    details.entries.push({ entryId, targetLanguage, sourceText: sources.get(entryId) ?? '' });
  }
  return details;
}
