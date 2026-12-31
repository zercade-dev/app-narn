import { useEffect, useRef } from 'react';
import { useViewStore } from '../stores/view-store.js';
import { accessFor, useProjectStore } from '../stores/project-store.js';
import { useUiSettings } from '../stores/ui-settings-store.js';
import { useVaultStore } from '../stores/vault-store.js';
import { parseUrl, buildUrl, type UrlState } from '../lib/url-state.js';
import { availableTabs } from '../lib/tab-gating.js';
import { currentMode, firstVisibleTab, isViewVisible, visibleTabs } from '../lib/mode-gating.js';
import { useModeGate } from '../stores/mode-gate-store.js';
import { sharedKeyId, withBase, withoutBase } from '../lib/shared-project.js';
import type { Tab } from '../stores/view-store.js';

/** The current address, without the part that belongs to a shared project. */
function here(): string {
  return withoutBase(window.location.pathname) + window.location.search;
}

function isProjectListReady(): boolean {
  const { projects, loading } = useProjectStore.getState();
  return projects.length > 0 || !loading;
}

/**
 * Whether the server has answered (or failed to) what decides which tabs
 * somebody has: if this is the web version, and what they may do in a project.
 */
function isAccessKnown(): boolean {
  const { statusFetched, loading } = useVaultStore.getState();
  return statusFetched && !loading && isProjectListReady();
}

/**
 * Synchronizes the browser URL with the app's navigation stores in both
 * directions. Mount once, near the app root. The app still renders from the
 * stores; this only mirrors (view, activeTab, activeProjectId, language) <-> URL.
 */
export function useUrlSync(): void {
  // A ?project from the URL still awaiting validation against the loaded list.
  const pendingProjectIdRef = useRef<string | null>(null);
  // A tab from the URL that only the web version has, awaiting isAccessKnown:
  // until then `cloudManaged` is false in both versions, and everybody an owner.
  const pendingTabRef = useRef<Tab | null>(null);
  // True while we apply URL -> stores, so the store -> URL writer ignores the
  // resulting self-inflicted store changes (the diff-guard also covers this).
  const applyingRef = useRef(false);
  // False until the project list first arrives. While false, an activeProjectId
  // change is the store establishing the initial selection from the server/persist
  // (not user navigation) — reflect it with `replace`, since pushing would leave a
  // phantom history entry whose Back press is a silent no-op. Initialized from
  // mount state so a pre-loaded list (persisted or seeded in tests) counts as
  // already-synced.
  const projectSyncedRef = useRef(useProjectStore.getState().projects.length > 0);

  // Current store state as a UrlState. While a project id or a tab is pending,
  // prefer it so canonicalization doesn't transiently drop it.
  const readState = (): UrlState => {
    const { view, activeTab: shownTab } = useViewStore.getState();
    const activeTab = pendingTabRef.current ?? shownTab;
    const { activeProjectId } = useProjectStore.getState();
    const { language } = useUiSettings.getState();
    // A shared project is the only one on its page, so the address doesn't name it.
    const projectId = sharedKeyId ? null : (pendingProjectIdRef.current ?? activeProjectId);
    return { view, activeTab, ...(projectId ? { projectId } : {}), lang: language };
  };

  // A tab from the URL, gated through the SAME visibleTabs rule the
  // Sidebar/AppShell use (tab-gating.ts) — a deep link to a tab the caller's
  // current access can't reach (e.g. a collaborator opening a bookmarked
  // `/setup/data` link) lands directly on firstVisibleTab instead of
  // transiently rendering the gated panel for one frame. `projectId` is the
  // link's OWN target project when present (it may not be the active project
  // yet), falling back to whatever's currently active. AppShell's reset
  // effect stays as the backstop for access arriving/changing after mount.
  const gateTab = (tab: Tab, projectId: string | null | undefined): Tab => {
    const projectState = useProjectStore.getState();
    const access = accessFor(projectState, projectId ?? projectState.activeProjectId);
    const cloudManaged = useVaultStore.getState().cloudManaged ?? false;
    const mode = currentMode();
    if (visibleTabs(access, cloudManaged, mode).includes(tab)) return tab;
    // Reachable in Advanced but hidden in Simple: land on the first tab and
    // offer the switch, rather than silently dropping the link.
    if (availableTabs(access, cloudManaged).includes(tab)) {
      useModeGate.getState().offer({ kind: 'tab', tab });
    }
    return firstVisibleTab(access, cloudManaged, mode);
  };

  // True for a tab that only the web version has, while the server hasn't said
  // yet who may see it.
  const awaitsAccess = (tab: Tab, projectId: string | null | undefined): boolean => {
    if (isAccessKnown()) return false;
    const projectState = useProjectStore.getState();
    const access = accessFor(projectState, projectId ?? projectState.activeProjectId);
    return !availableTabs(access, false).includes(tab) && availableTabs(access, true).includes(tab);
  };

  const canonicalize = (): void => {
    const target = buildUrl(readState());
    if (target !== here()) window.history.replaceState(null, '', withBase(target));
  };

  // store -> URL. `push` for navigation (screen/project), `replace` for the
  // language preference toggle. Diff-guarded so it never writes a redundant
  // entry (and so URL-driven store changes don't echo back to the URL).
  const writeUrl = (method: 'push' | 'replace'): void => {
    if (applyingRef.current) return;
    const target = buildUrl(readState());
    if (target === here()) return;
    if (method === 'push') window.history.pushState(null, '', withBase(target));
    else window.history.replaceState(null, '', withBase(target));
  };

  // Validate + apply a pending ?project once the project list is available.
  const reconcileProject = (): boolean => {
    const id = pendingProjectIdRef.current;
    if (id === null) return false;
    if (!isProjectListReady()) return false;
    const { projects, activeProjectId, setActiveProjectId } = useProjectStore.getState();
    pendingProjectIdRef.current = null;
    if (projects.some((p) => p.id === id) && id !== activeProjectId) {
      applyingRef.current = true;
      setActiveProjectId(id);
      applyingRef.current = false;
    }
    return true;
  };

  // Settle a pending tab, one way or the other, once it is known who may see it.
  const settleTab = (): void => {
    const tab = pendingTabRef.current;
    if (tab === null || !isAccessKnown()) return;
    pendingTabRef.current = null;
    applyingRef.current = true;
    try {
      useViewStore.getState().setActiveTab(gateTab(tab, pendingProjectIdRef.current));
    } finally {
      applyingRef.current = false;
    }
    canonicalize();
  };

  // URL -> stores (mount + back/forward).
  useEffect(() => {
    const apply = (): void => {
      const parsed = parseUrl(withoutBase(window.location.pathname), window.location.search);
      applyingRef.current = true;
      pendingTabRef.current = null;
      try {
        if (parsed.view === 'project') {
          const tab = gateTab(parsed.activeTab, parsed.projectId);
          useViewStore.getState().setActiveTab(tab);
          if (awaitsAccess(parsed.activeTab, parsed.projectId)) {
            pendingTabRef.current = parsed.activeTab;
          }
        } else if (isViewVisible(parsed.view, currentMode())) {
          useViewStore.getState().setView(parsed.view);
        } else {
          useViewStore.getState().setView('project');
          if (isViewVisible(parsed.view, 'advanced')) {
            useModeGate.getState().offer({ kind: 'view', view: parsed.view });
          }
        }

        if (parsed.lang && parsed.lang !== useUiSettings.getState().language) {
          useUiSettings.getState().setLanguage(parsed.lang);
        }
        pendingProjectIdRef.current = parsed.view === 'project' ? (parsed.projectId ?? null) : null;
      } finally {
        applyingRef.current = false;
      }
      reconcileProject(); // applies now if the list is already loaded
      canonicalize();
    };

    apply();
    window.addEventListener('popstate', apply);
    return () => window.removeEventListener('popstate', apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The project list arriving after mount reconciles a still-pending ?project,
  // and together with the answer of /vault/status a still-pending tab.
  useEffect(() => {
    const unsubs = [
      useProjectStore.subscribe(() => {
        if (reconcileProject()) canonicalize();
        settleTab();
      }),
      useVaultStore.subscribe(settleTab),
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // store -> URL on user-initiated changes.
  useEffect(() => {
    const unsubs = [
      useViewStore.subscribe((s, prev) => {
        // Whoever opens a tab or a view no longer waits for the tab of the link,
        // even if it is the tab they see already.
        const leavesLink = pendingTabRef.current !== null && !applyingRef.current;
        if (leavesLink) pendingTabRef.current = null;
        else if (s.view === prev.view && s.activeTab === prev.activeTab) return;
        // Only the app itself opens Welcome, so that is no step to go back to.
        writeUrl(s.view === 'welcome' ? 'replace' : 'push');
      }),
      useProjectStore.subscribe((s, prev) => {
        if (s.activeProjectId !== prev.activeProjectId) {
          writeUrl(projectSyncedRef.current ? 'push' : 'replace');
        }
        if (!projectSyncedRef.current && s.projects.length > 0) {
          projectSyncedRef.current = true;
        }
      }),
      useUiSettings.subscribe((s, prev) => {
        if (s.language !== prev.language) writeUrl('replace');
      }),
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
