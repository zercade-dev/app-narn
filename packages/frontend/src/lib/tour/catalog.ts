/**
 * Every tour the Guide lists, in display order, and how to build each one for
 * the person. `TourHost` runs these (all but the first run, which has its own
 * host). The glossary area tour is not listed: the Glossaries tour replaces it
 * here, and it stays as the offer when the Glossary tab opens.
 */
import type { ComponentType } from 'react';
import type { ProjectAccessInfo } from '@/stores/project-store';
import { GlossariesTourController } from '@/components/tour/GlossariesTourController';
import { OrphansTourController } from '@/components/tour/OrphansTourController';
import { useGuideStore } from '@/stores/guide-store';
import type { Tab } from '@/stores/view-store';
import { visibleTabs } from '../mode-gating.js';
import { canUseAi } from '../shared-project.js';
import { ADVANCED_SECTIONS_TOUR_ID, advancedSectionsTour } from './advanced-sections.js';
import { AREA_TOURS, type AreaTourId } from './area-tours.js';
import { FIRST_RUN_TOUR_ID, firstRunTourFor } from './first-run.js';
import { GLOSSARIES_TOUR_ID, glossariesTour } from './glossaries-tour.js';
import { ORPHANS_TOUR_ID, orphansTour } from './orphans-tour.js';
import {
  ROUTING_ADVANCED_TOUR,
  ROUTING_ADVANCED_TOUR_ID,
  showAdvancedRouting,
} from './routing-advanced-tour.js';
import type { GuideFacts, Tour } from './types.js';

export interface CatalogTourContext {
  facts: GuideFacts;
  access: ProjectAccessInfo;
  cloudManaged: boolean;
}

export interface CatalogTour {
  id: string;
  needsProject: boolean;
  /** Starting it in Simple switches to Advanced and says so (`guideTours.switchedToAdvanced`). */
  needsAdvanced: boolean;
  /** Listed only when `visibleTabs(access, cloud, 'advanced')` includes it. */
  tab?: Tab;
  /**
   * The tour as listed (its steps and progress). For a tour that runs with a
   * `controller`, the shape it opens with.
   */
  build(ctx: CatalogTourContext): Tour;
  /**
   * Runs the tour instead of `TourHost`'s default runner, for a tour whose
   * steps act on the project (the Orphans tour). It is remounted on every
   * start request, and reads `activeTourStart` itself.
   */
  controller?: ComponentType<CatalogTourContext>;
  /** Run when the Guide starts it, before its first step (the Advanced routing editor shown). */
  onStart?: () => void;
}

function areaTour(id: Exclude<AreaTourId, 'glossary'>): CatalogTour {
  return { id, needsProject: true, needsAdvanced: true, tab: id, build: () => AREA_TOURS[id] };
}

export const TOUR_CATALOG: readonly CatalogTour[] = [
  {
    id: FIRST_RUN_TOUR_ID,
    needsProject: false,
    needsAdvanced: false,
    build: ({ facts }) => firstRunTourFor(facts),
  },
  {
    id: ADVANCED_SECTIONS_TOUR_ID,
    needsProject: true,
    needsAdvanced: true,
    build: ({ access, cloudManaged }) => advancedSectionsTour(access, cloudManaged),
  },
  {
    id: GLOSSARIES_TOUR_ID,
    needsProject: true,
    needsAdvanced: true,
    tab: 'glossary',
    build: ({ facts, access }) => glossariesTour(facts, access.role === 'collaborator'),
    // Picks the glossary to enable and has the tab show it.
    controller: GlossariesTourController,
  },
  areaTour('routing'),
  {
    id: ROUTING_ADVANCED_TOUR_ID,
    needsProject: true,
    needsAdvanced: true,
    tab: 'routing',
    build: () => ROUTING_ADVANCED_TOUR,
    onStart: showAdvancedRouting,
  },
  areaTour('quality'),
  areaTour('compare'),
  areaTour('review-translation-ai'),
  {
    id: ORPHANS_TOUR_ID,
    needsProject: true,
    needsAdvanced: true,
    // Owner-only: collaborators have no Orphans tab, so it is not listed for them.
    tab: 'orphans',
    // While a practice orphan is out, the tour is listed with the steps it
    // resumes in (the controller reopens it at "Put it back").
    build: () => {
      const sim = useGuideStore.getState().orphanSim;
      return orphansTour({ simulated: sim !== null, backupId: sim?.backupId ?? null });
    },
    controller: OrphansTourController,
  },
];

/**
 * Tours held back from a release: not listed in the Guide, and their area
 * offers stay off. They still run (from code, or with the switch below).
 */
export const UNRELEASED_TOUR_IDS: ReadonlySet<string> = new Set([
  'quality',
  'compare',
  'review-translation-ai',
  ORPHANS_TOUR_ID,
]);

/** localStorage key that shows the unreleased tours anyway (tests and development). */
export const SHOW_UNRELEASED_TOURS_KEY = 'narn:show-unreleased-tours';

/** Whether tour `id` is held back here (see `UNRELEASED_TOUR_IDS`). */
export function tourHidden(id: string): boolean {
  if (!UNRELEASED_TOUR_IDS.has(id)) return false;
  try {
    return globalThis.localStorage?.getItem(SHOW_UNRELEASED_TOURS_KEY) !== '1';
  } catch {
    return true;
  }
}

export function catalogTour(id: string): CatalogTour | undefined {
  return TOUR_CATALOG.find((tour) => tour.id === id);
}

/** The tours to list for this access: a tab tour only when the tab exists for them in Advanced. */
export function listedTours(
  access: ProjectAccessInfo,
  cloudManaged: boolean,
): readonly CatalogTour[] {
  const tabs = visibleTabs(access, cloudManaged, 'advanced');
  return TOUR_CATALOG.filter(
    (tour) =>
      !tourHidden(tour.id) &&
      (tour.tab === undefined || tabs.includes(tour.tab)) &&
      // It explains what glossaries do for AI.
      (canUseAi || tour.id !== GLOSSARIES_TOUR_ID),
  );
}
