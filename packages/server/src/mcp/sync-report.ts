import type { RefusalReason } from '@zercade-dev/narn-shared';
import { getWebCopyStore } from '../storage/registry.js';
import { WebError } from '../sync/local/client.js';
import { listConflicts, type Conflict } from '../sync/local/conflicts.js';
import { syncCopy } from '../sync/local/engine.js';
import { knownText, type Knowledge } from './knowledge.js';
import { nameStrings } from './string-ids.js';
import { table } from './table.js';
import { room } from './tokens.js';

/** About how much the conflicts of an answer may take. The first one is always shown. */
const MAX_TOKENS = 6_000;

const WHY: Record<RefusalReason, string> = {
  changed: 'changed there in the meantime',
  gone: 'the string was deleted there',
  protected: 'written or approved by a person, and the NARN API key may not replace that',
  'not-allowed': 'this person or their NARN API key may not write it there',
  invalid: "can't be stored there",
};

function authorOf({ author }: Conflict): string | undefined {
  if (!author) return undefined;
  return author.you ? 'the person you work for' : (author.by ?? 'unknown');
}

/** The conflicts of a copy. Texts are shown in full, because somebody has to choose between them. */
export async function conflictPart(projectId: string, known: Knowledge) {
  const conflicts = await listConflicts(projectId);
  if (conflicts.length === 0) return {};
  const hasRoomFor = room(MAX_TOKENS);
  const shown = conflicts.filter(
    ({ source, mine, theirs }, position) =>
      hasRoomFor(source + mine.text + (theirs?.text ?? '')) || position === 0,
  );
  for (const { entryId, language, mine, theirs } of shown) {
    known.read(entryId, language, knownText(mine));
    known.read(entryId, language, knownText(theirs));
  }
  const nameOf = await nameStrings(
    projectId,
    shown.map(({ entryId }) => entryId),
  );
  return {
    conflicts: table(
      shown,
      {
        id: ({ entryId }) => nameOf(entryId),
        source: ({ source }) => source,
        language: ({ language }) => language,
        yours: ({ mine }) => mine.text,
        theirs: ({ theirs }) => theirs?.text,
        by: authorOf,
        when: ({ author }) => author && `${new Date(author.at).toISOString().slice(0, 16)}Z`,
        why: ({ reason }) => WHY[reason],
      },
      ['yours', 'theirs'],
    ),
    ...(shown.length < conflicts.length && { more_conflicts: conflicts.length - shown.length }),
  };
}

/** Syncs a copy and tells an agent what came of it. */
export async function syncAndReport(projectId: string, known: Knowledge) {
  let problem: string | undefined;
  try {
    await syncCopy(projectId);
  } catch (error) {
    if (!(error instanceof WebError)) throw error;
    problem = error.message;
  }
  const { unsent = 0 } = (await getWebCopyStore().countTexts()).get(projectId) ?? {};
  return {
    in_sync: problem === undefined && unsent === 0,
    ...(problem && { problem }),
    ...(unsent > 0 && { waiting: unsent }),
    ...(await conflictPart(projectId, known)),
  };
}
