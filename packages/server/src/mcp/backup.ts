import { createSnapshot } from '../modules/auto-snapshot.js';
import { getBackupStore } from '../storage/registry.js';
import { BackupTooBigError } from '../types/errors.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';
import { ToolError } from './tool-error.js';

/** Restoring a backup never costs more than this much of an agent's work. */
const SHARED_FOR_MS = 30 * 60_000;

interface RecentBackup {
  id: string;
  madeAt: number;
  createdAt: string;
  /** When the last import that shares it was done. */
  importedAt?: number;
}

/** The newest backup from before each person's agents changed each project. Lost on a restart, then there is one more. */
const backups = new Map<string, RecentBackup>();
const lock = new KeyedAsyncLock();
const keyOf = (projectId: string, userId: string) => `${projectId}:${userId}`;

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
  const key = keyOf(projectId, userId);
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

/**
 * The same before an import. Only a backup takes an import back, and with it everything
 * else that was done in the project since. So this shares only the backup of the import
 * before, and only if nothing has changed in between. `changedAt` is the last change.
 */
export function backUpBeforeImport(
  projectId: string,
  userId: string,
  changedAt: number,
): Promise<string> {
  const importedAt = backups.get(keyOf(projectId, userId))?.importedAt ?? 0;
  return backUpBeforeChange(projectId, userId, changedAt > importedAt ? changedAt : 0);
}

/** An import is done. What it has changed needs no backup before the next import. */
export function noteImport(projectId: string, userId: string): void {
  const recent = backups.get(keyOf(projectId, userId));
  if (recent) recent.importedAt = Date.now();
}
