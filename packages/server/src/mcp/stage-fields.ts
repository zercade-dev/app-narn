import type { StageDetailFieldId } from '@zercade-dev/narn-shared';

/** The stage details by the names agents use. */
export const STAGE_FIELDS: ReadonlyMap<string, StageDetailFieldId> = new Map([
  ['name', 'name'],
  ['gameplay_details', 'gameplayDetails'],
  ['stage_description', 'stageDescription'],
]);
