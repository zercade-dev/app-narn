import type { StageDetailFieldId } from '@zercade-dev/narn-shared';

/** The stage details as agents name them. */
export const STAGE_FIELDS: Readonly<Record<string, StageDetailFieldId>> = {
  name: 'name',
  gameplay_details: 'gameplayDetails',
  stage_description: 'stageDescription',
};
