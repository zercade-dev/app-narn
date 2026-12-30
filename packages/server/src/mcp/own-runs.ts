import { isTranslationRunKind, RunStatusCode } from '@zercade-dev/narn-shared';
import { getRunStore } from '../storage/registry.js';

/**
 * What the engines of NARN still translate into these languages, so that an agent
 * doesn't do the same texts. A run leaves alone what others have saved since it began.
 */
export async function ownRuns(
  projectId: string,
  languages: readonly string[],
): Promise<{ own_runs?: string[] }> {
  const active = await getRunStore().listRunSummaries(projectId, 0);
  const notes = active.flatMap(({ kind, status, request, total, completed, failed }) => {
    const shared = languages.filter((language) => request?.targetLanguages.includes(language));
    const open = total - completed - failed;
    if (!isTranslationRunKind(kind) || shared.length === 0 || open <= 0) return [];
    const texts = `${open} texts into ${request!.targetLanguages.join(', ')}`;
    return status === RunStatusCode.Paused
      ? `A run of NARN stands still with ${texts} to go. You may translate them, it skips what is saved by then.`
      : `NARN itself is translating ${texts} right now. Leave those to it, or they are done twice.`;
  });
  return notes.length > 0 ? { own_runs: notes } : {};
}
