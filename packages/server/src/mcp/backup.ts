import { createSnapshot } from '../modules/auto-snapshot.js';
import { getBackupStore } from '../storage/registry.js';
import { BackupTooBigError } from '../types/errors.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';
import { ToolError } from './tool-error.js';

/** Restoring a backup never costs more than this much of an agent's work. */
const SHARED_FOR_MS = 30 * 60_000;

/** The newest backup from before each person's agents changed each project. Lost on a restart, then there is one more. */
const backups = new Map<string, { id: string; madeAt: number; createdAt: string }>();
const lock = new KeyedAsyncLock();

function explainTooBig(err: unknown): never {
  if (!(err instanceof BackupTooBigError)) throw err;
  throw new ToolError(
    'NARN makes a backup before a change like this, and this project is too big for one ' +
      "(over 100 MB). Nothing was changed, and trying again won't help. Tell the person.",
  );
}

/**
 * Backs a project up before an agent changes something no run can undo, such as
 * the glossary, notes or settings, and answers when that backup was made. Changes
 * within half an hour share one, whichever agent they come from: only the newest
 * backups are kept, so nobody can push the older ones out with many small calls.
 *
 * `newestLoss` is when somebody else last changed anything the agent is about to
 * replace. A backup from before that would not bring it back, so there is a new one.
 */
export function backUpBeforeChange(
  projectId: string,
  userId: string,
  newestLoss = 0,
): Promise<string> {
  const key = `${projectId}:${userId}`;
  return lock.withLock(key, async () => {
    const now = Date.now();
    for (const [other, { madeAt }] of backups) {
      if (now - madeAt >= SHARED_FOR_MS) backups.delete(other);
    }
    const recent = backups.get(key);
    // Somebody may have deleted it since.
    const isThere = recent && (await getBackupStore().getRecord(projectId, recent.id));
    if (isThere && recent.madeAt > newestLoss) return recent.createdAt;
    const { id, createdAt } = await createSnapshot(projectId, 'pre-agent').catch(explainTooBig);
    backups.set(key, { id, madeAt: now, createdAt });
    return createdAt;
  });
}
