import { syncAndReport } from '../sync-report.js';
import { defineProjectTool } from '../tool.js';
import { ToolError } from '../tool-error.js';

export const syncProject = defineProjectTool({
  name: 'sync_project',
  title: 'Sync with the web version',
  description:
    'For projects of the web version. Sends what was changed here, fetches what others changed there, and lists the texts in conflict: the web version kept theirs, and yours is only stored here. Call it when your work is done and tell the person about each conflict: the string, both texts, by whom and when. They decide, then use resolve_conflicts. In between NARN syncs by itself. waiting counts texts that go there as soon as the problem is over.',
  permission: 'read',
  effect: 'write',
  heavy: true,
  needs: 'read',
  syncs: true,
  input: {},
  async run(_args, { project, copy, known }) {
    if (!copy) {
      throw new ToolError('This project is only on this computer, so there is nothing to sync.');
    }
    return syncAndReport(project.id, known);
  },
});
