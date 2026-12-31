import { projectTargetLanguages } from '@zercade-dev/narn-shared';
import { z } from 'zod';
import { csvImporter } from '../../modules/M2-csv-importer.js';
import { createFileLink } from '../files.js';
import { pickLanguages } from '../languages.js';
import { defineProjectTool } from '../tool.js';

/** What an agent can read in one go. */
const MAX_INLINE_LENGTH = 20_000;

const QUOTE_INSIDE = /[^,\r\n]"[^,\r\n]/;

export const exportStrings = defineProjectTool({
  name: 'export_strings',
  title: 'Export strings',
  description:
    'Gives you the CSV file the game editor imports. The answer is a command that downloads it once within 10 minutes. With inline you get the content of a small file directly.',
  permission: 'read',
  effect: 'read',
  heavy: true,
  needs: 'read',
  input: {
    languages: z.array(z.string()).max(20).optional().describe('All of them if left out'),
    collection: z
      .enum(['main', 'client'])
      .default('main')
      .describe('main: texts of the stage. client: texts of client scripts'),
    inline: z.boolean().default(false),
  },
  async run({ languages: wanted, collection, inline }, scope) {
    const { project } = scope;
    const languages = wanted ? pickLanguages(project, wanted) : projectTargetLanguages(project);
    const options = { languages, collection, skipOrphans: true };
    const { csv, rowCount, roundTripWarnings } = await csvImporter.exportCSVWithWarnings(
      project.id,
      options,
    );
    const { count, columns } = roundTripWarnings;
    const isTooLong = inline && csv.length > MAX_INLINE_LENGTH;
    const left = projectTargetLanguages(project).filter((one) => !languages.includes(one));
    const note = [
      left.length > 0 &&
        `The editor only takes a file with the same columns it wrote, and this one lacks ${left.join(', ')}. Leave out languages if it is for the editor.`,
      QUOTE_INSIDE.test(csv) &&
        'Quotes inside a cell are written once, not doubled, so libraries for CSV files misread them.',
      isTooLong &&
        `The file has ${csv.length} characters. At most ${MAX_INLINE_LENGTH} can be sent directly.`,
    ].filter(Boolean);
    const about = {
      strings: rowCount,
      languages,
      ...(count > 0 && {
        warning: `Cells that can't be imported again, because a quote stands before a comma or a line break: ${count}, in ${columns.join(', ')}.`,
      }),
      ...(note.length > 0 && { note: note.join(' ') }),
    };
    if (inline && !isTooLong) return { ...about, csv };

    // The name ends up in a command that runs on somebody's computer, and must not
    // be the one of an earlier file that somebody may have worked on since.
    const harmlessId = project.id.replace(/[^\w-]/g, '');
    const time = new Date().toISOString().replace(/\.\d+Z|\D/g, '');
    const name = `${collection === 'client' ? 'client' : 'export'}-${harmlessId}-${time}.csv`;
    const link = createFileLink(scope, {
      method: 'GET',
      needs: 'read',
      build: async () => ({
        name,
        csv: await csvImporter.exportCSVString(project.id, options),
      }),
    });
    return { ...about, command: `curl -fsS -o '${name}' '${link}'` };
  },
});
