import { useEffect, useMemo, useState } from 'react';
import { RunStatusCode, type RunStatus } from '@zercade-dev/narn-shared';
import { isRunActive, isTranslationRun } from '../lib/run-kind.js';
import { hasAiKey, runningKey, usableFreeKeys } from '../lib/simple-provider.js';
import type { RunStall } from '../lib/tour/first-run.js';
import { FREEWAY_NO_PROVIDER, FREEWAY_OFF_IN_PROJECT } from '../lib/log-presentation/registry.js';
import {
  hasUntranslatedEntry,
  quickTestRunId,
  realTargetLanguages,
} from '../lib/tour/quick-test.js';
import type { GuideFacts } from '../lib/tour/types.js';
import { routedModuleOf, routingGroupsOf } from '../lib/provider-choice.js';
import { useCollabRoutingStore } from '../stores/collab-routing-store.js';
import { useGuideStore } from '../stores/guide-store.js';
import { useModuleNamesStore } from '../stores/module-names-store.js';
import { accessFor, useProjectStore } from '../stores/project-store.js';
import { useRunStore } from '../stores/run-store.js';
import { useSelectionStore } from '../stores/selection-store.js';
import { useStringStore } from '../stores/string-store.js';
import { useVaultStore } from '../stores/vault-store.js';
import { useLinkedKeys } from './use-linked-keys.js';
import { useUiMode } from './use-ui-mode.js';

export type { GuideFacts };

/** The id of the active project, when it is one that exists. */
function activeProjectIdOf(s: {
  projects: ReadonlyArray<{ id: string }>;
  activeProjectId: string | null;
}): string | null {
  return s.projects.some((p) => p.id === s.activeProjectId) ? s.activeProjectId : null;
}

/**
 * Whether the guided first run can still matter: Simple mode (or a restart
 * from the Guide that stays in Advanced) and not finished.
 */
export function useGuideRelevant(): boolean {
  const simple = useUiMode() === 'simple';
  const forced = useGuideStore((s) => s.firstRunForced);
  const finished = useGuideStore((s) => s.firstRunFinished);
  return (simple || forced) && !finished;
}

/** A translation run of `projectId` that ended having translated something. */
function producedTranslations(run: RunStatus, projectId: string): boolean {
  return (
    run.projectId === projectId &&
    isTranslationRun(run) &&
    run.completed > 0 &&
    !isRunActive(run) &&
    run.status !== RunStatusCode.Paused
  );
}

/**
 * What the app knows about the person's progress, read from real state (the
 * vault, the project list, the loaded strings, the runs) so the guide resumes
 * in the right place after a reload or on another device. It fetches nothing
 * but the links of the instances to their keys and what is chosen for Freeway. The
 * returned object keeps its identity until a fact changes.
 *
 * The project's strings, runs and selection are only looked at while the guide
 * can still matter (Simple mode, not finished); otherwise those facts read
 * false and a string, run or selection update re-renders nothing.
 */
export function useGuideFacts(): GuideFacts {
  const relevant = useGuideRelevant();
  const cloudManaged = useVaultStore((s) => s.cloudManaged ?? false);
  const setupRequired = useVaultStore((s) => s.setupRequired ?? false);
  const hasVault = useVaultStore((s) => s.hasVault);
  const vaultUnlocked = useVaultStore((s) => s.unlocked);
  const simpleProvider = useGuideStore((s) => s.simpleProvider);
  const linkedKeys = useLinkedKeys();
  const freewayChoices = useModuleNamesStore((s) => s.freewayChoices);
  const moduleNames = useModuleNamesStore((s) => s.names);
  // What the active project routes to now (its owner's routing, or the
  // collaborator's own): that provider's key is usable too, whatever was
  // chosen in the guide.
  const activeRole = useProjectStore((s) => {
    const id = activeProjectIdOf(s);
    return id === null ? null : accessFor(s, id).role;
  });
  const projectRouted = useProjectStore((s) => {
    const project = s.projects.find((p) => p.id === s.activeProjectId);
    return project
      ? routedModuleOf(
          routingGroupsOf(
            project.routingRules,
            project.routingRuleGroups,
            project.activeRoutingRuleGroupId,
          ),
        )
      : null;
  });
  const collabRouted = useCollabRoutingStore((s) =>
    s.state === 'loaded' && s.doc
      ? routedModuleOf(
          routingGroupsOf(
            s.doc.routingRules,
            s.doc.routingRuleGroups,
            s.doc.activeRoutingRuleGroupId,
          ),
        )
      : null,
  );
  const routed = activeRole === 'collaborator' ? collabRouted : projectRouted;
  // `keys` is only trusted while unlocked: a list seen earlier says nothing
  // about what the person can use now. As long as nobody knows which instance names
  // which key, no key counts as usable either.
  const usableKey = useVaultStore(
    (s) =>
      s.unlocked &&
      linkedKeys !== undefined &&
      ((freewayChoices !== undefined &&
        usableFreeKeys(s.keys, s.keyInfo, linkedKeys, freewayChoices).length > 0) ||
        [simpleProvider, routed].some((moduleId) => {
          const key = moduleId ? runningKey(moduleId, linkedKeys, s.keys) : undefined;
          return key !== undefined && s.keys.includes(key);
        })),
  );
  const aiKeyUsable = useVaultStore(
    (s) => s.unlocked && hasAiKey(s.keys, linkedKeys, Object.keys(moduleNames)),
  );
  const exported = useGuideStore((s) => s.exportedOnce);
  const activeProjectId = useProjectStore(activeProjectIdOf);
  const projectHasLanguages = useProjectStore(
    (s) => (s.projects.find((p) => p.id === s.activeProjectId)?.activeLanguages.length ?? 0) > 0,
  );
  const isCollaboratorOnly = useProjectStore(
    (s) =>
      s.projects.length > 0 && s.projects.every((p) => s.access[p.id]?.role === 'collaborator'),
  );
  const projectHasEntries = useStringStore(
    (s) =>
      relevant &&
      activeProjectId !== null &&
      s.loadedProjectId === activeProjectId &&
      s.entries.some((e) => !e.orphanedAt),
  );
  const translationExists = useRunStore(
    (s) =>
      relevant &&
      activeProjectId !== null &&
      s.runs.some((run) => producedTranslations(run, activeProjectId)),
  );
  // The selection store drops its ids itself when the active project changes.
  const selectedCount = useSelectionStore((s) =>
    relevant && activeProjectId !== null ? s.selectedIds.size : 0,
  );
  const hasSelection = selectedCount > 0;
  // The string table hides what is already translated.
  const untranslatedFilterOn = useStringStore((s) => relevant && s.filters.untranslatedOnly);
  // The project's real target languages (no source, no Pseudo-test), as a
  // string so the selector stays stable.
  const targetLanguages = useProjectStore((s) =>
    realTargetLanguages(s.projects.find((x) => x.id === s.activeProjectId)).join('\n'),
  );
  const untranslatedRemain = useStringStore(
    (s) =>
      relevant &&
      activeProjectId !== null &&
      s.loadedProjectId === activeProjectId &&
      targetLanguages !== '' &&
      hasUntranslatedEntry(s.entries, targetLanguages.split('\n')),
  );
  // A translation of the project still going (it may be what fills the entries in).
  const translationGoing = useRunStore(
    (s) =>
      relevant &&
      activeProjectId !== null &&
      s.runs.some(
        (r) =>
          r.projectId === activeProjectId &&
          isTranslationRun(r) &&
          (isRunActive(r) || r.status === RunStatusCode.Paused),
      ),
  );
  // Only with a real target language: a project with none (or Pseudo-test
  // only) has not had its translations done, it has nothing chosen.
  const nothingToTranslate =
    projectHasEntries && targetLanguages !== '' && !untranslatedRemain && !translationGoing;
  const quickTest = useGuideStore((s) => s.quickTest);
  // Recorded, or listed since it was asked for: a run finished before the
  // guide recorded it still makes the test pending.
  const quickTestRunKnown = useRunStore(
    (s) => relevant && quickTestRunId(quickTest, s.runs) !== null,
  );
  const quickTestPending =
    quickTest !== null &&
    quickTest.projectId === activeProjectId &&
    quickTest.decision === 'pending' &&
    quickTestRunKnown &&
    translationExists &&
    untranslatedRemain;
  // The retranslate test: its run replaces translations the file already had.
  const retest =
    quickTest?.retranslate === true &&
    quickTest.projectId === activeProjectId &&
    quickTest.decision === 'pending' &&
    quickTestRunKnown;
  // The quick test's run is listed and has not translated anything yet: still
  // going, or ended empty (the progress step then says why). Kept across a
  // reload, so the guide comes back to its progress, not to the tab.
  const quickTestRunning =
    quickTest !== null &&
    quickTest.retranslate !== true &&
    quickTest.projectId === activeProjectId &&
    quickTest.decision === 'pending' &&
    quickTestRunKnown &&
    !translationExists;
  // Asked for from "nothing to translate", and the person is choosing its
  // entries and starting it: no run of it yet.
  const retestAsked =
    quickTest?.retranslate === true &&
    quickTest.projectId === activeProjectId &&
    quickTest.decision === 'pending' &&
    !quickTestRunKnown;
  // Until it translated something: running, or ended empty (the progress
  // step then says why, and offers to try again).
  const retestRunning = retest && (translationGoing || !translationExists);
  const retestPending = retest && !translationGoing && translationExists;
  // Answered (restored or kept): a restore also brings back the runs from
  // before the test, so "nothing to translate" must not come back.
  const retestDone =
    quickTest?.retranslate === true &&
    quickTest.projectId === activeProjectId &&
    (quickTest.decision === 'restored' || quickTest.decision === 'skip');
  const restRunId =
    quickTest?.decision === 'rest' && quickTest.projectId === activeProjectId
      ? quickTest.restRunId
      : undefined;
  // Settled: ended, whatever the outcome. A paused run has not (it resumes).
  const restRunning = useRunStore(
    (s) =>
      relevant &&
      restRunId !== undefined &&
      s.runs.some(
        (r) => r.runId === restRunId && (isRunActive(r) || r.status === RunStatusCode.Paused),
      ),
  );

  return useMemo(() => {
    const cloud = cloudManaged || setupRequired;
    return {
      cloud,
      vaultExists: cloud ? !setupRequired : hasVault,
      vaultUnlocked,
      usableKey,
      aiKeyUsable,
      projectExists: activeProjectId !== null,
      projectHasLanguages,
      projectHasEntries,
      translationExists,
      exported,
      hasSelection,
      selectedCount,
      untranslatedFilterOn,
      isCollaboratorOnly,
      untranslatedRemain,
      nothingToTranslate,
      quickTestPending,
      quickTestRunning,
      restRunning,
      retestAsked,
      retestRunning,
      retestPending,
      retestDone,
    };
  }, [
    cloudManaged,
    setupRequired,
    hasVault,
    vaultUnlocked,
    usableKey,
    aiKeyUsable,
    exported,
    hasSelection,
    selectedCount,
    untranslatedFilterOn,
    activeProjectId,
    projectHasLanguages,
    projectHasEntries,
    translationExists,
    isCollaboratorOnly,
    untranslatedRemain,
    nothingToTranslate,
    quickTestPending,
    quickTestRunning,
    restRunning,
    retestAsked,
    retestRunning,
    retestPending,
    retestDone,
  ]);
}

/**
 * Whether the guided first run is the person's current path: Simple mode, not
 * skipped, not finished, and not someone who only has projects shared with
 * them (they cannot create, import or export).
 */
export function useFirstRunActive(): boolean {
  const relevant = useGuideRelevant();
  const dismissed = useGuideStore((s) => s.firstRunDismissed);
  const collaboratorOnly = useProjectStore(
    (s) =>
      s.projects.length > 0 && s.projects.every((p) => s.access[p.id]?.role === 'collaborator'),
  );
  return relevant && !dismissed && !collaboratorOnly;
}

/** Why a run that ended with nothing translated stopped. */
function endedCause(run: RunStatus): 'auth' | 'quota' | 'no-provider' | 'other' {
  const codes = [run.stopCause, ...run.errors.map((e) => e.code)];
  // A rejected key comes first: Freeway reports a provider sidelined by its
  // rejected key as `auth` too, and "Check my key" is the way out of that.
  if (codes.includes('auth')) return 'auth';
  // Freeway found no provider switched on: not the key's fault (the server's
  // config may have lost it). A custom rule that fits nothing stays 'other'.
  const noProvider = [FREEWAY_NO_PROVIDER, FREEWAY_OFF_IN_PROJECT];
  if (run.errors.some((e) => noProvider.includes(e.message))) return 'no-provider';
  if (codes.includes('rate-limit')) return 'quota';
  return 'other';
}

/** How the guide words a run that is not simply working; `null` when it is, or all is well. */
function stallOf(run: RunStatus): RunStall | null {
  if (run.status === RunStatusCode.Paused) {
    // Paused by the person: their call, and theirs to resume.
    if (!run.waitingForQuota) return null;
    // Parked by the app. Two kinds resume by themselves; anything else
    // (provider errors, or no reason given) holds the queue until dealt with.
    if (run.waitingForQuota.reason === 'quota') return 'waiting-quota';
    if (run.waitingForQuota.reason === 'below-target') return 'waiting-model';
    return 'parked';
  }
  if (isRunActive(run) || run.completed > 0) return null;
  return endedCause(run);
}

export interface FirstRunStall {
  runId: string;
  stall: RunStall;
  /** A newer run is already queued behind it, so there is no need to start another. */
  queuedBehind: boolean;
}

/**
 * Where the active project's latest translation run stands when it is not
 * simply working: ended with nothing translated, parked by the app, or
 * waiting to resume. Runs still queued are skipped to find it: they only wait
 * behind the run that matters. Older runs never count, whatever their state.
 */
export function useFirstRunStall(): FirstRunStall | null {
  const relevant = useGuideRelevant();
  const activeProjectId = useProjectStore(activeProjectIdOf);
  // A string, so the selector's result is stable between unrelated run updates.
  const encoded = useRunStore((s) => {
    if (!relevant || activeProjectId === null) return null;
    let head: RunStatus | undefined;
    let newestQueuedAt = -Infinity;
    for (const run of s.runs) {
      if (run.projectId !== activeProjectId || !isTranslationRun(run)) continue;
      if (run.status === RunStatusCode.Queued) {
        newestQueuedAt = Math.max(newestQueuedAt, run.startedAt);
      } else if (!head || run.startedAt > head.startedAt) {
        head = run;
      }
    }
    const stall = head && stallOf(head);
    if (!head || !stall) return null;
    const queuedBehind = newestQueuedAt >= head.startedAt;
    return [stall, queuedBehind ? 'queued' : 'alone', head.runId].join(':');
  });
  return useMemo(() => {
    if (encoded === null) return null;
    const [stall, queued, ...runId] = encoded.split(':');
    return { stall: stall as RunStall, queuedBehind: queued === 'queued', runId: runId.join(':') };
  }, [encoded]);
}

/**
 * Strings are fetched per tab and runs per visit to a tab that shows them, so
 * the guide loads the active project's itself while `enabled`; without them it
 * could not tell an imported project from an empty one, or a translated one
 * from one still waiting. Returns true once both loads have settled (or none
 * is needed), so the caller can hold the guide back instead of flashing an
 * earlier step.
 */
export function useGuideDataReady(enabled: boolean): boolean {
  const activeProjectId = useProjectStore(activeProjectIdOf);
  const loadedProjectId = useStringStore((s) => s.loadedProjectId);
  const [entriesSettledFor, setEntriesSettledFor] = useState<string | null>(null);
  const [runsSettledFor, setRunsSettledFor] = useState<string | null>(null);
  const wanted = enabled ? activeProjectId : null;
  const entriesNeeded = wanted !== null && loadedProjectId !== wanted;

  useEffect(() => {
    if (!entriesNeeded || wanted === null) return;
    let cancelled = false;
    void Promise.resolve(useStringStore.getState().fetchEntries(wanted))
      .catch(() => {
        // The store keeps the error; the guide just treats the project as empty.
      })
      .finally(() => {
        if (!cancelled) setEntriesSettledFor(wanted);
      });
    return () => {
      cancelled = true;
    };
  }, [entriesNeeded, wanted]);

  useEffect(() => {
    if (wanted === null) return;
    let cancelled = false;
    void Promise.resolve(useRunStore.getState().fetchRuns(wanted))
      .catch(() => {
        // Without the runs the guide resumes at "translate", which is safe.
      })
      .finally(() => {
        if (!cancelled) setRunsSettledFor(wanted);
      });
    return () => {
      cancelled = true;
    };
  }, [wanted]);

  if (wanted === null) return true;
  return (!entriesNeeded || entriesSettledFor === wanted) && runsSettledFor === wanted;
}
