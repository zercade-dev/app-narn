import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { enableProvidersWithKeys } from '../../hooks/use-provider-setup.js';
import { toast } from '@/lib/toast';
import {
  useFirstRunActive,
  useFirstRunStall,
  useGuideRelevant,
  useGuideDataReady,
  useGuideFacts,
  type GuideFacts,
} from '../../hooks/use-guide-facts.js';
import { useIsMobile } from '../../hooks/use-mobile-viewport.js';
import { useProviderSetup } from '../../hooks/use-provider-setup.js';
import { useTourAnchor } from '../../hooks/use-tour-anchor.js';
import { useUiMode } from '../../hooks/use-ui-mode.js';
import { goToVaultSetup } from '../../lib/auth-redirect.js';
import { isRunActive, isTranslationRun } from '../../lib/run-kind.js';
import { RunStatusCode, type RunStatus } from '@zercade-dev/narn-shared';
import { statusLineRun } from '../../lib/run-status-line.js';
import { useLinkedKeys } from '../../hooks/use-linked-keys.js';
import { useProjectProvider } from '../../hooks/use-project-provider.js';
import {
  chooseProvider,
  routedModuleNow,
  type ProviderChoiceResult,
  type ProviderTarget,
} from '../../lib/provider-choice.js';
import { keyFacts } from '../../lib/key-facts.js';
import {
  foundOwnProviderKey,
  isPaidProvider,
  keyUserFor,
  providerName,
  runningKey,
  usableFreeKeys,
} from '../../lib/simple-provider.js';
import {
  FIRST_RUN_ACTION_EVENT,
  FIRST_RUN_FORM_ANCHORS,
  FIRST_RUN_TOUR_ID,
  KEY_STEPS,
  MORE_TOURS_STEP,
  PROJECT_SHEET_ANCHOR,
  RETRANSLATE_CHOSEN_ANCHOR,
  PROVIDER_CARD_STEP,
  PROVIDER_LIST_STEP,
  firstRunBack,
  firstRunCanGoBack,
  firstRunShownIndex,
  firstRunStepApplies,
  firstRunStepIndex,
  firstRunTourFor,
  type FirstRunAction,
  type FirstRunScreen,
} from '../../lib/tour/first-run.js';
import { closeFormEvent } from '../../lib/tour/close-form.js';
import { ADVANCED_SECTIONS_TOUR_ID } from '../../lib/tour/advanced-sections.js';
import { tourPosition } from '../../lib/tour/position.js';
import {
  QUICK_TEST_SIZE,
  quickTestEntryIds,
  quickTestFilters,
  quickTestRunId,
  realTargetLanguages,
  requestGuideTranslation,
  untranslatedEntryIds,
} from '../../lib/tour/quick-test.js';
import { findRestorePoint } from '../../lib/tour/restore-point.js';
import { getErrorMessage } from '../../lib/utils.js';
import { vaultEditorOpenEvent, vaultLockedEvent } from '../../lib/vault-events.js';
import { useGuideStore } from '../../stores/guide-store.js';
import { useModuleNamesStore } from '../../stores/module-names-store.js';
import { accessFor, useProjectStore } from '../../stores/project-store.js';
import { useRunStore } from '../../stores/run-store.js';
import { useSelectionStore } from '../../stores/selection-store.js';
import { useStringStore } from '../../stores/string-store.js';
import { useViewStore } from '../../stores/view-store.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { TOURS_SLUG } from '../../lib/guide-slugs.js';
import { ProviderSheet, TranslatedByLine } from '../config/TranslatedByLine.js';
import { RunProgressCard } from '../runs/RunProgressCard.js';
import type { Changes } from '../vault/drafts.js';
import { useVaultEditorStore } from '../vault/vault-editor-store.js';
import { ProviderChoice } from './ProviderChoice.js';
import type { Tour, TourStep } from '../../lib/tour/types.js';
import { TourCallout, type TourText } from './TourCallout.js';
import { TourOverlay } from './TourOverlay.js';

const GOOGLE_KEY = 'GOOGLE_API_KEY';

interface FirstRunTourProps {
  /** Something that comes first is on screen (the first-run theme chooser). */
  suspended: boolean;
}

/**
 * The guided first run, mounted once in the app shell. Shows nothing in
 * Advanced (unless restarted from the Guide), while an area tour runs, once skipped or finished, for a collaborator-only person, while
 * `suspended`, or on phone widths: there the sidebar is an off-canvas drawer
 * and the string list has no bulk controls, so most anchors are unreachable.
 *
 * Provider setup is not part of what is shown: it runs for as long as the mode
 * is Simple (or the guide is running in Advanced), so a key added after "Skip",
 * after finishing, on a phone or by a collaborator is still made usable.
 */
export function FirstRunTour({ suspended }: FirstRunTourProps) {
  const active = useFirstRunActive();
  const simple = useUiMode() === 'simple';
  useProviderSetup(simple || active);
  const relevant = useGuideRelevant();
  // An area tour is on screen: it comes first, then the guide carries on.
  const areaTourRunning = useGuideStore((s) => s.activeTourId !== null);
  const facts = useGuideFacts();
  const isMobile = useIsMobile();
  const projectsLoaded = useProjectStore((s) => s.loaded);
  // Also while skipped, so "Continue setup: step N of 5" counts what was imported and translated.
  const dataReady = useGuideDataReady(relevant && !facts.isCollaboratorOnly);

  // Latched: the vault store's `loading` also covers later actions (unlocking,
  // locking), which must not hide the guide again.
  const vaultStatusSettled = useVaultStore((s) => s.statusFetched && !s.loading);
  const [vaultKnown, setVaultKnown] = useState(vaultStatusSettled);
  if (vaultStatusSettled && !vaultKnown) setVaultKnown(true);
  // Without the links the guide would take a key for a usable one that isn't.
  const linkedKeys = useLinkedKeys();
  const freewayChoices = useModuleNamesStore((s) => s.freewayChoices);
  const loadFailed = useModuleNamesStore((s) => s.loadFailed);
  const linksKnown = linkedKeys !== undefined && freewayChoices !== undefined;

  // The closing step points at the mode switch: flipping it to Advanced there
  // ends the first run and starts the short tour of what Advanced adds. Read
  // from the render, since the closing step unmounts with the switch.
  const closingShown = useGuideStore((s) => s.closingShown);
  const wasSimple = useRef(simple);
  useEffect(() => {
    const flipped = wasSimple.current && !simple;
    wasSimple.current = simple;
    if (!flipped || !closingShown) return;
    const guide = useGuideStore.getState();
    guide.finishFirstRun();
    guide.startTour(ADVANCED_SECTIONS_TOUR_ID);
  }, [simple, closingShown]);

  if (!active || areaTourRunning || suspended || isMobile || !projectsLoaded || !vaultKnown) {
    return null;
  }
  if (!linksKnown) return loadFailed ? <GuideLoadFailed /> : null;
  if (!dataReady) return null;
  return <ActiveFirstRunTour facts={facts} />;
}

const LOAD_FAILED_STEP: TourStep = {
  id: 'load-failed',
  anchor: null,
  titleKey: 'guideTours.first-run.name',
  whatKey: 'connect:web.failed',
  advance: { kind: 'next' },
};

/** Stands in for the guide until the keys of the instances can be read. */
function GuideLoadFailed() {
  const titleId = useId();
  return (
    <section
      aria-live="polite"
      aria-labelledby={titleId}
      data-testid="guide-load-failed"
      className="fixed right-4 bottom-14 z-40 w-[min(24rem,calc(100vw-2rem))] rounded-md border border-border bg-popover p-3 text-popover-foreground shadow-md"
    >
      <TourCallout
        step={LOAD_FAILED_STEP}
        titleId={titleId}
        showBack={false}
        showNext={false}
        onNext={() => {}}
        onBack={() => {}}
        onExit={() => useGuideStore.getState().dismissFirstRun()}
      />
    </section>
  );
}

/** Steps that say who will translate ("Translated by <provider> · Change"). */
const TRANSLATED_BY_STEPS = new Set([
  'translate-open',
  'translate-quick',
  'translate-start',
  // Before "Translate the rest": a paid provider's cost note comes first.
  'translate-rest',
  'translate-failed-auth',
  'translate-failed-quota',
  'translate-failed-other',
]);

/** Own-provider wordings of the Freeway sentences, keyed by the Freeway key. */
const OWN_PROVIDER_COPY: Readonly<Record<string, string>> = {
  'firstRun.failed.quotaWhat': 'firstRun.failed.quotaWhatOwn',
};
const CUSTOM_ROUTING_COPY: Readonly<Record<string, string>> = {
  // Custom routing may not use Freeway at all: no "free quota" wording.
  'firstRun.failed.quotaWhat': 'firstRun.failed.quotaWhatCustom',
};

/** For fields that don't ask what kind of key it is. */
const KEY_WITHOUT_CHOICE_COPY: Readonly<Record<string, string>> = {
  'firstRun.key.pasteWhat': 'firstRun.key.pasteOnlyWhat',
};

/**
 * Whether the fields that the guide points at ask what kind of key it is. A key can say that
 * by itself, and one for NARN Freeway is always a free one. Nothing without open fields.
 */
const asksForKind = ({ drafts }: Pick<Changes, 'drafts'>): boolean | undefined => {
  const [first] = drafts;
  return first && !first[1].forFreeway && keyFacts(first[0]).ask !== 'from-key';
};

/**
 * The provider the guide's copy is about: the active project's (its real
 * routing), else, before there is a project, the person's choice.
 */
function useGuideProvider(projectId: string | null): {
  kind: 'freeway' | 'own' | 'custom';
  moduleId?: string;
} {
  const { provider } = useProjectProvider(projectId);
  const chosen = useGuideStore((s) => s.simpleProvider);
  if (provider) return provider;
  return chosen ? { kind: 'own', moduleId: chosen } : { kind: 'freeway' };
}

/** The key that `moduleId` runs on, also if it isn't saved. */
function keyNow(moduleId: string): string | undefined {
  return runningKey(
    moduleId,
    useModuleNamesStore.getState().linkedKeys,
    useVaultStore.getState().keys,
  );
}

/** `{ key }` for the vault page when the person chose their own provider. */
function chosenKey(): { key?: string } {
  const guide = useGuideStore.getState();
  const own = guide.simpleProvider ?? guide.keyProvider;
  const key = own ? keyNow(own) : undefined;
  return key ? { key } : {};
}

/** The active project's real target languages (no source, no Pseudo-test). */
function activeTargets(): string[] {
  const s = useProjectStore.getState();
  return realTargetLanguages(s.projects.find((p) => p.id === s.activeProjectId));
}

/** Translation runs of `projectId` listed right now. */
function translationRunIdsOf(projectId: string): string[] {
  return useRunStore
    .getState()
    .runs.filter((r) => r.projectId === projectId && isTranslationRun(r))
    .map((r) => r.runId);
}

/** Ended having translated something: the facts then know where the guide goes. */
const translatedSomething = (run: RunStatus | undefined): boolean =>
  run !== undefined &&
  run.completed > 0 &&
  !isRunActive(run) &&
  run.status !== RunStatusCode.Paused;

/**
 * The own provider the active project already routes to (a module id), if
 * any: its key counts as the one to use, and it is never offered a replacement.
 */
function routedOwnNow(): string | null {
  const s = useProjectStore.getState();
  const id = s.activeProjectId;
  if (id === null || !s.projects.some((p) => p.id === id)) return null;
  const target: ProviderTarget =
    accessFor(s, id).role === 'owner' ? { kind: 'project', projectId: id } : { kind: 'collab' };
  const routed = routedModuleNow(target);
  return routed === undefined || routed === 'freeway' || routed === 'custom' ? null : routed;
}

/** The active project as a place to write a provider choice, when it is the person's own. */
function ownedTarget(): ProviderTarget | null {
  const s = useProjectStore.getState();
  const project = s.projects.find((p) => p.id === s.activeProjectId);
  return project && accessFor(s, project.id).role === 'owner'
    ? { kind: 'project', projectId: project.id }
    : null;
}

function ActiveFirstRunTour({ facts }: { facts: GuideFacts }) {
  const { t: tGuide } = useTranslation('guide-tour');
  const { t: tConfig } = useTranslation('config');
  // Three entries or fewer still to translate: the quick test would be
  // everything, so no choice.
  const targets = useProjectStore((s) =>
    realTargetLanguages(s.projects.find((p) => p.id === s.activeProjectId)).join('\n'),
  );
  const fewEntries = useStringStore(
    (s) =>
      untranslatedEntryIds(s.entries, targets ? targets.split('\n') : []).length <= QUICK_TEST_SIZE,
  );
  // Running in Advanced (restarted there from the Guide): no switch to flip at the end.
  const advanced = useUiMode() !== 'simple';
  // The vault holds a key the person could use, but no free key and no choice:
  // offer it in one click instead of a step they cannot get past.
  const simpleProvider = useGuideStore((s) => s.simpleProvider);
  const activeId = useProjectStore((s) => s.activeProjectId);
  const { provider: routedProvider } = useProjectProvider(activeId);
  const routedOwn = routedProvider?.kind === 'own' ? routedProvider.moduleId : null;
  const linkedKeys = useModuleNamesStore((s) => s.linkedKeys);
  const foundBase = useVaultStore((s) =>
    s.unlocked && !facts.usableKey && simpleProvider === null
      ? foundOwnProviderKey(s.keys, s.keyInfo, facts.cloud, routedOwn, linkedKeys)
      : null,
  );
  const foundIsPaid = useVaultStore(
    (s) =>
      foundBase !== null &&
      linkedKeys !== undefined &&
      isPaidProvider(keyUserFor(routedOwn ?? foundBase, linkedKeys), s.keyInfo, s.keys),
  );
  const tour = firstRunTourFor(facts, { fewEntries, advanced, foundKey: foundBase !== null });
  const resumeAt = firstRunStepIndex(facts);
  const derived = resumeAt === 'done' ? tour.steps.length - 1 : resumeAt;

  // The step follows the facts: whenever they point somewhere else (a key was
  // saved, the vault locked, the project was deleted) the guide goes there.
  // In between, Next / Back / a click on the highlighted control move it.
  const [position, setPosition] = useState({ derived, index: derived });
  if (position.derived !== derived) setPosition({ derived, index: derived });
  const index = position.derived === derived ? position.index : derived;

  // "Open the form" / "use the form" sub-steps follow the form itself, and
  // "the translation is running" follows the run.
  const [
    vaultFormAnchor,
    keyEditorAnchor,
    dialogStartAnchor,
    importSheetAnchor,
    restoreAnchor,
    projectListAnchor,
  ] = FIRST_RUN_FORM_ANCHORS;
  const vaultFormOpen = useTourAnchor(vaultFormAnchor) !== null;
  const keyEditorOpen = useTourAnchor(keyEditorAnchor) !== null;
  const dialogStart = useTourAnchor(dialogStartAnchor);
  const dialogOpen = dialogStart !== null;
  const importSheetOpen = useTourAnchor(importSheetAnchor) !== null;
  const restoreConfirmOpen = useTourAnchor(restoreAnchor) !== null;
  const projectListOpen = useTourAnchor(projectListAnchor) !== null;
  const projectSheetOpen = useTourAnchor(PROJECT_SHEET_ANCHOR) !== null;
  const retranslateChosen = useTourAnchor(RETRANSLATE_CHOSEN_ANCHOR) !== null;
  const stalled = useFirstRunStall();
  // "Try again" sets the failed run aside, so the guide does not show its
  // failure again while the new run has not been listed yet.
  const [retriedRunId, setRetriedRunId] = useState<string | null>(null);
  const runStall = stalled && stalled.runId !== retriedRunId ? stalled.stall : null;
  const screen: FirstRunScreen = useMemo(() => {
    const open: Readonly<Record<string, boolean>> = {
      [vaultFormAnchor]: vaultFormOpen,
      [keyEditorAnchor]: keyEditorOpen,
      [dialogStartAnchor]: dialogOpen,
      [importSheetAnchor]: importSheetOpen,
      [restoreAnchor]: restoreConfirmOpen,
      [projectListAnchor]: projectListOpen,
      [PROJECT_SHEET_ANCHOR]: projectSheetOpen,
      [RETRANSLATE_CHOSEN_ANCHOR]: retranslateChosen,
    };
    return { isOnScreen: (anchor) => open[anchor] ?? false, runStall };
  }, [
    vaultFormAnchor,
    keyEditorAnchor,
    dialogStartAnchor,
    importSheetAnchor,
    restoreAnchor,
    projectListAnchor,
    vaultFormOpen,
    keyEditorOpen,
    dialogOpen,
    importSheetOpen,
    restoreConfirmOpen,
    projectListOpen,
    projectSheetOpen,
    retranslateChosen,
    runStall,
  ]);
  const shown = useCallback((at: number) => firstRunShownIndex(tour, at, screen), [tour, screen]);
  const shownIndex = shown(index);
  const shownStep = tour.steps[shownIndex];
  const stepPosition = tourPosition(tour, shownIndex);

  // Where the person is in the first run, for the tour list.
  const countedIndex = stepPosition.counted - 1;
  useEffect(() => {
    useGuideStore.getState().recordTourStep(FIRST_RUN_TOUR_ID, countedIndex);
  }, [countedIndex]);

  const lastIndex = tour.steps.length - 1;
  const onAdvance = useCallback(() => {
    let target = Math.min(lastIndex, shownIndex + 1);
    // Past the steps that are other views of this one (a form pair with the
    // form closed, the run-failure variants), and past a step the facts rule
    // out ("nothing to translate" when there is, the quick test when there is not).
    const skip = (at: number): boolean =>
      !firstRunStepApplies(tour.steps[at], facts) || shown(at) <= shownIndex;
    while (target < lastIndex && skip(target)) target += 1;
    setPosition((p) => ({ ...p, index: target }));
  }, [lastIndex, shownIndex, shown, tour, facts]);
  // Back closes a form the step points into, or goes to the step before,
  // never onto a variant (see `firstRunBack`).
  const onBack = useCallback(() => {
    const back = firstRunBack(tour, shownIndex, facts, screen, index);
    if (back.closeForm) globalThis.dispatchEvent(closeFormEvent(back.closeForm));
    if (back.dropRetest) useGuideStore.getState().setQuickTest(null);
    setPosition((p) => ({ ...p, index: back.index }));
  }, [tour, shownIndex, facts, screen, index]);
  const canGoBack = firstRunCanGoBack(tour, shownIndex, facts, screen);
  // Leaving at the closing step is the end of the first run, not a skip: it
  // was all done, so nothing is left to continue.
  const atClosingStep = shownStep?.id === 'closing';
  // Leaving from the closing step or the card after it finishes the first run.
  const atEnd = atClosingStep || shownStep?.id === MORE_TOURS_STEP;
  const onExit = useCallback(() => {
    const guide = useGuideStore.getState();
    if (atEnd) guide.finishFirstRun();
    else guide.dismissFirstRun();
  }, [atEnd]);

  const [choiceOpen, setChoiceOpen] = useState(false);
  // The provider card, opened from "Translated by … · Change".
  const [cardOpen, setCardOpen] = useState(false);
  const cloud = facts.cloud;
  const stalledRunId = stalled?.runId ?? null;
  const runQueuedBehind = stalled?.queuedBehind ?? false;
  const projectId = useProjectStore((state) => state.activeProjectId);

  // The key the guide last opened the key editor at: its words fit that key.
  const [askedKey, setAskedKey] = useState('');
  const hasChoice = useVaultEditorStore(asksForKind) ?? keyFacts(askedKey).ask !== 'from-key';
  const openKeyEditor = useCallback((focusKey: string) => {
    setAskedKey(focusKey);
    globalThis.dispatchEvent(vaultEditorOpenEvent({ focusKey }));
  }, []);

  // What became of a provider choice, said where the person is looking.
  const onProviderChosen = useCallback(
    ({ base, result }: { base: string; result: ProviderChoiceResult }) => {
      setChoiceOpen(false);
      useGuideStore.getState().setKeyProvider(base);
      const name = providerName(base);
      switch (result.status) {
        case 'applied':
          // Usable now: the facts move the guide on by themselves.
          return;
        case 'switched-off':
          toast.warning(tGuide('providerChoice.switchedOff', { provider: name }));
          return;
        case 'routing-kept':
          toast.info(tGuide('providerChoice.existingRouting'));
          return;
        case 'needs-key':
          if (!result.vaultKey) return;
          if (cloud) goToVaultSetup({ guided: true, key: result.vaultKey });
          else openKeyEditor(result.vaultKey);
      }
    },
    [cloud, openKeyEditor, tGuide],
  );
  // A provider with a free tier: NARN Freeway translates with its key, so the
  // guide only asks for that key. An earlier own-provider choice no longer
  // holds: the project goes back to Freeway and a choice still waiting for its
  // key is dropped, so saving that key later cannot reroute it.
  const onFreeTierChosen = useCallback(
    (base: string) => {
      setChoiceOpen(false);
      useGuideStore.getState().setKeyProvider(base);
      const focusKey = keyNow(base);
      const openKey = () => {
        if (!focusKey) return;
        if (cloud) goToVaultSetup({ guided: true, key: focusKey });
        else openKeyEditor(focusKey);
      };
      // Written before the key editor opens: the cloud one is a full-page
      // redirect, which would cut the write short.
      void chooseProvider(null, ownedTarget())
        .then((result) => {
          if (result.status === 'routing-kept') {
            toast.info(tGuide('providerChoice.existingRouting'));
          }
        })
        .catch((err: unknown) =>
          toast.error(
            tGuide('providerChoice.failed', {
              provider: providerName(base),
              message: getErrorMessage(err),
            }),
          ),
        )
        .finally(openKey);
    },
    [cloud, openKeyEditor, tGuide],
  );
  const reportChoice = useCallback(
    (base: string, pending: Promise<ProviderChoiceResult>) => {
      void pending
        .then((result) => onProviderChosen({ base, result }))
        .catch((err: unknown) =>
          toast.error(
            tGuide('providerChoice.failed', {
              provider: providerName(base),
              message: getErrorMessage(err),
            }),
          ),
        );
    },
    [onProviderChosen, tGuide],
  );

  // The run the guide asked for (its progress shows in the callout).
  const [guideRunId, setGuideRunId] = useState<string | null>(null);
  // "Translate everything" / "Translate them" was asked for: the run that
  // appears is not a quick test, so none is recorded for it.
  const translatingAll = useRef(false);
  // The facts as last rendered, for an action that must know where they lead.
  const factsRef = useRef(facts);
  useEffect(() => {
    factsRef.current = facts;
  });

  useEffect(() => {
    // The quick test again, with its choices (it re-selects its entries).
    // A retranslate test that failed goes back to "nothing to translate",
    // where it is offered again: the quick test has nothing to pick there.
    const startAgain = () => {
      const guide = useGuideStore.getState();
      if (guide.quickTest?.retranslate && guide.quickTest.projectId === projectId) {
        guide.setQuickTest(null);
        const nothingAt = tour.steps.findIndex((step) => step.id === 'translate-nothing');
        if (nothingAt >= 0) setPosition((p) => ({ ...p, index: nothingAt }));
        return;
      }
      const at = tour.steps.findIndex((step) => step.id === 'translate-quick');
      if (at >= 0) setPosition((p) => ({ ...p, index: at }));
    };
    const onAction = (e: Event) => {
      switch ((e as CustomEvent<FirstRunAction>).detail) {
        case 'open-vault':
          globalThis.dispatchEvent(vaultLockedEvent({}));
          break;
        case 'cloud-vault':
          goToVaultSetup({ guided: true, ...chosenKey() });
          break;
        case 'own-provider':
          setChoiceOpen(true);
          break;
        case 'use-found-key': {
          const { keys, keyInfo } = useVaultStore.getState();
          const { linkedKeys } = useModuleNamesStore.getState();
          const base = foundOwnProviderKey(keys, keyInfo, cloud, routedOwnNow(), linkedKeys);
          if (base) reportChoice(base, chooseProvider(base, ownedTarget()));
          break;
        }
        case 'fix-key': {
          if (cloud) {
            // Guided: the vault page keeps the step indicator and comes back here.
            goToVaultSetup({ guided: true, ...chosenKey() });
            break;
          }
          // The key translations are actually using: the chosen provider's, else a free one.
          const { keys, keyInfo } = useVaultStore.getState();
          const { linkedKeys, freewayChoices } = useModuleNamesStore.getState();
          const own = useGuideStore.getState().simpleProvider;
          const focusKey =
            (own ? keyNow(own) : undefined) ??
            usableFreeKeys(keys, keyInfo, linkedKeys, freewayChoices)[0]?.key ??
            GOOGLE_KEY;
          openKeyEditor(focusKey);
          break;
        }
        case 'retry':
          // The run has ended: nothing to stop.
          setRetriedRunId(stalledRunId);
          // Nothing could translate it: switch on the provider behind the
          // saved key first (the server's config may have lost it), then go.
          if (runStall === 'no-provider') {
            void enableProvidersWithKeys(tGuide).finally(startAgain);
          } else {
            startAgain();
          }
          break;
        case 'stop-retry': {
          // The paused run holds the project's queue, so it is stopped first
          // (the callout says so). Only once that worked is it set aside:
          // otherwise the guide would say "running" over a queue that cannot move.
          if (!stalledRunId || !projectId) break;
          void useRunStore
            .getState()
            .cancelRun(projectId, stalledRunId)
            .then(() => {
              setRetriedRunId(stalledRunId);
              // A run already waiting behind it starts now: no new one needed.
              if (!runQueuedBehind) startAgain();
            })
            .catch((err: unknown) => toast.error(getErrorMessage(err)));
          break;
        }
        case 'translate-quick': {
          if (!projectId) break;
          translatingAll.current = false;
          // The run is known as soon as it is listed, finished or not (see
          // `quickTestRunId`); its id is recorded below.
          useGuideStore.getState().setQuickTest({
            projectId,
            runId: null,
            decision: 'pending',
            runsBefore: translationRunIdsOf(projectId),
            requestedAt: Date.now(),
          });
          requestGuideTranslation(
            quickTestEntryIds(useStringStore.getState().entries, activeTargets()),
          );
          break;
        }
        case 'translate-everything':
        case 'translate-few':
          translatingAll.current = true;
          useGuideStore.getState().setQuickTest(null);
          // What still needs translating: the server skips the rest anyway.
          requestGuideTranslation(
            untranslatedEntryIds(useStringStore.getState().entries, activeTargets()),
          );
          break;
        case 'translate-rest':
          // The decision is recorded with the run it produced (see below): a
          // request refused before a run exists leaves the choice on screen.
          // Untranslated only (the dialog's default), so the three already done are skipped.
          requestGuideTranslation(
            untranslatedEntryIds(useStringStore.getState().entries, activeTargets()),
          );
          break;
        case 'skip-rest': {
          // Decided, whatever was recorded: a quick test the guide never saw
          // (or reached via Back) must not leave this button doing nothing.
          // A rest run already asked for keeps its decision (the facts follow it).
          const guide = useGuideStore.getState();
          const quick = guide.quickTest;
          if (quick?.projectId === projectId) {
            if (quick.decision !== 'rest') guide.decideQuickTest('skip');
          } else if (projectId) {
            guide.setQuickTest({ projectId, runId: null, decision: 'skip' });
          }
          // Straight to the download (its step opens the Data tab), keeping
          // the position the facts will point at once the decision is in.
          const next = firstRunStepIndex({ ...factsRef.current, quickTestPending: false });
          const exportAt = tour.steps.findIndex((step) => step.id === 'export');
          if (exportAt >= 0) {
            setPosition({
              derived: next === 'done' ? tour.steps.length - 1 : next,
              index: exportAt,
            });
          }
          toast.success(tGuide('firstRun.rest.skipped'));
          break;
        }
        case 'retranslate-test': {
          if (!projectId) break;
          translatingAll.current = false;
          // Asked for: the person picks the entries and starts it (the facts
          // then lead through RETEST_STEPS). The next translation run of the
          // project is the test.
          useGuideStore.getState().setQuickTest({
            projectId,
            runId: null,
            decision: 'pending',
            retranslate: true,
            runsBefore: translationRunIdsOf(projectId),
            requestedAt: Date.now(),
          });
          // The person ticks the three: none ticked beforehand.
          useSelectionStore.getState().clear();
          break;
        }
        case 'restore-test': {
          const quick = useGuideStore.getState().quickTest;
          if (!projectId || quick?.projectId !== projectId || !quick.retranslate) break;
          // The run's start is server time, like the backup's: no clock skew between them.
          const testRun = useRunStore
            .getState()
            .runs.find(
              (r) =>
                r.runId === (quick.runId ?? quickTestRunId(quick, useRunStore.getState().runs)),
            );
          void findRestorePoint(projectId, testRun?.startedAt ?? quick.requestedAt ?? 0)
            .then((backupId) => {
              if (backupId === null) {
                toast.error(tGuide('firstRun.restore.notFound'));
                return;
              }
              const now = useGuideStore.getState().quickTest;
              if (now?.projectId !== projectId) return;
              useGuideStore.getState().setQuickTest({ ...now, backupId });
              const at = tour.steps.findIndex((step) => step.id === 'restore-pick');
              if (at >= 0) setPosition((p) => ({ ...p, index: at }));
            })
            .catch((err: unknown) => toast.error(getErrorMessage(err)));
          break;
        }
        case 'keep-test': {
          useGuideStore.getState().decideQuickTest('skip');
          // On to the export, as "Skip, export what I have" does.
          const next = firstRunStepIndex({ ...factsRef.current, retestPending: false });
          const exportAt = tour.steps.findIndex((step) => step.id === 'export-open');
          if (exportAt >= 0) {
            setPosition({
              derived: next === 'done' ? tour.steps.length - 1 : next,
              index: exportAt,
            });
          }
          break;
        }
        case 'tour-sections': {
          const guide = useGuideStore.getState();
          guide.finishFirstRun();
          guide.startTour(ADVANCED_SECTIONS_TOUR_ID);
          break;
        }
        case 'maybe-later': {
          // One more card first: where the other guided tours are.
          const at = tour.steps.findIndex((step) => step.id === MORE_TOURS_STEP);
          if (at >= 0) setPosition((p) => ({ ...p, index: at }));
          else useGuideStore.getState().finishFirstRun();
          break;
        }
        case 'open-tours':
          useGuideStore.getState().finishFirstRun();
          useViewStore.getState().openGuide(TOURS_SLUG);
          break;
        case 'tours-done':
          useGuideStore.getState().finishFirstRun();
          break;
      }
    };
    globalThis.addEventListener(FIRST_RUN_ACTION_EVENT, onAction);
    return () => globalThis.removeEventListener(FIRST_RUN_ACTION_EVENT, onAction);
  }, [
    cloud,
    stalledRunId,
    runStall,
    runQueuedBehind,
    projectId,
    tour,
    openKeyEditor,
    reportChoice,
    tGuide,
  ]);

  // The quick test is the position, whichever half shows: the callout's
  // choices, or Start in the dialog opened from the highlighted button (see
  // FORM_STEPS). Back from the progress step lands on that Start too.
  const positionId = tour.steps[index]?.id;
  const atQuick = positionId === 'translate-quick' || positionId === 'translate-start';

  // Entering the quick test: the table shows every entry in import order, the
  // three to try are selected, and the table opens the page that holds the
  // first of them (it may sit after many rows the file already translates),
  // so the checked rows are the ones on screen.
  useEffect(() => {
    if (!atQuick) return;
    translatingAll.current = false;
    const strings = useStringStore.getState();
    strings.setFilter(quickTestFilters(strings.filters));
    const picks = quickTestEntryIds(strings.entries, activeTargets());
    useSelectionStore.getState().selectAll(picks);
    strings.revealEntry(picks[0] ?? null);
    return () => useStringStore.getState().revealEntry(null);
  }, [atQuick]);

  // Start pressed in the dialog opened over the quick test: the run it
  // produces is the quick test, known from the run list as soon as it is
  // listed. Read before the dialog sends the request (capture phase), and only
  // on Start: a dialog closed without starting leaves nothing behind.
  useEffect(() => {
    if (!dialogStart || !atQuick || !projectId) return;
    const onStart = () => {
      if (translatingAll.current) return;
      useGuideStore.getState().setQuickTest({
        projectId,
        runId: null,
        decision: 'pending',
        runsBefore: translationRunIdsOf(projectId),
        requestedAt: Date.now(),
      });
    };
    dialogStart.addEventListener('click', onStart, true);
    return () => dialogStart.removeEventListener('click', onStart, true);
  }, [dialogStart, atQuick, projectId]);

  const progressIndex = tour.steps.findIndex((s) => s.id === 'translate-progress');

  // A quick test asked for (callout or dialog) whose run is now listed: record
  // it, whatever is on screen. The facts already count it (`quickTestRunId`),
  // so a run that is finished the first time it is listed goes straight to
  // "translate the rest?"; a run still going, or one that translated nothing,
  // is followed on the progress step.
  const quickTest = useGuideStore((s) => s.quickTest);
  const listedQuickRunId = useRunStore((s) =>
    quickTest?.decision === 'pending' && quickTest.runId === null
      ? quickTestRunId(quickTest, s.runs)
      : null,
  );
  const listedQuickRun = useRunStore((s) =>
    listedQuickRunId === null ? undefined : s.runs.find((r) => r.runId === listedQuickRunId),
  );
  const [followedRunId, setFollowedRunId] = useState<string | null>(null);
  if (listedQuickRunId !== null && followedRunId !== listedQuickRunId) {
    setFollowedRunId(listedQuickRunId);
    if (!translatedSomething(listedQuickRun)) {
      setPosition((p) => ({ ...p, index: progressIndex }));
    }
  }
  useEffect(() => {
    if (listedQuickRunId === null) return;
    const guide = useGuideStore.getState();
    const quick = guide.quickTest;
    if (!quick || quick.runId !== null || quick.decision !== 'pending') return;
    guide.setQuickTest({ ...quick, runId: listedQuickRunId });
  }, [listedQuickRunId]);
  // A retranslate test started with "Only fill untranslated entries": every
  // entry is translated, so the run had nothing to do. That is not a failure
  // (no key to check): the test is asked for again, and the guide goes back
  // to Translate selected with the three still ticked.
  const retestRun = useRunStore((s) => {
    if (!quickTest?.retranslate || quickTest.decision !== 'pending') return undefined;
    if (quickTest.projectId !== projectId) return undefined;
    const id = quickTest.runId ?? quickTestRunId(quickTest, s.runs);
    return id === null ? undefined : s.runs.find((r) => r.runId === id);
  });
  const emptyRetestRunId =
    retestRun !== undefined &&
    !isRunActive(retestRun) &&
    retestRun.status !== RunStatusCode.Paused &&
    retestRun.total === 0 &&
    retestRun.errors.length === 0
      ? retestRun.runId
      : null;
  useEffect(() => {
    if (emptyRetestRunId === null || !projectId) return;
    const guide = useGuideStore.getState();
    const quick = guide.quickTest;
    if (!quick?.retranslate) return;
    guide.setQuickTest({
      ...quick,
      runId: null,
      runsBefore: translationRunIdsOf(projectId),
      requestedAt: Date.now(),
    });
    toast.info(tGuide('firstRun.retest.nothingPicked'));
  }, [emptyRetestRunId, projectId, tGuide]);

  // The quick test's run, for its progress in the callout.
  const quickRunId =
    quickTest?.decision === 'pending' && quickTest.projectId === projectId
      ? (quickTest.runId ?? listedQuickRunId)
      : null;

  // The other runs the guide asks for ("Translate everything", "Translate the
  // rest", the highlighted button pressed without the callout) are done when
  // the request produced a run: the ids listed when the step came up are the
  // baseline, and any other is new.
  const translationRunIds = useRunStore((s) =>
    s.runs
      .filter((r) => r.projectId === projectId && isTranslationRun(r))
      .map((r) => r.runId)
      .join('\n'),
  );
  const waitingFor = atQuick ? 'quick' : shownStep?.id === 'translate-rest' ? 'rest' : null;
  const runsBefore = useRef<{ for: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    if (waitingFor === null) {
      runsBefore.current = null;
      return;
    }
    const ids = translationRunIds ? translationRunIds.split('\n') : [];
    if (runsBefore.current?.for !== waitingFor) {
      runsBefore.current = { for: waitingFor, ids: new Set(ids) };
      return;
    }
    const known = runsBefore.current.ids;
    const fresh = ids.find((id) => !known.has(id));
    if (fresh === undefined) return;
    known.add(fresh);
    const guide = useGuideStore.getState();
    const quick = guide.quickTest;
    if (waitingFor === 'rest') {
      setGuideRunId(fresh);
      // The facts then hold the guide on this run's progress until it settles.
      if (quick) guide.setQuickTest({ ...quick, decision: 'rest', restRunId: fresh });
      return;
    }
    // A quick test asked for is recorded above, once its run is recognised.
    if (quick?.projectId === projectId && quick.runId === fresh) return;
    if (quickTestRunId(quick, useRunStore.getState().runs) === fresh) return;
    setGuideRunId(fresh);
    if (projectId && !translatingAll.current) {
      // The highlighted button was used some other way than the dialog the
      // guide follows: the run is the entries selected for the quick test.
      guide.setQuickTest({ projectId, runId: fresh, decision: 'pending' });
    }
    // Past the steps that stand in for this one.
    setPosition((p) => ({ ...p, index: progressIndex }));
  }, [waitingFor, translationRunIds, projectId, progressIndex]);

  // While the run goes, the callout shows its progress: the run the guide
  // started, else the one the console's status line describes.
  const statusRunId = useRunStore((s) => statusLineRun(s.runs, projectId)?.runId ?? null);
  const progressRunId = quickRunId ?? guideRunId ?? statusRunId;
  // The closing step is on screen: a switch to Advanced now starts a tour.
  useEffect(() => {
    useGuideStore.getState().setClosingShown(atClosingStep);
    return () => useGuideStore.getState().setClosingShown(false);
  }, [atClosingStep]);

  // Who translates, for the copy and the "Translated by" line.
  const guideProvider = useGuideProvider(projectId);
  const text: TourText = useMemo(() => {
    const keys = hasChoice ? {} : KEY_WITHOUT_CHOICE_COPY;
    if (foundBase !== null) return { keys, values: { provider: providerName(foundBase) } };
    if (guideProvider.kind === 'custom') return { keys: { ...keys, ...CUSTOM_ROUTING_COPY } };
    if (guideProvider.kind === 'own' && guideProvider.moduleId) {
      return {
        keys: { ...keys, ...OWN_PROVIDER_COPY },
        values: { provider: providerName(guideProvider.moduleId) },
      };
    }
    return { keys };
  }, [hasChoice, foundBase, guideProvider.kind, guideProvider.moduleId]);

  // A panel the guide opened is on screen: the guide's step for it.
  const sheetStep = choiceOpen ? PROVIDER_LIST_STEP : cardOpen ? PROVIDER_CARD_STEP : null;
  const sheetTour: Tour = useMemo(
    () => ({ id: FIRST_RUN_TOUR_ID, steps: sheetStep ? [sheetStep] : [] }),
    [sheetStep],
  );

  const progressCard =
    shownStep?.id === 'translate-progress' && progressRunId ? (
      <RunProgressCard runId={progressRunId} variant="callout" />
    ) : undefined;
  const extra =
    progressCard ??
    (shownStep && TRANSLATED_BY_STEPS.has(shownStep.id) ? (
      <TranslatedByLine projectId={projectId} onChange={() => setCardOpen(true)} />
    ) : undefined) ??
    // Said before somebody accepts the offer, not only once they translate.
    (foundIsPaid && foundBase !== null && KEY_STEPS.includes(shownStep?.id ?? '') ? (
      <p className="text-xs text-status-warn" data-testid="found-key-cost">
        {tConfig('providerCard.paidNote', { provider: providerName(foundBase) })}
      </p>
    ) : undefined);

  return (
    <>
      {/* Over the provider list or the provider card, the guide stays on screen
          and points at the panel; Back closes it. */}
      {sheetStep !== null ? (
        <TourOverlay
          tour={sheetTour}
          stepIndex={0}
          facts={facts}
          position={shownStep?.major !== undefined ? stepPosition : undefined}
          canGoBack
          onAdvance={() => {}}
          onBack={() => {
            setChoiceOpen(false);
            setCardOpen(false);
          }}
          onExit={onExit}
        />
      ) : (
        <TourOverlay
          tour={tour}
          stepIndex={shownIndex}
          facts={facts}
          // No counter on a step outside the five (the closing step).
          position={shownStep?.major !== undefined ? stepPosition : undefined}
          extra={extra}
          text={text}
          canGoBack={canGoBack}
          onAdvance={onAdvance}
          onBack={onBack}
          onExit={onExit}
        />
      )}
      <ProviderChoice
        open={choiceOpen}
        onOpenChange={setChoiceOpen}
        cloud={cloud}
        onChosen={onProviderChosen}
        onFreeTier={onFreeTierChosen}
      />
      {projectId && (
        <ProviderSheet projectId={projectId} open={cardOpen} onOpenChange={setCardOpen} />
      )}
    </>
  );
}
