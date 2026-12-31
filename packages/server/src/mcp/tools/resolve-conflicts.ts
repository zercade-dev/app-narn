import type { ConflictDecision } from '@zercade-dev/narn-shared';
import { listConflicts, settleConflicts } from '../../sync/local/conflicts.js';
import { refusedPart, type Refusal } from '../inputs.js';
import { knownText } from '../knowledge.js';
import { readCell, readRows, rowsInput } from '../rows.js';
import { readReference, refersTo } from '../string-ids.js';
import { conflictPart, syncAndReport, whyNotYours } from '../sync-report.js';
import { defineProjectTool } from '../tool.js';

const MAX_REFERENCE = 80;

export const resolveConflicts = defineProjectTool({
  name: 'resolve_conflicts',
  title: 'Resolve conflicts',
  description:
    'Settles conflicts from sync_project the way the person has decided, so ask them first. yours: your text replaces the one in the web version. theirs: the text there stays and yours is thrown away. For a new text use save_translations instead, which settles the conflict as well.',
  permission: 'read',
  effect: 'replace',
  heavy: true,
  needs: 'read',
  syncs: true,
  input: {
    yours: rowsInput('Rows of id and language').optional(),
    theirs: rowsInput('Rows of id and language').optional(),
  },
  async run({ yours, theirs }, { project, known }) {
    const conflicts = await listConflicts(project.id);
    const refused: Refusal[] = [];
    const decisions = new Map<string, ConflictDecision & { name: string }>();
    const read = (input: string, rows: unknown, keep: ConflictDecision['keep']) => {
      for (const row of readRows(input, rows)) {
        const [id, language] = Array.isArray(row) ? (row as unknown[]) : [row];
        const reference = readReference(id);
        const code = readCell(language)?.trim().toLowerCase();
        const name = `${reference} ${code}`.slice(0, MAX_REFERENCE);
        const [match, ...others] = conflicts.filter(
          (one) => refersTo(reference, one.entryId) && one.language.toLowerCase() === code,
        );
        const key = match && `${match.language}:${match.entryId}`;
        const isStuck = match && keep === 'mine' ? whyNotYours(match) : undefined;
        if (!match) refused.push([name, 'not in conflict']);
        else if (others.length > 0) refused.push([name, 'fits several, use more of the id']);
        else if (decisions.has(key!)) refused.push([name, 'named twice, the first one counts']);
        else if (isStuck) {
          refused.push([name, `${isStuck}, so only theirs is possible`]);
        } else {
          const { entryId, language: spelled } = match;
          decisions.set(key!, { entryId, language: spelled, keep, name });
        }
      }
    };
    read('yours', yours, 'mine');
    read('theirs', theirs, 'theirs');

    const all = [...decisions.values()];
    const settled = await settleConflicts(project.id, all, ({ entryId, language }, text) =>
      known.has(entryId, language, knownText(text)),
    );
    for (const one of all) {
      if (!settled.includes(one)) refused.push([one.name, 'look at this conflict again first']);
    }
    const result = { settled: settled.length, ...refusedPart(refused) };
    const report = settled.some(({ keep }) => keep === 'mine') ? syncAndReport : conflictPart;
    return { ...result, ...(await report(project.id, known)) };
  },
});
