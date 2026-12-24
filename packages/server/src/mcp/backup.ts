import { createSnapshot } from '../modules/auto-snapshot.js';
import { KeyedAsyncLock } from '../utils/keyed-lock.js';

/** Restoring a backup never costs more than this much of an agent's work. */
const SHARED_FOR_MS = 30 * 60_000;

/** The newest backup from before each person's agents changed each project. Lost on a restart, then there is one more. */
const backups = new Map<string, { madeAt: number; createdAt: string }>();
const lock = new KeyedAsyncLock();

/**
 * Backs a project up before an agent changes something no run can undo, such as
 * the glossary, notes or settings, and answers when that backup was made. Changes
 * within half an hour share one, whatever key they come with: only the newest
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
    if (recent && recent.madeAt > newestLoss) return recent.createdAt;
    const { createdAt } = await createSnapshot(projectId, 'pre-agent');
    backups.set(key, { madeAt: now, createdAt });
    return createdAt;
  });
}
