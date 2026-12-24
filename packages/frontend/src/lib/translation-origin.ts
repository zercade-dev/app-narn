import type { TFunction } from 'i18next';
import { AGENT_MODULE_ID } from '@zercade-dev/narn-shared';

/**
 * The label shown for where a translation came from. The stored id is left
 * alone (add-only imports read `csv-import` to decide what they may refresh);
 * only the display changes: typed edits read "manual", imports read
 * "manual (CSV)", texts from a person's own agent read "agent", and AI module
 * or instance ids display as they are.
 */
export function originLabel(moduleId: string | undefined, t: TFunction): string {
  if (!moduleId) return '';
  if (moduleId === 'manual') return t('origin.manual', { ns: 'strings' });
  if (moduleId === 'csv-import') return t('origin.imported', { ns: 'strings' });
  if (moduleId === AGENT_MODULE_ID) return t('origin.agent', { ns: 'strings' });
  return moduleId;
}
