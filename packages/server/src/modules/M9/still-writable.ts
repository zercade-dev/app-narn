import { can } from '@zercade-dev/narn-shared';
import { getMemberStore } from '../../storage/registry.js';
import { ForbiddenError } from '../../types/errors.js';

/**
 * Checks once more that whoever starts a run may write its languages. Preparing
 * a run takes a while, and nobody can stop one the engine hasn't registered yet,
 * so call it right before that. Somebody who has left the project needs no check
 * here: their run can't be stored any more.
 */
export async function assertStillWritable(
  projectId: string,
  languages: Iterable<string>,
): Promise<void> {
  const membership = await getMemberStore().getMembership(projectId);
  if (!membership) return;
  for (const language of new Set(languages)) {
    if (!can(membership, { type: 'write-language', language })) {
      throw new ForbiddenError(`write-language:${language}`);
    }
  }
}
